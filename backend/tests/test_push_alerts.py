from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import MagicMock, patch

from app.db import SessionLocal
from app.models import Asset, PriceHistory, PushSubscription, Transaction
from app.notifications.push import evaluate_and_send_price_alerts, generate_vapid_keypair


def _login(client):
    res = client.post("/api/auth/login", json={"username": "admin", "password": "testpassword123"})
    assert res.status_code == 200


def test_vapid_keypair_generation_and_push_api_lifecycle(client):
    pub, priv = generate_vapid_keypair()
    assert len(pub) >= 80
    assert len(priv) >= 40

    _login(client)

    # 1. GET config auto-generates persistent VAPID keys
    r1 = client.get("/api/push/config")
    assert r1.status_code == 200
    data1 = r1.json()
    assert len(data1["vapid_public_key"]) >= 80
    assert data1["enabled"] is True
    assert Decimal(data1["crypto_threshold_pct"]) == Decimal("5.0")

    # 2. Second GET returns exact same persisted public key
    r2 = client.get("/api/push/config")
    assert r2.json()["vapid_public_key"] == data1["vapid_public_key"]

    # 3. Update thresholds
    u = client.put(
        "/api/push/config",
        json={"crypto_threshold_pct": "6.5", "stock_threshold_pct": "4.0", "cooldown_hours": 12},
    )
    assert u.status_code == 200
    assert Decimal(u.json()["crypto_threshold_pct"]) == Decimal("6.5")
    assert u.json()["cooldown_hours"] == 12

    # 4. Subscribe + test push + unsubscribe
    sub_payload = {
        "endpoint": "https://web.push.apple.com/mock-endpoint-12345",
        "keys": {
            "p256dh": "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
            "auth": "tBHItJI5svbpez7KI4CCXg",
        },
    }
    s = client.post("/api/push/subscribe", json=sub_payload)
    assert s.status_code == 200
    assert s.json()["extra"]["subscription_count"] == 1

    with patch("app.notifications.push.webpush", return_value=MagicMock(status_code=201)) as mock_wp:
        t = client.post("/api/push/test")
        assert t.status_code == 200
        assert t.json()["extra"]["sent"] == 1
        assert mock_wp.call_count == 1

    un = client.post("/api/push/unsubscribe", json={"endpoint": sub_payload["endpoint"]})
    assert un.status_code == 200
    assert un.json()["extra"]["subscription_count"] == 0


def test_price_alert_detection_cooldown_and_escalation(client, test_settings):
    _login(client)

    # Seed an actively held stock (NVIDIA) + previous close + push subscription
    db = SessionLocal()
    try:
        asset = Asset(
            name="NVIDIA Corp.",
            isin="US67066G1040",
            asset_class="stock",
            quote_provider="yahoo",
            quote_symbol="NVD.DE",
            quote_currency="EUR",
            last_price_eur=Decimal("104.00"),  # +4.0% vs 100.00 -> above 3% stock threshold
            last_price_at=datetime.now(timezone.utc),
        )
        db.add(asset)
        db.commit()
        db.refresh(asset)

        yesterday = date.today() - timedelta(days=1)
        db.add(PriceHistory(asset_id=asset.id, price_date=yesterday, close_eur=Decimal("100.00"), source="yahoo"))
        db.add(
            Transaction(
                platform="trade_republic",
                asset_id=asset.id,
                tx_type="buy",
                trade_date=datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc),
                quantity=Decimal("2"),
                unit_price=Decimal("100.00"),
                gross_amount=Decimal("200.00"),
                net_amount_eur=Decimal("200.00"),
            )
        )
        db.add(
            PushSubscription(
                endpoint="https://web.push.apple.com/test-sub-999",
                p256dh="BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
                auth="tBHItJI5svbpez7KI4CCXg",
            )
        )
        db.commit()

        now = datetime.now(timezone.utc)
        with patch("app.notifications.push.webpush", return_value=MagicMock(status_code=201)) as mock_wp:
            # 1st check (+4%): triggers alert
            r1 = evaluate_and_send_price_alerts(db, test_settings, now=now)
            assert r1["triggered"] == 1
            assert r1["sent"] == 1
            assert mock_wp.call_count == 1

            # 2nd check 1h later at +4.5%: suppressed by cooldown (< +2.5% escalation)
            asset.last_price_eur = Decimal("104.50")
            db.add(asset)
            db.commit()
            r2 = evaluate_and_send_price_alerts(db, test_settings, now=now + timedelta(hours=1))
            assert r2["triggered"] == 0
            assert mock_wp.call_count == 1

            # 3rd check 2h later at +7.0%: escalates (+3.0% extra move) -> triggers again!
            asset.last_price_eur = Decimal("107.00")
            db.add(asset)
            db.commit()
            r3 = evaluate_and_send_price_alerts(db, test_settings, now=now + timedelta(hours=2))
            assert r3["triggered"] == 1
            assert mock_wp.call_count == 2
    finally:
        db.close()
