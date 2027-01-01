from __future__ import annotations

import calendar
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import logging

from sqlalchemy import desc, select
from sqlalchemy.orm import Session, joinedload

from app.config import Settings
from app.models import Asset, PriceHistory, Template, Transaction
from app.notifications.push import send_push_to_all
from app.quotes.service import refresh_asset_quote, resolve_effective_price

logger = logging.getLogger(__name__)

# Fixed European / Xetra market holidays where automated savings plans shift to next business day
_FIXED_MARKET_HOLIDAYS = {(1, 1), (5, 1), (12, 25), (12, 26)}


def resolve_execution_date(year: int, month: int, day_of_month: int, shift_weekends: bool = True) -> date:
    """Computes the effective execution date for a monthly recurring order, shifting weekends & key holidays."""
    last_day = calendar.monthrange(year, month)[1]
    d = date(year, month, min(max(1, day_of_month), last_day))
    if not shift_weekends:
        return d
    while d.weekday() >= 5 or (d.month, d.day) in _FIXED_MARKET_HOLIDAYS:
        d += timedelta(days=1)
    return d


def next_execution_date_for_template(tpl: Template, today: date | None = None) -> date | None:
    if not tpl.auto_execute or not tpl.reminder_day_of_month:
        return None
    ref = today or date.today()
    period = f"{ref.year:04d}-{ref.month:02d}"
    this_month_exec = resolve_execution_date(ref.year, ref.month, tpl.reminder_day_of_month, tpl.shift_weekends)

    if tpl.last_auto_executed_period != period and ref <= this_month_exec:
        return this_month_exec

    # Next month
    if ref.month == 12:
        ny, nm = ref.year + 1, 1
    else:
        ny, nm = ref.year, ref.month + 1
    return resolve_execution_date(ny, nm, tpl.reminder_day_of_month, tpl.shift_weekends)


def _format_eur_es(val: Decimal) -> str:
    s = f"{val:,.2f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".") + " €"


async def execute_recurring_template(
    db: Session,
    tpl: Template,
    settings: Settings,
    *,
    exec_date: date,
    force: bool = False,
) -> Transaction | None:
    """
    Creates an estimated transaction (`review_status='auto_unreviewed'`) for a recurring plan
    and sends a native Web Push notification inviting the user to adjust exact shares.
    """
    period = f"{exec_date.year:04d}-{exec_date.month:02d}"
    ext_id = f"recurring:{tpl.id}:{period}"

    if not force:
        if tpl.last_auto_executed_period == period:
            return None
        existing = db.scalar(select(Transaction).where(Transaction.external_id == ext_id))
        if existing is not None:
            tpl.last_auto_executed_period = period
            db.add(tpl)
            db.commit()
            return None
    else:
        # Manual execute-now allows creating even if period already ran (unique timestamp suffix)
        existing = db.scalar(select(Transaction).where(Transaction.external_id == ext_id))
        if existing is not None:
            ext_id = f"recurring:{tpl.id}:{period}:{int(datetime.now(timezone.utc).timestamp())}"

    asset = db.get(Asset, tpl.asset_id)
    if not asset:
        return None

    # Refresh live quote so the estimated quantity is as close to reality as possible
    if asset.quote_provider != "manual":
        try:
            await refresh_asset_quote(db, asset, force=True)
        except Exception as exc:
            logger.warning("No se pudo refrescar cotización para recurrente %s: %s", tpl.name, exc)

    eff = resolve_effective_price(asset)
    unit_px: Decimal | None = eff["effective_price_eur"]
    if unit_px is None or unit_px <= 0:
        prev = db.scalar(
            select(PriceHistory)
            .where(PriceHistory.asset_id == asset.id)
            .order_by(desc(PriceHistory.price_date))
            .limit(1)
        )
        if prev and prev.close_eur > 0:
            unit_px = prev.close_eur

    unit_px = unit_px if (unit_px and unit_px > 0) else Decimal("0")
    net_eur = tpl.default_amount_eur
    fees = tpl.default_fees_eur
    gross_eur = max(Decimal("0"), net_eur - fees) if tpl.tx_type == "buy" else net_eur
    qty = (gross_eur / unit_px).quantize(Decimal("0.000001")) if unit_px > 0 else Decimal("0")

    now = datetime.now(timezone.utc)
    tx = Transaction(
        platform=tpl.platform,
        asset_id=tpl.asset_id,
        tx_type=tpl.tx_type,
        trade_date=datetime(exec_date.year, exec_date.month, exec_date.day, 12, 0, tzinfo=timezone.utc),
        value_date=exec_date,
        quantity=qty,
        unit_price=unit_px,
        gross_amount=gross_eur,
        fees=fees,
        tax_withheld=Decimal("0"),
        net_amount_eur=net_eur,
        currency="EUR",
        fx_rate_to_eur=Decimal("1"),
        source="manual",
        external_id=ext_id,
        review_status="auto_unreviewed",
        is_manual_override=False,
        is_deleted=False,
        notes=f"Operación recurrente automática ({tpl.name}) · ajusta las participaciones reales",
    )
    db.add(tx)

    tpl.last_auto_executed_period = period
    tpl.last_used_at = now
    db.add(tpl)
    db.commit()
    db.refresh(tx)

    qty_str = f"{qty:.6f}".rstrip("0").rstrip(".").replace(".", ",")
    px_str = _format_eur_es(unit_px) if unit_px > 0 else "precio pendiente"
    send_push_to_all(
        db,
        settings,
        title=f"🗓️ {tpl.name} · {_format_eur_es(net_eur)}",
        body=f"Compra estimada creada ({qty_str} uds a {px_str}). Entra en Actividad para poner las participaciones reales.",
        url="/",
        tag=f"recurring-{tpl.id}-{period}",
    )

    return tx


async def run_due_recurring_templates(
    db: Session,
    settings: Settings,
    today: date | None = None,
) -> dict[str, int]:
    """Runs all auto-executing recurring templates whose effective date for the current month has arrived."""
    ref_today = today or date.today()
    period = f"{ref_today.year:04d}-{ref_today.month:02d}"

    templates = list(
        db.scalars(
            select(Template)
            .options(joinedload(Template.asset))
            .where(Template.auto_execute.is_(True), Template.reminder_day_of_month.is_not(None))
        ).all()
    )

    checked = 0
    executed = 0
    for tpl in templates:
        checked += 1
        if tpl.last_auto_executed_period == period:
            continue
        exec_date = resolve_execution_date(
            ref_today.year, ref_today.month, int(tpl.reminder_day_of_month), tpl.shift_weekends
        )
        if ref_today < exec_date:
            continue
        tx = await execute_recurring_template(db, tpl, settings, exec_date=exec_date, force=False)
        if tx is not None:
            executed += 1

    return {"checked": checked, "executed": executed}
