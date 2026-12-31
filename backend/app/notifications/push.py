from __future__ import annotations

import base64
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import json
import logging

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid
from pywebpush import WebPushException, webpush
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.engine.fifo import LedgerTx, run_fifo_engine
from app.models import AlertConfig, Asset, PriceAlertLog, PriceHistory, PushSubscription, Transaction
from app.quotes.service import resolve_effective_price

logger = logging.getLogger(__name__)

# Extra percentage move in the same direction that overrides cooldown (e.g. -5% -> -8%)
ESCALATION_DELTA_PCT = Decimal("2.5")


def generate_vapid_keypair() -> tuple[str, str]:
    """Generates a URL-safe base64 (no padding) P-256 VAPID (public, private) keypair."""
    v = Vapid()
    v.generate_keys()
    raw_pub = v.public_key.public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    raw_priv = v.private_key.private_numbers().private_value.to_bytes(32, "big")
    pub_b64 = base64.urlsafe_b64encode(raw_pub).decode("ascii").rstrip("=")
    priv_b64 = base64.urlsafe_b64encode(raw_priv).decode("ascii").rstrip("=")
    return pub_b64, priv_b64


def get_or_create_alert_config(db: Session, settings: Settings) -> AlertConfig:
    cfg = db.get(AlertConfig, 1)
    if cfg is None:
        cfg = AlertConfig(id=1)
        db.add(cfg)
        db.commit()
        db.refresh(cfg)

    # Prefer explicit env keys when configured; otherwise auto-generate & persist in SQLite
    if settings.vapid_public_key and settings.vapid_private_key:
        if cfg.vapid_public_key != settings.vapid_public_key or cfg.vapid_private_key != settings.vapid_private_key:
            cfg.vapid_public_key = settings.vapid_public_key.strip()
            cfg.vapid_private_key = settings.vapid_private_key.strip()
            db.add(cfg)
            db.commit()
            db.refresh(cfg)
    elif not cfg.vapid_public_key or not cfg.vapid_private_key:
        pub, priv = generate_vapid_keypair()
        cfg.vapid_public_key = pub
        cfg.vapid_private_key = priv
        db.add(cfg)
        db.commit()
        db.refresh(cfg)

    return cfg


def _format_eur_es(value: Decimal) -> str:
    s = f"{value:,.2f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".") + " €"


def _format_pct_es(value: Decimal) -> str:
    sign = "+" if value > 0 else "−" if value < 0 else ""
    s = f"{abs(value):.2f}".replace(".", ",")
    return f"{sign}{s} %"


def _threshold_for_class(cfg: AlertConfig, asset_class: str) -> Decimal:
    mapping = {
        "crypto": cfg.crypto_threshold_pct,
        "stock": cfg.stock_threshold_pct,
        "etf": cfg.etf_threshold_pct,
        "fund": cfg.fund_threshold_pct,
    }
    return mapping.get(asset_class, cfg.stock_threshold_pct)


def send_push_to_all(
    db: Session,
    settings: Settings,
    *,
    title: str,
    body: str,
    url: str = "/",
    tag: str = "finanzas-alert",
) -> dict[str, int]:
    cfg = get_or_create_alert_config(db, settings)
    subs = list(db.scalars(select(PushSubscription)).all())
    if not subs or not cfg.vapid_private_key:
        return {"sent": 0, "failed": 0, "removed": 0}

    payload = json.dumps(
        {
            "title": title,
            "body": body,
            "url": url,
            "tag": tag,
        },
        ensure_ascii=False,
    )

    sent = 0
    failed = 0
    removed = 0
    now = datetime.now(timezone.utc)

    for sub in subs:
        sub_info = {
            "endpoint": sub.endpoint,
            "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
        }
        try:
            webpush(
                subscription_info=sub_info,
                data=payload,
                vapid_private_key=cfg.vapid_private_key,
                vapid_claims={"sub": settings.vapid_subject},
                ttl=3600,
            )
            sub.last_used_at = now
            db.add(sub)
            sent += 1
        except WebPushException as exc:
            status_code = getattr(getattr(exc, "response", None), "status_code", None)
            if status_code in (404, 410):
                logger.info("Eliminando suscripción Web Push expirada (%s): %s", status_code, sub.id)
                db.delete(sub)
                removed += 1
            else:
                logger.warning("Error enviando Web Push a sub %s (status=%s): %s", sub.id, status_code, exc)
                failed += 1
        except Exception as exc:
            logger.warning("Error inesperado enviando Web Push a sub %s: %s", sub.id, exc)
            failed += 1

    db.commit()
    return {"sent": sent, "failed": failed, "removed": removed}


