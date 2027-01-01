from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
import math

from app.engine.fifo import Cashflow, FifoResult, ZERO


def compute_xirr(cashflows: list[Cashflow], terminal_value_eur: Decimal, as_of: datetime | None = None) -> Decimal | None:
    """Computes annualized money-weighted return (XIRR / TIR) as a percentage (e.g. 12.50 = 12.50%).

    Returns None when there are no outflows (e.g. 100% promotional 0-cost portfolio) or insufficient span.
    """
    now = as_of or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    flows: list[tuple[datetime, float]] = [(cf.dt, float(cf.amount_eur)) for cf in cashflows if abs(cf.amount_eur) > 0]
    if terminal_value_eur > ZERO:
        flows.append((now, float(terminal_value_eur)))

    if len(flows) < 2:
        return None

    has_neg = any(amt < 0 for _, amt in flows)
    has_pos = any(amt > 0 for _, amt in flows)
    if not (has_neg and has_pos):
        return None

    t0 = min(dt for dt, _ in flows)
    t_max = max(dt for dt, _ in flows)
    if (t_max - t0).total_seconds() < 86400:
        # Less than 1 full day of investment: annualized rate would explode artificially
        return None

    years = [(dt - t0).total_seconds() / (365.0 * 86400.0) for dt, _ in flows]
    amounts = [amt for _, amt in flows]

    def npv(rate: float) -> float:
        base = 1.0 + rate
        if base <= 0:
            return float("inf")
        total = 0.0
        for amt, yr in zip(amounts, years):
            total += amt / (base ** yr)
        return total

    def d_npv(rate: float) -> float:
        base = 1.0 + rate
        if base <= 0:
            return float("inf")
        total = 0.0
        for amt, yr in zip(amounts, years):
            if yr != 0.0:
                total -= yr * amt / (base ** (yr + 1.0))
        return total

    # 1. Newton-Raphson from several sensible initial guesses
    for guess in (0.1, 0.0, 0.5, -0.3):
        r = guess
        for _ in range(80):
            if r <= -0.9999 or r > 1000.0:
                break
            val = npv(r)
            if abs(val) < 1e-7:
                return Decimal(str(round(r * 100.0, 2)))
            deriv = d_npv(r)
            if not math.isfinite(deriv) or abs(deriv) < 1e-12:
                break
            next_r = r - val / deriv
            if not math.isfinite(next_r):
                break
            if abs(next_r - r) < 1e-9:
                if abs(npv(next_r)) < 1e-4:
                    return Decimal(str(round(next_r * 100.0, 2)))
                break
            r = next_r

    # 2. Bisection fallback over [-0.999, 50.0]
    brackets = [(-0.999, 0.0), (0.0, 1.0), (1.0, 10.0), (10.0, 50.0), (-0.999, 50.0)]
    for low, high in brackets:
        f_low = npv(low)
        f_high = npv(high)
        if not (math.isfinite(f_low) and math.isfinite(f_high)):
            continue
        if f_low * f_high <= 0:
            for _ in range(120):
                mid = (low + high) / 2.0
                f_mid = npv(mid)
                if abs(f_mid) < 1e-7 or (high - low) < 1e-9:
                    return Decimal(str(round(mid * 100.0, 2)))
                if f_low * f_mid <= 0:
                    high = mid
                    f_high = f_mid
                else:
                    low = mid
                    f_low = f_mid

    return None


PLATFORM_LABELS = {
    "myinvestor": "MyInvestor",
    "trade_republic": "Trade Republic",
    "cryptocom": "Crypto.com",
    "other": "Otras",
}

ASSET_CLASS_LABELS = {
    "fund": "Fondos de inversión",
    "etf": "ETFs / ETCs",
    "stock": "Acciones",
    "crypto": "Criptomonedas",
}


