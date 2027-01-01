import asyncio
from datetime import date, datetime, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch

from sqlalchemy import select

from app.jobs.recurring import resolve_execution_date, run_due_recurring_templates
from app.models import Asset, PushSubscription, Template, Transaction


def _login(client):
    res = client.post("/api/auth/login", json={"username": "admin", "password": "testpassword123"})
    assert res.status_code == 200


def test_resolve_execution_date_shifts_weekends_and_holidays():
    # Jan 2, 2027 is Saturday -> shifts to Monday Jan 4, 2027
    assert resolve_execution_date(2027, 1, 2, shift_weekends=True) == date(2027, 1, 4)
    # May 1, 2026 is Friday Labour Day holiday -> shifts to Monday May 4, 2026
    assert resolve_execution_date(2026, 5, 1, shift_weekends=True) == date(2026, 5, 4)
    # Dec 2, 2026 is Wednesday -> stays Dec 2, 2026
    assert resolve_execution_date(2026, 12, 2, shift_weekends=True) == date(2026, 12, 2)
    # Without shift_weekends -> stays exact day
    assert resolve_execution_date(2027, 1, 2, shift_weekends=False) == date(2027, 1, 2)


def test_recurring_gold_auto_executes_on_business_day_and_notifies(client, db_session, test_settings):
    _login(client)

    asset = Asset(
        name="iShares Physical Gold ETC",
        isin="IE00B4ND3602",
        asset_class="etf",
        quote_provider="yahoo",
        quote_symbol="PPFB.DE",
        quote_currency="EUR",
        last_price_eur=Decimal("64.50"),
        last_price_at=datetime.now(timezone.utc),
    )
    db_session.add(asset)
    db_session.add(
        PushSubscription(
            endpoint="https://web.push.apple.com/recurring-test-1",
            p256dh="BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
            auth="tBHItJI5svbpez7KI4CCXg",
        )
    )
    db_session.commit()
    db_session.refresh(asset)

    # Create auto-executing Gold recurring plan via API
    res = client.post(
        "/api/templates",
        json={
            "name": "Plan de ahorro Oro",
            "platform": "trade_republic",
            "asset_id": asset.id,
            "tx_type": "buy",
            "default_amount_eur": "50.00",
            "default_fees_eur": "0",
            "reminder_day_of_month": 2,
            "reminder_enabled": True,
            "auto_execute": True,
            "shift_weekends": True,
        },
    )
    assert res.status_code == 201
    tpl_data = res.json()
    assert tpl_data["auto_execute"] is True
    assert tpl_data["is_due_this_month"] is False  # auto plans don't show manual banner

    with patch("app.jobs.recurring.refresh_asset_quote", new=AsyncMock(return_value=True)), patch(
        "app.notifications.push.webpush", return_value=MagicMock(status_code=201)
    ) as mock_wp:
        # Saturday Jan 2, 2027 -> not executed yet (waits for Monday Jan 4)
        s1 = asyncio.run(run_due_recurring_templates(db_session, test_settings, today=date(2027, 1, 2)))
        assert s1["executed"] == 0
        assert mock_wp.call_count == 0

        # Monday Jan 4, 2027 -> executes once, creates auto_unreviewed buy & pushes notification!
        s2 = asyncio.run(run_due_recurring_templates(db_session, test_settings, today=date(2027, 1, 4)))
        assert s2["executed"] == 1
        assert mock_wp.call_count == 1

        # Re-running same month is 100% idempotent (0 duplicates)
        s3 = asyncio.run(run_due_recurring_templates(db_session, test_settings, today=date(2027, 1, 4)))
        assert s3["executed"] == 0
        assert mock_wp.call_count == 1

    txs = db_session.scalars(select(Transaction).where(Transaction.asset_id == asset.id)).all()
    assert len(txs) == 1
    assert txs[0].review_status == "auto_unreviewed"
    assert txs[0].net_amount_eur == Decimal("50.00")
    assert txs[0].quantity == Decimal("0.775194")
    assert txs[0].trade_date.date() == date(2027, 1, 4)

    tpl = db_session.get(Template, tpl_data["id"])
    assert tpl is not None and tpl.last_auto_executed_period == "2027-01"
