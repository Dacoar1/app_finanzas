from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.engine.fifo import LedgerTx, ZERO, run_fifo_engine
from app.models import Asset, DailySnapshot, PriceHistory, Transaction
from app.quotes.service import resolve_effective_price


def _tx_to_ledger(tx: Transaction) -> LedgerTx:
    return LedgerTx(
        id=tx.id,
        platform=tx.platform,
        asset_id=tx.asset_id,
        tx_type=tx.tx_type,
        trade_date=tx.trade_date,
        quantity=tx.quantity,
        net_amount_eur=tx.net_amount_eur,
        gross_amount=tx.gross_amount,
        fees=tx.fees,
        tax_withheld=tx.tax_withheld,
        fx_rate_to_eur=tx.fx_rate_to_eur,
        market_value_ref_eur=tx.market_value_ref_eur,
        transfer_group_id=tx.transfer_group_id,
        split_ratio=tx.split_ratio,
    )


def _range_start_date(range_key: str, first_tx_date: date, today: date) -> date:
    rk = (range_key or "MAX").upper()
    if rk == "1M":
        return max(first_tx_date, today - timedelta(days=30))
    if rk == "3M":
        return max(first_tx_date, today - timedelta(days=90))
    if rk == "YTD":
        return max(first_tx_date, date(today.year, 1, 1))
    if rk in ("1Y", "1A"):
        return max(first_tx_date, today - timedelta(days=365))
    if rk in ("3Y", "3A"):
        return max(first_tx_date, today - timedelta(days=365 * 3))
    return first_tx_date


