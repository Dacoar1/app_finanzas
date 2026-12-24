from datetime import datetime, timezone
from decimal import Decimal

from app.engine.fifo import LedgerTx, run_fifo_engine


def _dt(y: int, m: int, d: int) -> datetime:
    return datetime(y, m, d, 12, 0, tzinfo=timezone.utc)


def test_fifo_partial_and_multi_lot_sale_with_fees():
    txs = [
        # Lot 1: 10 units @ 100 EUR + 5 EUR fee = 1005 EUR
        LedgerTx(
            id=1, platform="trade_republic", asset_id=1, tx_type="buy",
            trade_date=_dt(2025, 1, 10), quantity=Decimal("10"),
            gross_amount=Decimal("1000"), fees=Decimal("5"), net_amount_eur=Decimal("1005"),
        ),
        # Lot 2: 10 units @ 120 EUR + 0 EUR fee = 1200 EUR
        LedgerTx(
            id=2, platform="trade_republic", asset_id=1, tx_type="buy",
            trade_date=_dt(2025, 3, 10), quantity=Decimal("10"),
            gross_amount=Decimal("1200"), fees=Decimal("0"), net_amount_eur=Decimal("1200"),
        ),
        # Sell 15 units @ 150 EUR - 10 EUR fee = 2240 EUR net proceeds
        # Consumes all 10 from Lot 1 (cost 1005) + 5 from Lot 2 (cost 600) = 1605 cost
        # Realized P&L = 2240 - 1605 = 635 EUR
        LedgerTx(
            id=3, platform="trade_republic", asset_id=1, tx_type="sell",
            trade_date=_dt(2025, 6, 1), quantity=Decimal("15"),
            gross_amount=Decimal("2250"), fees=Decimal("10"), net_amount_eur=Decimal("2240"),
        ),
    ]

    res = run_fifo_engine(txs)
    assert res.realized_pnl_eur == Decimal("635")
    open_lots = res.open_lots_by_asset[1]
    assert len(open_lots) == 1
    assert open_lots[0].quantity == Decimal("5")
    assert open_lots[0].cost_eur == Decimal("600")
    assert open_lots[0].acq_date == _dt(2025, 3, 10)


def test_spanish_fund_transfer_preserves_original_fifo_dates_and_costs():
    txs = [
        # Original fund A: two purchases
        LedgerTx(
            id=1, platform="myinvestor", asset_id=10, tx_type="buy",
            trade_date=_dt(2024, 1, 15), quantity=Decimal("10"),
            net_amount_eur=Decimal("1000"),
        ),
        LedgerTx(
            id=2, platform="myinvestor", asset_id=10, tx_type="buy",
            trade_date=_dt(2024, 6, 15), quantity=Decimal("10"),
            net_amount_eur=Decimal("1200"),
        ),
        # Transfer 15 shares out of Fund A -> 30 shares into Fund B (tax-deferred, 0 realized PnL)
        # Consumes 10 from lot 1 (cost 1000, date 2024-01-15) + 5 from lot 2 (cost 600, date 2024-06-15)
        LedgerTx(
            id=3, platform="myinvestor", asset_id=10, tx_type="transfer_out",
            trade_date=_dt(2025, 2, 1), quantity=Decimal("15"),
            net_amount_eur=Decimal("2100"), transfer_group_id="tr-001",
        ),
        LedgerTx(
            id=4, platform="myinvestor", asset_id=20, tx_type="transfer_in",
            trade_date=_dt(2025, 2, 4), quantity=Decimal("30"),
            net_amount_eur=Decimal("2100"), transfer_group_id="tr-001",
        ),
    ]

    res = run_fifo_engine(txs)
    # Tax-deferred transfer: realized gain must be 0
    assert res.realized_pnl_eur == Decimal("0")

    # Fund A keeps 5 shares @ 600 EUR from 2024-06-15
    lots_a = res.open_lots_by_asset[10]
    assert len(lots_a) == 1
    assert lots_a[0].quantity == Decimal("5")
    assert lots_a[0].cost_eur == Decimal("600")

    # Fund B receives 20 shares (cost 1000, date 2024-01-15) + 10 shares (cost 600, date 2024-06-15)
    lots_b = res.open_lots_by_asset[20]
    assert len(lots_b) == 2
    assert lots_b[0].acq_date == _dt(2024, 1, 15)
    assert lots_b[0].quantity == Decimal("20")
    assert lots_b[0].cost_eur == Decimal("1000")
    assert lots_b[1].acq_date == _dt(2024, 6, 15)
    assert lots_b[1].quantity == Decimal("10")
    assert lots_b[1].cost_eur == Decimal("600")


def test_promotional_reward_zero_cost_and_fiscal_reference():
    txs = [
        LedgerTx(
            id=1, platform="cryptocom", asset_id=30, tx_type="reward",
            trade_date=_dt(2026, 5, 1), quantity=Decimal("0.00032893"),
            net_amount_eur=Decimal("0"), market_value_ref_eur=Decimal("29.40"),
        ),
    ]
    res = run_fifo_engine(txs)
    lots = res.open_lots_by_asset[30]
    assert len(lots) == 1
    assert lots[0].cost_eur == Decimal("0")
    assert lots[0].fiscal_ref_eur == Decimal("29.40")
    assert res.total_fiscal_ref_rewards_eur == Decimal("29.40")
    assert res.cashflows == []  # No out-of-pocket cashflow


def test_split_and_dividends():
    txs = [
        LedgerTx(
            id=1, platform="trade_republic", asset_id=40, tx_type="buy",
            trade_date=_dt(2025, 1, 2), quantity=Decimal("2"), net_amount_eur=Decimal("1000"),
        ),
        LedgerTx(
            id=2, platform="trade_republic", asset_id=40, tx_type="split",
            trade_date=_dt(2025, 4, 1), quantity=Decimal("0"), net_amount_eur=Decimal("0"),
            split_ratio=Decimal("10"),
        ),
        LedgerTx(
            id=3, platform="trade_republic", asset_id=40, tx_type="dividend",
            trade_date=_dt(2025, 5, 1), quantity=Decimal("0"),
            gross_amount=Decimal("100"), tax_withheld=Decimal("19"), net_amount_eur=Decimal("81"),
        ),
    ]
    res = run_fifo_engine(txs)
    lots = res.open_lots_by_asset[40]
    assert lots[0].quantity == Decimal("20")
    assert lots[0].cost_eur == Decimal("1000")
    assert res.dividends_gross_eur == Decimal("100")
    assert res.dividends_tax_eur == Decimal("19")
    assert res.dividends_net_eur == Decimal("81")