def compute_portfolio_breakdown(
    fifo: FifoResult,
    asset_info: dict[int, dict],
) -> dict:
    """Builds global KPIs, platform breakdown, asset-class breakdown, and per-asset holdings."""
    total_value = ZERO
    total_invested = ZERO

    platform_agg: dict[str, dict[str, Decimal]] = defaultdict(lambda: {"value": ZERO, "invested": ZERO})
    class_agg: dict[str, dict[str, Decimal]] = defaultdict(lambda: {"value": ZERO, "invested": ZERO})
    holdings_raw: list[dict] = []

    for asset_id, lots in fifo.open_lots_by_asset.items():
        info = asset_info.get(asset_id)
        if not info:
            continue
        qty = sum((lot.quantity for lot in lots), ZERO)
        if qty <= Decimal("0.00000001"):
            continue

        cost_basis = sum((lot.cost_eur for lot in lots), ZERO)
        fiscal_ref = sum(((lot.fiscal_ref_eur or ZERO) for lot in lots), ZERO)
        price_eur: Decimal | None = info.get("effective_price_eur")
        if price_eur is None:
            # Fallback to average unit cost if no quote has ever been fetched
            current_value = cost_basis
        else:
            current_value = qty * price_eur

        unrealized = current_value - cost_basis
        unrealized_pct = (unrealized / cost_basis * Decimal("100")) if cost_basis > ZERO else None
        avg_cost = (cost_basis / qty) if qty > ZERO else ZERO

        total_value += current_value
        total_invested += cost_basis

        # Aggregate by platform using lot-level attribution
        platforms_set: set[str] = set()
        for lot in lots:
            platforms_set.add(lot.platform)
            lot_val = (lot.quantity * price_eur) if price_eur is not None else lot.cost_eur
            platform_agg[lot.platform]["value"] += lot_val
            platform_agg[lot.platform]["invested"] += lot.cost_eur

        aclass = info["asset_class"]
        class_agg[aclass]["value"] += current_value
        class_agg[aclass]["invested"] += cost_basis

        holdings_raw.append(
            {
                "asset_id": asset_id,
                "asset_name": info["name"],
                "isin": info.get("isin"),
                "asset_class": aclass,
                "quote_symbol": info.get("quote_symbol"),
                "icon_url": info.get("icon_url"),
                "platforms": sorted(platforms_set),
                "quantity": qty,
                "cost_basis_eur": cost_basis,
                "avg_cost_eur": avg_cost,
                "fiscal_ref_eur": fiscal_ref,
                "current_price_eur": price_eur,
                "price_source": info.get("price_source", "none"),
                "is_stale": info.get("is_stale", False),
                "price_age_hours": info.get("price_age_hours"),
                "current_value_eur": current_value,
                "unrealized_pnl_eur": unrealized,
                "unrealized_pnl_pct": unrealized_pct,
                "weight_pct": ZERO,
            }
        )

    for h in holdings_raw:
        h["weight_pct"] = (h["current_value_eur"] / total_value * Decimal("100")) if total_value > ZERO else ZERO
    holdings_raw.sort(key=lambda x: x["current_value_eur"], reverse=True)

    def _format_agg(agg: dict[str, dict[str, Decimal]], labels: dict[str, str]) -> list[dict]:
        items = []
        for key, vals in agg.items():
            val = vals["value"]
            inv = vals["invested"]
            pnl = val - inv
            pnl_pct = (pnl / inv * Decimal("100")) if inv > ZERO else None
            weight = (val / total_value * Decimal("100")) if total_value > ZERO else ZERO
            items.append(
                {
                    "key": key,
                    "label": labels.get(key, key),
                    "value_eur": val,
                    "invested_eur": inv,
                    "unrealized_pnl_eur": pnl,
                    "unrealized_pnl_pct": pnl_pct,
                    "weight_pct": weight,
                }
            )
        items.sort(key=lambda x: x["value_eur"], reverse=True)
        return items

    unrealized_total = total_value - total_invested
    unrealized_total_pct = (unrealized_total / total_invested * Decimal("100")) if total_invested > ZERO else None
    xirr_pct = compute_xirr(fifo.cashflows, total_value)

    return {
        "total_value_eur": total_value,
        "total_invested_eur": total_invested,
        "unrealized_pnl_eur": unrealized_total,
        "unrealized_pnl_pct": unrealized_total_pct,
        "realized_pnl_eur": fifo.realized_pnl_eur,
        "dividends_gross_eur": fifo.dividends_gross_eur,
        "dividends_tax_eur": fifo.dividends_tax_eur,
        "dividends_net_eur": fifo.dividends_net_eur,
        "total_fiscal_ref_rewards_eur": fifo.total_fiscal_ref_rewards_eur,
        "xirr_pct": xirr_pct,
        "by_platform": _format_agg(platform_agg, PLATFORM_LABELS),
        "by_asset_class": _format_agg(class_agg, ASSET_CLASS_LABELS),
        "holdings": holdings_raw,
    }