def build_portfolio_history(
    db: Session,
    range_key: str = "ALL",
    asset_ids: set[int] | None = None,
) -> list[dict]:
    """Reconstructs daily portfolio value vs invested capital using price_history + snapshots + tx fallback.

    When asset_ids is provided, accumulates only the selected assets while still running full FIFO
    so Spanish fund transfers carry over their exact original cost basis.
    """
    txs = list(
        db.scalars(
            select(Transaction)
            .where(Transaction.is_deleted.is_(False))
            .order_by(Transaction.trade_date.asc(), Transaction.id.asc())
        ).all()
    )
    if not txs:
        return []

    filtered_txs = [t for t in txs if asset_ids is None or t.asset_id in asset_ids]
    if not filtered_txs:
        return []

    today = date.today()
    first_tx_date = min(tx.trade_date.date() for tx in filtered_txs)
    start_d = _range_start_date(range_key, first_tx_date, today)

    # Load daily snapshots only for full-portfolio queries
    snapshots = (
        {
            s.snapshot_date: s
            for s in db.scalars(
                select(DailySnapshot).where(DailySnapshot.snapshot_date >= start_d)
            ).all()
        }
        if asset_ids is None
        else {}
    )

    price_by_asset: dict[int, dict[date, Decimal]] = defaultdict(dict)
    for ph in db.scalars(select(PriceHistory).order_by(PriceHistory.price_date.asc())).all():
        price_by_asset[ph.asset_id][ph.price_date] = ph.close_eur

    # Also seed known transaction execution unit prices as fallback historical points
    for tx in txs:
        if tx.unit_price > ZERO and tx.tx_type in ("buy", "sell", "initial_position", "transfer_in", "transfer_out"):
            px_eur = tx.unit_price * tx.fx_rate_to_eur
            d = tx.trade_date.date()
            price_by_asset[tx.asset_id].setdefault(d, px_eur)

    assets = {a.id: a for a in db.scalars(select(Asset)).all()}
    for aid, asset in assets.items():
        eff = resolve_effective_price(asset)["effective_price_eur"]
        if eff is not None:
            price_by_asset[aid][today] = eff

    # Pre-sort price dates per asset for fast carry-forward lookup
    sorted_price_dates: dict[int, list[tuple[date, Decimal]]] = {
        aid: sorted(dmap.items(), key=lambda kv: kv[0]) for aid, dmap in price_by_asset.items()
    }

    def _lookup_price(aid: int, target: date) -> Decimal | None:
        series = sorted_price_dates.get(aid)
        if not series:
            return None
        last_val: Decimal | None = None
        for d, val in series:
            if d <= target:
                last_val = val
            else:
                break
        return last_val

    ledger_txs = [_tx_to_ledger(t) for t in txs]

    # Collect buy/sell event markers per date for the selected assets (filtered_txs)
    events_by_date: dict[date, dict[str, int | Decimal]] = defaultdict(
        lambda: {
            "buy_count": 0,
            "sell_count": 0,
            "buy_amount_eur": ZERO,
            "sell_amount_eur": ZERO,
        }
    )
    event_dates_in_range: set[date] = set()
    for tx in filtered_txs:
        td = tx.trade_date.date()
        if td < start_d or td > today:
            continue
        if tx.tx_type in ("buy", "initial_position", "reward"):
            events_by_date[td]["buy_count"] = int(events_by_date[td]["buy_count"]) + 1
            amt = tx.net_amount_eur if tx.net_amount_eur > ZERO else (tx.market_value_ref_eur or ZERO)
            events_by_date[td]["buy_amount_eur"] = Decimal(events_by_date[td]["buy_amount_eur"]) + amt
            event_dates_in_range.add(td)
        elif tx.tx_type == "sell":
            events_by_date[td]["sell_count"] = int(events_by_date[td]["sell_count"]) + 1
            events_by_date[td]["sell_amount_eur"] = Decimal(events_by_date[td]["sell_amount_eur"]) + tx.net_amount_eur
            event_dates_in_range.add(td)

    # Sample dates: daily for <= 400 days, sampled + all exact buy/sell dates for multi-year ranges
    total_days = (today - start_d).days
    step = 1 if total_days <= 400 else max(1, total_days // 365)

    sample_set: set[date] = set(event_dates_in_range)
    cur = start_d
    while cur <= today:
        sample_set.add(cur)
        cur += timedelta(days=step)
    sample_set.add(today)
    sample_dates = sorted(sample_set)

    points: list[dict] = []
    for d in sample_dates:
        ev = events_by_date.get(d)
        ev_fields = {
            "buy_count": int(ev["buy_count"]) if ev else 0,
            "sell_count": int(ev["sell_count"]) if ev else 0,
            "buy_amount_eur": Decimal(ev["buy_amount_eur"]) if ev else ZERO,
            "sell_amount_eur": Decimal(ev["sell_amount_eur"]) if ev else ZERO,
        }

        # Use stored daily snapshot if available and not today (today uses live value)
        if d != today and d in snapshots:
            snap = snapshots[d]
            points.append(
                {
                    "date": d,
                    "portfolio_value_eur": snap.total_value_eur,
                    "invested_capital_eur": snap.total_invested_eur,
                    **ev_fields,
                }
            )
            continue

        cutoff_dt = datetime(d.year, d.month, d.day, 23, 59, 59, tzinfo=timezone.utc)
        txs_up_to_d = [
            lt for lt in ledger_txs
            if (lt.trade_date.replace(tzinfo=timezone.utc) if lt.trade_date.tzinfo is None else lt.trade_date.astimezone(timezone.utc))
            <= cutoff_dt
        ]
        if not txs_up_to_d:
            continue

        fifo = run_fifo_engine(txs_up_to_d)
        val_total = ZERO
        inv_total = ZERO
        for aid, lots in fifo.open_lots_by_asset.items():
            if asset_ids is not None and aid not in asset_ids:
                continue
            qty = sum((lot.quantity for lot in lots), ZERO)
            cost = sum((lot.cost_eur for lot in lots), ZERO)
            inv_total += cost
            px = _lookup_price(aid, d)
            val_total += (qty * px) if px is not None else cost

        points.append(
            {
                "date": d,
                "portfolio_value_eur": val_total,
                "invested_capital_eur": inv_total,
                **ev_fields,
            }
        )

    return points
