from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import get_current_user
from app.db import get_db
from app.models import Asset, PriceHistory, Transaction, User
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

    for field, val in data.items():
        if field == "quote_currency" and val:
            val = val.upper().strip()
        elif isinstance(val, str):
            val = val.strip()
        setattr(asset, field, val)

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
    rk = (range or "1A").upper()
    if rk == "1M":
        start_d = today - timedelta(days=30)
    elif rk == "3M":
        start_d = today - timedelta(days=90)
    elif rk == "YTD":
        start_d = date(today.year, 1, 1)
    elif rk in ("1A", "1Y"):
        start_d = today - timedelta(days=365)
    elif rk in ("3A", "3Y"):
        start_d = today - timedelta(days=365 * 3)
    else:
        start_d = today - timedelta(days=365 * 5)

    rows = list(
        db.scalars(
            select(PriceHistory)
            .where(PriceHistory.asset_id == asset.id, PriceHistory.price_date >= start_d)
            .order_by(PriceHistory.price_date.asc())
        ).all()
    )

    # Auto-sync missing daily market history from provider if cache is sparse or missing early/recent data
    needs_sync = (
        asset.quote_provider != "manual"
        and (
            len(rows) < 10
            or (rows and (rows[0].price_date - start_d).days > 14)
            or (rows and (today - rows[-1].price_date).days > 4)
        )
    )
    if needs_sync:
        try:
            inserted = await sync_asset_history(db, asset, start_date=start_d, end_date=today)
            if inserted > 0:
                rows = list(
                    db.scalars(
                        select(PriceHistory)
                        .where(PriceHistory.asset_id == asset.id, PriceHistory.price_date >= start_d)
                        .order_by(PriceHistory.price_date.asc())
                    ).all()
                )
        except Exception:
            pass

    eff = resolve_effective_price(asset)
    points_map: dict[date, Decimal] = {r.price_date: r.close_eur for r in rows}

    # If manual-only or provider returned nothing, fall back to known tx unit prices
    if not points_map:
        txs = db.scalars(
            select(Transaction)
            .where(
                Transaction.asset_id == asset.id,
                Transaction.is_deleted.is_(False),
                Transaction.trade_date >= datetime(start_d.year, start_d.month, start_d.day, tzinfo=timezone.utc),
            )
            .order_by(Transaction.trade_date.asc())
        ).all()
        for tx in txs:
            if tx.unit_price > 0:
                points_map[tx.trade_date.date()] = tx.unit_price * tx.fx_rate_to_eur

    if eff["effective_price_eur"] is not None:
        points_map[today] = eff["effective_price_eur"]

    sorted_pts = sorted(points_map.items(), key=lambda kv: kv[0])
    points_out = [PricePointOut(date=d, price_eur=px) for d, px in sorted_pts]

    change_eur: Decimal | None = None
    change_pct: Decimal | None = None
    high_eur: Decimal | None = None
    low_eur: Decimal | None = None
    if len(sorted_pts) >= 2:
        first_px = sorted_pts[0][1]
        last_px = sorted_pts[-1][1]
        change_eur = last_px - first_px
        if first_px > 0:
            change_pct = (change_eur / first_px) * Decimal("100")
    if sorted_pts:
        prices = [px for _, px in sorted_pts]
        high_eur = max(prices)
        low_eur = min(prices)

    return AssetPriceHistoryOut(
        asset_id=asset.id,
        asset_name=asset.name,
        isin=asset.isin,
        asset_class=asset.asset_class,
        current_price_eur=eff["effective_price_eur"] or (sorted_pts[-1][1] if sorted_pts else None),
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
