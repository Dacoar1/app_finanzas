from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from typing import Iterable

ZERO = Decimal("0")
EPS = Decimal("0.0000000001")


@dataclass(frozen=True)
class LedgerTx:
    id: int
    platform: str
    asset_id: int
    tx_type: str  # buy | sell | transfer_out | transfer_in | reward | initial_position | dividend | split
    trade_date: datetime
    quantity: Decimal
    net_amount_eur: Decimal
    gross_amount: Decimal = ZERO
    fees: Decimal = ZERO
    tax_withheld: Decimal = ZERO
    fx_rate_to_eur: Decimal = Decimal("1")
    market_value_ref_eur: Decimal | None = None
    transfer_group_id: str | None = None
    split_ratio: Decimal | None = None


@dataclass
class FifoLot:
    acq_date: datetime
    platform: str
    asset_id: int
    quantity: Decimal
    cost_eur: Decimal
    source_tx_id: int
    fiscal_ref_eur: Decimal | None = None

    @property
    def unit_cost_eur(self) -> Decimal:
        if self.quantity <= ZERO:
            return ZERO
        return self.cost_eur / self.quantity


@dataclass
class RealizedEvent:
    sell_date: datetime
    acq_date: datetime
    platform: str
    asset_id: int
    quantity: Decimal
    cost_eur: Decimal
    proceeds_eur: Decimal
    realized_pnl_eur: Decimal
    sell_tx_id: int


@dataclass
class Cashflow:
    dt: datetime
    amount_eur: Decimal  # Negative = outflow (investment), Positive = inflow (sale/dividend/terminal value)


@dataclass
class FifoResult:
    open_lots_by_asset: dict[int, list[FifoLot]] = field(default_factory=dict)
    realized_events_by_asset: dict[int, list[RealizedEvent]] = field(default_factory=dict)
    realized_pnl_eur: Decimal = ZERO
    dividends_gross_eur: Decimal = ZERO
    dividends_tax_eur: Decimal = ZERO
    dividends_net_eur: Decimal = ZERO
    total_fiscal_ref_rewards_eur: Decimal = ZERO
    cashflows: list[Cashflow] = field(default_factory=list)


_TX_ORDER_PRIORITY = {
    "initial_position": 0,
    "buy": 1,
    "reward": 1,
    "transfer_out": 2,
    "transfer_in": 3,
    "split": 4,
    "sell": 5,
    "dividend": 6,
}


