from __future__ import annotations

from bisect import bisect_left
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.auth.security import get_current_user
from app.db import get_db
from app.models import Asset, PriceHistory, Transaction, User
from app.quotes.providers import fetch_ohlc_history_eur
from app.quotes.service import refresh_all_quotes, refresh_asset_quote, resolve_effective_price, sync_asset_history
from app.schemas import (
    AssetCreate,
    AssetOut,
    AssetPriceHistoryOut,
    AssetUpdate,
    GenericMessage,
    ManualPriceRequest,
    PricePointOut,
)

router = APIRouter(prefix="/api/assets", tags=["assets"])

_OHLC_CACHE: dict[tuple[int, str], tuple[datetime, list[dict]]] = {}
_OHLC_CACHE_TTL_SECONDS = 900  # 15 minutes


def _serialize_asset(asset: Asset) -> AssetOut:
    eff = resolve_effective_price(asset)
    return AssetOut(
        id=asset.id,
        name=asset.name,
        isin=asset.isin,
        asset_class=asset.asset_class,
        quote_provider=asset.quote_provider,
        quote_symbol=asset.quote_symbol,
        quote_currency=asset.quote_currency,
        icon_url=asset.icon_url,
        last_price_eur=asset.last_price_eur,
        last_price_native=asset.last_price_native,
        last_fx_rate=asset.last_fx_rate,
        last_price_at=asset.last_price_at,
        manual_price_eur=asset.manual_price_eur,
        manual_price_at=asset.manual_price_at,
        effective_price_eur=eff["effective_price_eur"],
        price_source=eff["price_source"],
        is_stale=eff["is_stale"],
        price_age_hours=eff["price_age_hours"],
    )


