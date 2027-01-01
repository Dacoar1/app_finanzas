from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.security import get_current_user
from app.config import Settings, get_settings
from app.db import get_db
from app.engine.fifo import LedgerTx, run_fifo_engine
from app.engine.history import build_portfolio_history
from app.engine.metrics import compute_portfolio_breakdown
from app.models import Asset, PendingEmail, Transaction, User
from app.quotes.service import refresh_all_quotes, resolve_effective_price
from app.schemas import AssetLotsDetailOut, DashboardSummaryOut, HistoryPointOut, OpenLotOut, RealizedEventOut

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


def _load_active_ledger(db: Session) -> list[LedgerTx]:
    rows = db.scalars(
        select(Transaction)
        .where(Transaction.is_deleted.is_(False))
        .order_by(Transaction.trade_date.asc(), Transaction.id.asc())
    ).all()
    return [
        LedgerTx(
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
        for tx in rows
    ]


@router.get("/summary", response_model=DashboardSummaryOut)
async def dashboard_summary(
    refresh: bool = Query(default=True),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    _user: User = Depends(get_current_user),
) -> DashboardSummaryOut:
    if refresh and settings.app_env != "test":
        try:
            await refresh_all_quotes(db, force=False)
        except Exception:
            pass

    ledger = _load_active_ledger(db)
    fifo = run_fifo_engine(ledger)

    assets = db.scalars(select(Asset)).all()
    asset_info: dict[int, dict] = {}
    for a in assets:
        eff = resolve_effective_price(a)
        asset_info[a.id] = {
            "name": a.name,
            "isin": a.isin,
            "asset_class": a.asset_class,
            "quote_symbol": a.quote_symbol,
            "icon_url": a.icon_url,
            **eff,
        }

    breakdown = compute_portfolio_breakdown(fifo, asset_info)

    pending_count = db.scalar(
        select(func.count(PendingEmail.id)).where(
            PendingEmail.status.in_(["parse_error", "needs_review", "needs_transfer_pair"])
        )
    ) or 0
    unreviewed_count = db.scalar(
        select(func.count(Transaction.id)).where(
            Transaction.is_deleted.is_(False),
            Transaction.review_status == "auto_unreviewed",
        )
    ) or 0

    return DashboardSummaryOut(
        **breakdown,
        pending_count=pending_count,
        unreviewed_count=unreviewed_count,
    )


@router.get("/history", response_model=list[HistoryPointOut])
def dashboard_history(
    range: str = Query(default="ALL"),
    asset_ids: str | None = Query(default=None),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[HistoryPointOut]:
    parsed_ids: set[int] | None = None
    if asset_ids:
        parsed_ids = {int(tok.strip()) for tok in asset_ids.split(",") if tok.strip().isdigit()}
        if not parsed_ids:
            parsed_ids = None
    points = build_portfolio_history(db, range_key=range, asset_ids=parsed_ids)
    return [HistoryPointOut(**p) for p in points]


@router.get("/lots/{asset_id}", response_model=AssetLotsDetailOut)
def asset_lots_detail(
    asset_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> AssetLotsDetailOut:
    asset = db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")

    ledger = _load_active_ledger(db)
    fifo = run_fifo_engine(ledger)

    open_lots = [
        OpenLotOut(
            acq_date=l.acq_date,
            platform=l.platform,
            quantity=l.quantity,
            cost_eur=l.cost_eur,
            unit_cost_eur=l.unit_cost_eur,
            fiscal_ref_eur=l.fiscal_ref_eur,
            source_tx_id=l.source_tx_id,
        )
        for l in fifo.open_lots_by_asset.get(asset_id, [])
    ]
    realized = [
        RealizedEventOut(
            sell_date=ev.sell_date,
            acq_date=ev.acq_date,
            platform=ev.platform,
            quantity=ev.quantity,
            cost_eur=ev.cost_eur,
            proceeds_eur=ev.proceeds_eur,
            realized_pnl_eur=ev.realized_pnl_eur,
            sell_tx_id=ev.sell_tx_id,
        )
        for ev in fifo.realized_events_by_asset.get(asset_id, [])
    ]
    return AssetLotsDetailOut(
        asset_id=asset.id,
        asset_name=asset.name,
        open_lots=open_lots,
        realized_events=realized,
    )