def _normalize_dt(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _buy_cost_eur(tx: LedgerTx) -> Decimal:
    """For buys/initial positions, net_amount_eur already represents total out-of-pocket EUR (incl. fees).
    If net_amount_eur is 0 but gross_amount > 0, fall back to (gross + fees) * fx_rate_to_eur.
    """
    if tx.net_amount_eur > ZERO:
        return tx.net_amount_eur
    return (tx.gross_amount + tx.fees) * tx.fx_rate_to_eur


def _sell_proceeds_eur(tx: LedgerTx) -> Decimal:
    """For sells, fees are subtracted from net proceeds."""
    if tx.net_amount_eur > ZERO:
        return tx.net_amount_eur
    raw = (tx.gross_amount - tx.fees) * tx.fx_rate_to_eur
    return raw if raw > ZERO else ZERO


def _consume_fifo_lots(
    lots: deque[FifoLot],
    qty_to_consume: Decimal,
) -> list[FifoLot]:
    """Consumes qty_to_consume in FIFO order, returning the consumed slices."""
    remaining = qty_to_consume
    consumed: list[FifoLot] = []

    while remaining > EPS and lots:
        head = lots[0]
        if head.quantity <= remaining + EPS:
            consumed.append(lots.popleft())
            remaining -= head.quantity
        else:
            ratio = remaining / head.quantity
            cost_slice = head.cost_eur * ratio
            fiscal_slice = head.fiscal_ref_eur * ratio if head.fiscal_ref_eur is not None else None
            consumed.append(
                FifoLot(
                    acq_date=head.acq_date,
                    platform=head.platform,
                    asset_id=head.asset_id,
                    quantity=remaining,
                    cost_eur=cost_slice,
                    source_tx_id=head.source_tx_id,
                    fiscal_ref_eur=fiscal_slice,
                )
            )
            head.quantity -= remaining
            head.cost_eur -= cost_slice
            if head.fiscal_ref_eur is not None and fiscal_slice is not None:
                head.fiscal_ref_eur -= fiscal_slice
            remaining = ZERO

    return consumed


def run_fifo_engine(transactions: Iterable[LedgerTx]) -> FifoResult:
    ordered = sorted(
        transactions,
        key=lambda t: (_normalize_dt(t.trade_date), _TX_ORDER_PRIORITY.get(t.tx_type, 99), t.id),
    )

    lots_map: dict[int, deque[FifoLot]] = defaultdict(deque)
    realized_map: dict[int, list[RealizedEvent]] = defaultdict(list)
    pending_transfers: dict[str, tuple[Decimal, list[FifoLot]]] = {}

    result = FifoResult()

    for tx in ordered:
        dt = _normalize_dt(tx.trade_date)

        if tx.tx_type in ("buy", "initial_position"):
            cost_eur = _buy_cost_eur(tx)
            if tx.quantity > ZERO:
                lots_map[tx.asset_id].append(
                    FifoLot(
                        acq_date=dt,
                        platform=tx.platform,
                        asset_id=tx.asset_id,
                        quantity=tx.quantity,
                        cost_eur=cost_eur,
                        source_tx_id=tx.id,
                    )
                )
            if cost_eur > ZERO:
                result.cashflows.append(Cashflow(dt=dt, amount_eur=-cost_eur))

        elif tx.tx_type == "reward":
            # Crypto.com promotional CRO -> BTC: out-of-pocket cost = 0 EUR, fiscal ref stored separately
            fiscal_ref = tx.market_value_ref_eur if tx.market_value_ref_eur is not None else ZERO
            if tx.quantity > ZERO:
                lots_map[tx.asset_id].append(
                    FifoLot(
                        acq_date=dt,
                        platform=tx.platform,
                        asset_id=tx.asset_id,
                        quantity=tx.quantity,
                        cost_eur=ZERO,
                        source_tx_id=tx.id,
                        fiscal_ref_eur=fiscal_ref,
                    )
                )
            result.total_fiscal_ref_rewards_eur += fiscal_ref

        elif tx.tx_type == "sell":
            if tx.quantity <= ZERO:
                continue
            proceeds_eur = _sell_proceeds_eur(tx)
            consumed = _consume_fifo_lots(lots_map[tx.asset_id], tx.quantity)
            consumed_qty = sum((c.quantity for c in consumed), ZERO)

            allocated_proceeds = ZERO
            last_idx = len(consumed) - 1
            for idx, slice_lot in enumerate(consumed):
                if idx == last_idx:
                    slice_proceeds = proceeds_eur - allocated_proceeds
                else:
                    slice_proceeds = (proceeds_eur * slice_lot.quantity) / consumed_qty if consumed_qty > ZERO else ZERO
                    allocated_proceeds += slice_proceeds
                slice_pnl = slice_proceeds - slice_lot.cost_eur
                ev = RealizedEvent(
                    sell_date=dt,
                    acq_date=slice_lot.acq_date,
                    platform=tx.platform,
                    asset_id=tx.asset_id,
                    quantity=slice_lot.quantity,
                    cost_eur=slice_lot.cost_eur,
                    proceeds_eur=slice_proceeds,
                    realized_pnl_eur=slice_pnl,
                    sell_tx_id=tx.id,
                )
                realized_map[tx.asset_id].append(ev)
                result.realized_pnl_eur += slice_pnl

            if proceeds_eur > ZERO:
                result.cashflows.append(Cashflow(dt=dt, amount_eur=proceeds_eur))

        elif tx.tx_type == "transfer_out":
            if tx.quantity <= ZERO:
                continue
            consumed = _consume_fifo_lots(lots_map[tx.asset_id], tx.quantity)
            total_out = sum((c.quantity for c in consumed), ZERO)
            if tx.transfer_group_id and total_out > ZERO:
                pending_transfers[tx.transfer_group_id] = (total_out, consumed)

        elif tx.tx_type == "transfer_in":
            if tx.quantity <= ZERO:
                continue
            carried = pending_transfers.pop(tx.transfer_group_id, None) if tx.transfer_group_id else None
            if carried:
                total_out, orig_lots = carried
                allocated_qty = ZERO
                last_idx = len(orig_lots) - 1
                for idx, orig in enumerate(orig_lots):
                    if idx == last_idx:
                        new_qty = tx.quantity - allocated_qty
                    else:
                        new_qty = (tx.quantity * orig.quantity) / total_out if total_out > ZERO else ZERO
                        allocated_qty += new_qty
                    # Spanish fund transfer: preserves original acquisition date and original cost basis
                    lots_map[tx.asset_id].append(
                        FifoLot(
                            acq_date=orig.acq_date,
                            platform=tx.platform,
                            asset_id=tx.asset_id,
                            quantity=new_qty,
                            cost_eur=orig.cost_eur,
                            source_tx_id=tx.id,
                            fiscal_ref_eur=orig.fiscal_ref_eur,
                        )
                    )
                # Keep chronological order by original acquisition date for future FIFO sales
                lots_map[tx.asset_id] = deque(sorted(lots_map[tx.asset_id], key=lambda l: l.acq_date))
            else:
                # Fallback if unpaired transfer_in exists manually
                cost_eur = _buy_cost_eur(tx)
                lots_map[tx.asset_id].append(
                    FifoLot(
                        acq_date=dt,
                        platform=tx.platform,
                        asset_id=tx.asset_id,
                        quantity=tx.quantity,
                        cost_eur=cost_eur,
                        source_tx_id=tx.id,
                    )
                )

        elif tx.tx_type == "split":
            ratio = tx.split_ratio or ZERO
            if ratio > ZERO:
                for lot in lots_map[tx.asset_id]:
                    lot.quantity = lot.quantity * ratio

        elif tx.tx_type == "dividend":
            gross_eur = tx.gross_amount * tx.fx_rate_to_eur
            tax_eur = tx.tax_withheld * tx.fx_rate_to_eur
            net_eur = tx.net_amount_eur if tx.net_amount_eur > ZERO else max(ZERO, gross_eur - tax_eur)
            if gross_eur == ZERO and net_eur > ZERO:
                gross_eur = net_eur + tax_eur
            result.dividends_gross_eur += gross_eur
            result.dividends_tax_eur += tax_eur
            result.dividends_net_eur += net_eur
            if net_eur > ZERO:
                result.cashflows.append(Cashflow(dt=dt, amount_eur=net_eur))

    result.open_lots_by_asset = {aid: list(q) for aid, q in lots_map.items() if q}
    result.realized_events_by_asset = dict(realized_map)
    return result