@router.get("", response_model=list[AssetOut])
def list_assets(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[AssetOut]:
    assets = db.scalars(select(Asset).order_by(Asset.name.asc())).all()
    return [_serialize_asset(a) for a in assets]


@router.post("", response_model=AssetOut, status_code=status.HTTP_201_CREATED)
def create_asset(
    payload: AssetCreate,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> AssetOut:
    isin = payload.isin.strip().upper() if payload.isin and payload.isin.strip() else None
    if isin:
        dup = db.scalar(select(Asset).where(Asset.isin == isin))
        if dup:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Ya existe un activo con ISIN {isin}")

    asset = Asset(
        name=payload.name.strip(),
        isin=isin,
        asset_class=payload.asset_class,
        quote_provider=payload.quote_provider,
        quote_symbol=payload.quote_symbol.strip() if payload.quote_symbol else None,
        quote_currency=payload.quote_currency.upper().strip(),
        icon_url=payload.icon_url.strip() if payload.icon_url and payload.icon_url.strip() else None,
    )
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return _serialize_asset(asset)


@router.put("/{asset_id}", response_model=AssetOut)
def update_asset(
    asset_id: int,
    payload: AssetUpdate,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> AssetOut:
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")

    data = payload.model_dump(exclude_unset=True)
    if "isin" in data:
        isin = data["isin"].strip().upper() if data["isin"] and data["isin"].strip() else None
        if isin and isin != asset.isin:
            dup = db.scalar(select(Asset).where(Asset.isin == isin))
            if dup:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Ya existe un activo con ISIN {isin}")
        asset.isin = isin
        data.pop("isin")

    prev_quote_key = (asset.quote_provider, asset.quote_symbol, asset.quote_currency)

    for field, val in data.items():
        if field == "quote_currency" and val:
            val = val.upper().strip()
        elif field == "icon_url":
            val = val.strip() if isinstance(val, str) and val.strip() else None
        elif isinstance(val, str):
            val = val.strip()
        setattr(asset, field, val)

    # If the quote source/ticker changed, purge stale price history & cached quote from the old symbol
    if (asset.quote_provider, asset.quote_symbol, asset.quote_currency) != prev_quote_key:
        asset.last_price_eur = None
        asset.last_price_native = None
        asset.last_fx_rate = None
        asset.last_price_at = None
        db.execute(delete(PriceHistory).where(PriceHistory.asset_id == asset.id))
        for k in [key for key in _OHLC_CACHE if key[0] == asset.id]:
            _OHLC_CACHE.pop(k, None)

    db.add(asset)
    db.commit()
    db.refresh(asset)
    return _serialize_asset(asset)


@router.put("/{asset_id}/manual-price", response_model=AssetOut)
def set_manual_price(
    asset_id: int,
    payload: ManualPriceRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> AssetOut:
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")

    now = datetime.now(timezone.utc)
    if payload.manual_price_eur is None:
        asset.manual_price_eur = None
        asset.manual_price_at = None
    else:
        asset.manual_price_eur = payload.manual_price_eur
        asset.manual_price_at = now
        today = now.date()
        ph = db.scalar(
            select(PriceHistory).where(PriceHistory.asset_id == asset.id, PriceHistory.price_date == today)
        )
        if ph:
            ph.close_eur = payload.manual_price_eur
            ph.source = "manual"
            db.add(ph)
        else:
            db.add(PriceHistory(asset_id=asset.id, price_date=today, close_eur=payload.manual_price_eur, source="manual"))

    db.add(asset)
    db.commit()
    db.refresh(asset)
    return _serialize_asset(asset)


@router.post("/refresh-quotes", response_model=GenericMessage)
async def trigger_refresh_quotes(
    force: bool = Query(default=True),
    asset_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> GenericMessage:
    if asset_id is not None:
        asset = db.get(Asset, asset_id)
        if not asset:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")
        ok = await refresh_asset_quote(db, asset, force=force)
        return GenericMessage(
            message="Cotización actualizada" if ok else "No se pudo actualizar la cotización",
            extra={"updated": 1 if ok else 0},
        )

    stats = await refresh_all_quotes(db, force=force)
    return GenericMessage(message="Refresco de cotizaciones finalizado", extra=stats)


@router.get("/{asset_id}/price-history", response_model=AssetPriceHistoryOut)
async def get_asset_price_history(
    asset_id: int,
    range: str = Query(default="1A"),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> AssetPriceHistoryOut:
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")

    today = date.today()
    now_utc = datetime.now(timezone.utc)
    rk = (range or "1A").upper()
    if rk == "1M":
        start_d: date | None = today - timedelta(days=30)
    elif rk == "3M":
        start_d = today - timedelta(days=90)
    elif rk == "YTD":
        start_d = date(today.year, 1, 1)
    elif rk in ("1A", "1Y"):
        start_d = today - timedelta(days=365)
    elif rk in ("3A", "3Y"):
        start_d = today - timedelta(days=365 * 3)
    else:
        # MAX / ALL: earliest available record
        start_d = None

    eff = resolve_effective_price(asset)
    ohlc_points: list[dict] = []

    if asset.quote_provider != "manual":
        cache_key = (asset.id, rk)
        cached = _OHLC_CACHE.get(cache_key)
        if cached and (now_utc - cached[0]).total_seconds() < _OHLC_CACHE_TTL_SECONDS:
            ohlc_points = cached[1]
        else:
            try:
                async with httpx.AsyncClient() as client:
                    fetched = await fetch_ohlc_history_eur(
                        asset_class=asset.asset_class,
                        quote_provider=asset.quote_provider,
                        quote_symbol=asset.quote_symbol,
                        quote_currency=asset.quote_currency,
                        range_key=rk,
                        client=client,
                        isin=asset.isin,
                    )
                if fetched:
                    ohlc_points = fetched
                    _OHLC_CACHE[cache_key] = (now_utc, fetched)
                    # Only persist daily-resolution bars into price_history (never 1wk/1mo aggregated bars)
                    if rk in ("1M", "3M", "YTD", "1A", "1Y"):
                        existing_dates = set(
                            db.scalars(
                                select(PriceHistory.price_date).where(PriceHistory.asset_id == asset.id)
                            ).all()
                        )
                        added = False
                        for pt in fetched:
                            if pt["date"] not in existing_dates:
                                db.add(
                                    PriceHistory(
                                        asset_id=asset.id,
                                        price_date=pt["date"],
                                        close_eur=pt["price_eur"],
                                        source=asset.quote_provider,
                                    )
                                )
                                existing_dates.add(pt["date"])
                                added = True
                        if added:
                            db.commit()
            except Exception:
                pass

    # Fallback to SQLite price_history + transaction prices when offline or manual-only
    if not ohlc_points:
        stmt = select(PriceHistory).where(PriceHistory.asset_id == asset.id)
        if start_d is not None:
            stmt = stmt.where(PriceHistory.price_date >= start_d)
        rows = list(db.scalars(stmt.order_by(PriceHistory.price_date.asc())).all())
        if not rows and start_d is not None and asset.quote_provider != "manual":
            try:
                await sync_asset_history(db, asset, start_date=start_d, end_date=today)
                rows = list(db.scalars(stmt.order_by(PriceHistory.price_date.asc())).all())
            except Exception:
                pass

        points_map: dict[date, Decimal] = {r.price_date: r.close_eur for r in rows}
        if not points_map:
            tx_stmt = select(Transaction).where(
                Transaction.asset_id == asset.id,
                Transaction.is_deleted.is_(False),
            )
            if start_d is not None:
                tx_stmt = tx_stmt.where(
                    Transaction.trade_date >= datetime(start_d.year, start_d.month, start_d.day, tzinfo=timezone.utc)
                )
            for tx in db.scalars(tx_stmt.order_by(Transaction.trade_date.asc())).all():
                if tx.unit_price > 0:
                    points_map[tx.trade_date.date()] = tx.unit_price * tx.fx_rate_to_eur

        if eff["effective_price_eur"] is not None:
            points_map[today] = eff["effective_price_eur"]

        ohlc_points = [
            {
                "date": d,
                "open_eur": px,
                "high_eur": px,
                "low_eur": px,
                "price_eur": px,
            }
            for d, px in sorted(points_map.items(), key=lambda kv: kv[0])
        ]
    elif eff["effective_price_eur"] is not None:
        # Ensure latest point reflects effective live price if today isn't included yet
        if ohlc_points[-1]["date"] < today:
            last_c = ohlc_points[-1]["price_eur"]
            live_px = eff["effective_price_eur"]
            ohlc_points = [
                *ohlc_points,
                {
                    "date": today,
                    "open_eur": last_c,
                    "high_eur": max(last_c, live_px),
                    "low_eur": min(last_c, live_px),
                    "price_eur": live_px,
                },
            ]

    # Attach buy (+) and sell (-) markers for this asset onto the matching/nearest chart point
    point_dates = [p["date"] for p in ohlc_points]
    markers: dict[int, dict[str, int | Decimal]] = {}
    if point_dates:
        first_d = point_dates[0]
        tx_rows = db.scalars(
            select(Transaction)
            .where(
                Transaction.asset_id == asset.id,
                Transaction.is_deleted.is_(False),
                Transaction.tx_type.in_(("buy", "initial_position", "reward", "sell")),
            )
            .order_by(Transaction.trade_date.asc())
        ).all()

        for tx in tx_rows:
            tx_d = tx.trade_date.date()
            if tx_d < first_d:
                continue
            pos = bisect_left(point_dates, tx_d)
            if pos >= len(point_dates):
                idx = len(point_dates) - 1
            elif pos == 0:
                idx = 0
            else:
                prev_diff = (tx_d - point_dates[pos - 1]).days
                next_diff = (point_dates[pos] - tx_d).days
                idx = pos if next_diff <= prev_diff else pos - 1

            bucket = markers.setdefault(
                idx,
                {
                    "buy_count": 0,
                    "sell_count": 0,
                    "buy_amount_eur": Decimal("0"),
                    "sell_amount_eur": Decimal("0"),
                },
            )
            if tx.tx_type in ("buy", "initial_position", "reward"):
                bucket["buy_count"] = int(bucket["buy_count"]) + 1
                amt = tx.net_amount_eur if tx.net_amount_eur > 0 else (tx.market_value_ref_eur or Decimal("0"))
                bucket["buy_amount_eur"] = Decimal(bucket["buy_amount_eur"]) + amt
            elif tx.tx_type == "sell":
                bucket["sell_count"] = int(bucket["sell_count"]) + 1
                bucket["sell_amount_eur"] = Decimal(bucket["sell_amount_eur"]) + tx.net_amount_eur

    points_out = [
        PricePointOut(
            date=p["date"],
            price_eur=p["price_eur"],
            open_eur=p.get("open_eur"),
            high_eur=p.get("high_eur"),
            low_eur=p.get("low_eur"),
            buy_count=int(markers[i]["buy_count"]) if i in markers else 0,
            sell_count=int(markers[i]["sell_count"]) if i in markers else 0,
            buy_amount_eur=Decimal(markers[i]["buy_amount_eur"]) if i in markers else Decimal("0"),
            sell_amount_eur=Decimal(markers[i]["sell_amount_eur"]) if i in markers else Decimal("0"),
        )
        for i, p in enumerate(ohlc_points)
    ]

    change_eur: Decimal | None = None
    change_pct: Decimal | None = None
    high_eur: Decimal | None = None
    low_eur: Decimal | None = None
    if len(points_out) >= 2:
        first_px = points_out[0].price_eur
        last_px = points_out[-1].price_eur
        change_eur = last_px - first_px
        if first_px > 0:
            change_pct = (change_eur / first_px) * Decimal("100")
    if points_out:
        high_eur = max((p.high_eur or p.price_eur) for p in points_out)
        low_eur = min((p.low_eur or p.price_eur) for p in points_out)

    return AssetPriceHistoryOut(
        asset_id=asset.id,
        asset_name=asset.name,
        isin=asset.isin,
        asset_class=asset.asset_class,
        quote_symbol=asset.quote_symbol,
        icon_url=asset.icon_url,
        current_price_eur=eff["effective_price_eur"] or (points_out[-1].price_eur if points_out else None),
        price_source=eff["price_source"],
        change_eur=change_eur,
        change_pct=change_pct,
        period_high_eur=high_eur,
        period_low_eur=low_eur,
        points=points_out,
    )


@router.delete("/{asset_id}", response_model=GenericMessage)
def delete_asset(
    asset_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> GenericMessage:
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")
    has_tx = db.scalar(select(Transaction.id).where(Transaction.asset_id == asset_id).limit(1))
    if has_tx is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No se puede eliminar un activo con transacciones asociadas en el ledger",
        )
    db.delete(asset)
    db.commit()
    return GenericMessage(message="Activo eliminado")
