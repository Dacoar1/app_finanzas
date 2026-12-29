from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Asset, PriceHistory, Transaction
from app.quotes.providers import (
    fetch_crypto_price_eur,
    fetch_daily_history_eur,
    fetch_fund_nav_eur,
    fetch_yahoo_price_eur,
)

TTL_SECONDS_BY_CLASS = {
    "crypto": 60,        # 1 minute
    "stock": 300,        # 5 minutes
    "etf": 300,          # 5 minutes
    "fund": 24 * 3600,   # Daily NAV
}

STALE_HOURS_BY_CLASS = {
    "crypto": 24.0,
    "stock": 48.0,
    "etf": 48.0,
    "fund": 120.0,  # Funds often publish NAV at T+1/T+2 + weekends/holidays
}


def resolve_effective_price(asset: Asset, now: datetime | None = None) -> dict:
    """Resolves the active EUR price (provider vs manual fallback) and staleness metadata."""
    ref_now = now or datetime.now(timezone.utc)

    def _as_utc(dt: datetime | None) -> datetime | None:
        if dt is None:
            return None
        return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)

    last_at = _as_utc(asset.last_price_at)
    manual_at = _as_utc(asset.manual_price_at)

    # Prefer manual price if provider is manual, or if manual price is newer than last provider quote
    use_manual = False
    if asset.manual_price_eur is not None:
        if asset.quote_provider == "manual" or asset.last_price_eur is None:
            use_manual = True
        elif manual_at and (last_at is None or manual_at >= last_at):
            use_manual = True

    if use_manual:
        age_hours = (ref_now - manual_at).total_seconds() / 3600.0 if manual_at else None
        return {
            "effective_price_eur": asset.manual_price_eur,
            "price_source": "manual",
            "is_stale": False,
            "price_age_hours": round(age_hours, 1) if age_hours is not None else None,
        }

    if asset.last_price_eur is not None:
        age_hours = (ref_now - last_at).total_seconds() / 3600.0 if last_at else None
        stale_limit = STALE_HOURS_BY_CLASS.get(asset.asset_class, 48.0)
        is_stale = age_hours is not None and age_hours > stale_limit
        return {
            "effective_price_eur": asset.last_price_eur,
            "price_source": asset.quote_provider,
            "is_stale": is_stale,
            "price_age_hours": round(age_hours, 1) if age_hours is not None else None,
        }

    return {
        "effective_price_eur": None,
        "price_source": "none",
        "is_stale": True,
        "price_age_hours": None,
    }


def _needs_refresh(asset: Asset, force: bool, now: datetime) -> bool:
    if asset.quote_provider == "manual":
        return False
    if force:
        return True
    if asset.last_price_at is None or asset.last_price_eur is None:
        return True
    last_at = asset.last_price_at
    if last_at.tzinfo is None:
        last_at = last_at.replace(tzinfo=timezone.utc)
    ttl = TTL_SECONDS_BY_CLASS.get(asset.asset_class, 300)
    return (now - last_at).total_seconds() >= ttl


async def refresh_asset_quote(db: Session, asset: Asset, force: bool = False) -> bool:
    now = datetime.now(timezone.utc)
    if not _needs_refresh(asset, force=force, now=now):
        return False

    result: tuple[Decimal, Decimal, Decimal] | None = None
    async with httpx.AsyncClient() as client:
        if asset.asset_class == "crypto" or asset.quote_provider in ("binance", "coingecko"):
            result = await fetch_crypto_price_eur(asset.quote_symbol or asset.name, asset.quote_provider, client)
        elif asset.asset_class == "fund" or asset.quote_provider in ("ft", "morningstar"):
            result = await fetch_fund_nav_eur(asset.isin, asset.quote_symbol, client)
        elif asset.quote_provider == "yahoo" and asset.quote_symbol:
            result = await fetch_yahoo_price_eur(asset.quote_symbol, asset.quote_currency, client)

    if not result:
        return False

    price_eur, price_native, fx_rate = result
    asset.last_price_eur = price_eur
    asset.last_price_native = price_native
    asset.last_fx_rate = fx_rate
    asset.last_price_at = now
    db.add(asset)

    # Upsert today's close into price_history
    today = now.date()
    existing = db.scalar(
        select(PriceHistory).where(PriceHistory.asset_id == asset.id, PriceHistory.price_date == today)
    )
    if existing:
        existing.close_eur = price_eur
        existing.source = asset.quote_provider
        db.add(existing)
    else:
        db.add(PriceHistory(asset_id=asset.id, price_date=today, close_eur=price_eur, source=asset.quote_provider))

    db.commit()

    # When force-refreshing, also backfill daily historical closes so the chart curve is rich
    if force:
        earliest_dt = db.scalar(
            select(func.min(Transaction.trade_date)).where(
                Transaction.asset_id == asset.id,
                Transaction.is_deleted.is_(False),
            )
        )
        if earliest_dt is not None:
            try:
                await sync_asset_history(db, asset, start_date=earliest_dt.date(), end_date=today)
            except Exception:
                pass

    return True


async def refresh_all_quotes(db: Session, force: bool = False, only_funds: bool = False) -> dict[str, int]:
    stmt = select(Asset)
    if only_funds:
        stmt = stmt.where(Asset.asset_class == "fund")
    assets = list(db.scalars(stmt).all())

    updated = 0
    failed = 0
    for asset in assets:
        if asset.quote_provider == "manual":
            continue
        ok = await refresh_asset_quote(db, asset, force=force)
        if ok:
            updated += 1
        elif _needs_refresh(asset, force=force, now=datetime.now(timezone.utc)):
            failed += 1
    return {"checked": len(assets), "updated": updated, "failed": failed}


async def sync_asset_history(db: Session, asset: Asset, start_date: date, end_date: date | None = None) -> int:
    """Downloads missing daily historical prices into price_history for chart reconstruction."""
    end_d = end_date or date.today()
    if asset.quote_provider == "manual":
        return 0
    if not asset.quote_symbol and not asset.isin:
        return 0

    async with httpx.AsyncClient() as client:
        points = await fetch_daily_history_eur(
            asset_class=asset.asset_class,
            quote_provider=asset.quote_provider,
            quote_symbol=asset.quote_symbol,
            quote_currency=asset.quote_currency,
            start_date=start_date,
            end_date=end_d,
            client=client,
            isin=asset.isin,
        )

    if not points:
        return 0

    existing_dates = set(
        db.scalars(
            select(PriceHistory.price_date).where(
                PriceHistory.asset_id == asset.id,
                PriceHistory.price_date >= start_date,
                PriceHistory.price_date <= end_d,
            )
        ).all()
    )

    inserted = 0
    for d, close_eur in points:
        if d not in existing_dates:
            db.add(PriceHistory(asset_id=asset.id, price_date=d, close_eur=close_eur, source=asset.quote_provider))
            inserted += 1
    if inserted:
        db.commit()
    return inserted
