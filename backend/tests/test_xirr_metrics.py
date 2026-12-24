from datetime import datetime, timezone
from decimal import Decimal

from app.engine.fifo import Cashflow
from app.engine.metrics import compute_xirr


def test_xirr_simple_one_year_ten_percent():
    cfs = [
        Cashflow(dt=datetime(2025, 1, 1, tzinfo=timezone.utc), amount_eur=Decimal("-1000")),
    ]
    rate = compute_xirr(
        cfs,
        terminal_value_eur=Decimal("1100"),
        as_of=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    assert rate is not None
    assert abs(rate - Decimal("10.00")) <= Decimal("0.05")


def test_xirr_returns_none_for_zero_out_of_pocket():
    rate = compute_xirr([], terminal_value_eur=Decimal("500"), as_of=datetime(2026, 1, 1, tzinfo=timezone.utc))
    assert rate is None


def test_xirr_monthly_dca_convergence():
    cfs = [
        Cashflow(dt=datetime(2025, m, 1, tzinfo=timezone.utc), amount_eur=Decimal("-500"))
        for m in range(1, 13)
    ]
    # Total invested = 6000, terminal value = 6600 after 12 months (~19-20% annualized on average 6m holding)
    rate = compute_xirr(
        cfs,
        terminal_value_eur=Decimal("6600"),
        as_of=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    assert rate is not None
    assert Decimal("15") < rate < Decimal("25")