def _active_held_asset_ids(db: Session) -> set[int]:
    txs = db.scalars(
        select(Transaction)
        .where(Transaction.is_deleted.is_(False))
        .order_by(Transaction.trade_date.asc(), Transaction.id.asc())
    ).all()
    if not txs:
        return set()
    ledger = [
        LedgerTx(
            id=t.id,
            platform=t.platform,
            asset_id=t.asset_id,
            tx_type=t.tx_type,
            trade_date=t.trade_date,
            quantity=t.quantity,
            net_amount_eur=t.net_amount_eur,
            gross_amount=t.gross_amount,
            fees=t.fees,
            tax_withheld=t.tax_withheld,
            fx_rate_to_eur=t.fx_rate_to_eur,
            market_value_ref_eur=t.market_value_ref_eur,
            transfer_group_id=t.transfer_group_id,
            split_ratio=t.split_ratio,
        )
        for t in txs
    ]
    fifo = run_fifo_engine(ledger)
    return {
        asset_id
        for asset_id, lots in fifo.open_lots_by_asset.items()
        if sum((l.quantity for l in lots), Decimal("0")) > Decimal("0")
    }


def evaluate_and_send_price_alerts(db: Session, settings: Settings, now: datetime | None = None) -> dict[str, int]:
    """
    Checks actively held assets for sharp price moves vs. their previous daily close
    and sends native Web Push notifications respecting per-asset cooldowns.
    """
    cfg = get_or_create_alert_config(db, settings)
    if not cfg.enabled:
        return {"checked": 0, "triggered": 0, "sent": 0}

    sub_count = len(db.scalars(select(PushSubscription.id)).all())
    if sub_count == 0:
        return {"checked": 0, "triggered": 0, "sent": 0}

    held_ids = _active_held_asset_ids(db)
    if not held_ids:
        return {"checked": 0, "triggered": 0, "sent": 0}

    ref_now = now or datetime.now(timezone.utc)
    today = ref_now.date()
    assets = list(db.scalars(select(Asset).where(Asset.id.in_(held_ids))).all())

    checked = 0
    triggered = 0
    total_sent = 0

    for asset in assets:
        if asset.quote_provider == "manual":
            continue
        eff = resolve_effective_price(asset, now=ref_now)
        current_px: Decimal | None = eff["effective_price_eur"]
        if current_px is None or current_px <= 0:
            continue

        # Reference close: most recent PriceHistory entry strictly before today
        prev_row = db.scalar(
            select(PriceHistory)
            .where(PriceHistory.asset_id == asset.id, PriceHistory.price_date < today)
            .order_by(desc(PriceHistory.price_date))
            .limit(1)
        )
        if prev_row is None or prev_row.close_eur <= 0:
            continue

        checked += 1
        ref_px = prev_row.close_eur
        change_pct = ((current_px - ref_px) / ref_px) * Decimal("100")
        threshold = _threshold_for_class(cfg, asset.asset_class)
        if abs(change_pct) < threshold:
            continue

        direction = "up" if change_pct > 0 else "down"

        # Check anti-spam cooldown
        last_log = db.scalar(
            select(PriceAlertLog)
            .where(PriceAlertLog.asset_id == asset.id)
            .order_by(desc(PriceAlertLog.triggered_at))
            .limit(1)
        )
        if last_log is not None:
            last_dt = last_log.triggered_at
            if last_dt.tzinfo is None:
                last_dt = last_dt.replace(tzinfo=timezone.utc)
            within_cooldown = (ref_now - last_dt) < timedelta(hours=cfg.cooldown_hours)
            same_dir = last_log.direction == direction
            deepened_enough = abs(change_pct) >= (abs(last_log.change_pct) + ESCALATION_DELTA_PCT)
            if within_cooldown and same_dir and not deepened_enough:
                continue

        arrow = "📈" if direction == "up" else "📉"
        title = f"{arrow} {asset.name} {_format_pct_es(change_pct)}"
        body = f"Cotiza a {_format_eur_es(current_px)} (cierre ant. {_format_eur_es(ref_px)})"

        delivery = send_push_to_all(
            db,
            settings,
            title=title,
            body=body,
            url="/",
            tag=f"price-alert-{asset.id}",
        )

        db.add(
            PriceAlertLog(
                asset_id=asset.id,
                direction=direction,
                change_pct=change_pct.quantize(Decimal("0.01")),
                price_eur=current_px,
                reference_price_eur=ref_px,
                triggered_at=ref_now,
            )
        )
        db.commit()

        triggered += 1
        total_sent += delivery["sent"]

    return {"checked": checked, "triggered": triggered, "sent": total_sent}
