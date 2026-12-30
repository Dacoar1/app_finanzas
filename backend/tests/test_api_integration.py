from datetime import datetime, timezone
from decimal import Decimal
import gzip
from pathlib import Path
from unittest.mock import AsyncMock, patch

from app.jobs.backup import create_sqlite_gzip_backup
from tests.test_parsers import (
    ANONYMIZED_CRYPTOCOM_SAMPLE,
    ANONYMIZED_MYINVESTOR_IIC_TRANSFER,
    ANONYMIZED_MYINVESTOR_SAMPLE,
    ANONYMIZED_MYINVESTOR_TRANSFER,
)


def _login(client):
    res = client.post("/api/auth/login", json={"username": "admin", "password": "testpassword123"})
    assert res.status_code == 200
    assert "finanzas_session" in res.cookies


def test_auth_cookie_and_brute_force_lockout(client):
    # Unauthenticated request blocked
    assert client.get("/api/dashboard/summary").status_code == 401

    # 3 wrong passwords -> 4th attempt returns 429 Too Many Requests
    for _ in range(3):
        r = client.post("/api/auth/login", json={"username": "admin", "password": "wrong"})
        assert r.status_code == 401

    locked = client.post("/api/auth/login", json={"username": "admin", "password": "testpassword123"})
    assert locked.status_code == 429


def test_full_end_to_end_ledger_ingest_override_tombstone_and_export(client, test_settings, tmp_path: Path):
    _login(client)

    # 1. Ingest MyInvestor email (forwarded from personal account)
    r1 = client.post(
        "/api/ingest/email",
        headers={"X-Ingest-Token": test_settings.ingest_api_token},
        json={
            "message_id": "msg-myinv-1",
            "sender": "personal@gmail.com",
            "subject": "Fwd: CONFIRMACIÓN DE OPERACIÓN DE VALORES",
            "body_text": ANONYMIZED_MYINVESTOR_SAMPLE,
            "body_html": "",
        },
    )
    assert r1.status_code == 200
    assert r1.json()["status"] == "consolidated"
    tx_id = r1.json()["transaction_id"]

    # 2. Duplicate re-send is ignored
    r_dup = client.post(
        "/api/ingest/email",
        headers={"X-Ingest-Token": test_settings.ingest_api_token},
        json={
            "message_id": "msg-myinv-2-different-id",
            "sender": "personal@gmail.com",
            "subject": "Fwd: CONFIRMACIÓN DE OPERACIÓN DE VALORES",
            "body_text": ANONYMIZED_MYINVESTOR_SAMPLE,
            "body_html": "",
        },
    )
    assert r_dup.status_code == 200
    assert r_dup.json()["status"] == "ignored_duplicate"

    # 3. Manual edit marks is_manual_override = True and protects against overwrite
    upd = client.put(f"/api/transactions/{tx_id}", json={"notes": "Ajustado manualmente"})
    assert upd.status_code == 200
    assert upd.json()["is_manual_override"] is True
    assert upd.json()["review_status"] == "reviewed"

    # 4. Ingest Crypto.com email (mock historical BTC price = 90,000 EUR)
    with patch(
        "app.ingestion.router.fetch_crypto_historical_eur_on_date",
        new=AsyncMock(return_value=Decimal("90000")),
    ):
        rc = client.post(
            "/api/ingest/email",
            headers={"X-Ingest-Token": test_settings.ingest_api_token},
            json={
                "message_id": "msg-crypto-1",
                "sender": "otra@gmail.com",
                "subject": "Fwd: CRO sell request confirmed",
                "received_at": datetime(2026, 12, 3, 10, 0, tzinfo=timezone.utc).isoformat(),
                "body_text": ANONYMIZED_CRYPTOCOM_SAMPLE,
                "body_html": "",
            },
        )
    assert rc.status_code == 200
    assert rc.json()["status"] == "consolidated"
    crypto_tx_id = rc.json()["transaction_id"]

    # 5. Soft-delete crypto email tx -> tombstone prevents re-import on backfill!
    del_res = client.delete(f"/api/transactions/{crypto_tx_id}")
    assert del_res.status_code == 200

    # only_deleted=true returns strictly deleted transactions
    only_del_res = client.get("/api/transactions?only_deleted=true")
    assert only_del_res.status_code == 200
    assert [t["id"] for t in only_del_res.json()] == [crypto_tx_id]

    with patch(
        "app.ingestion.router.fetch_crypto_historical_eur_on_date",
        new=AsyncMock(return_value=Decimal("90000")),
    ):
        rc_again = client.post(
            "/api/ingest/email",
            headers={"X-Ingest-Token": test_settings.ingest_api_token},
            json={
                "message_id": "msg-crypto-2",
                "sender": "otra@gmail.com",
                "subject": "Fwd: CRO sell request confirmed",
                "body_text": ANONYMIZED_CRYPTOCOM_SAMPLE,
                "body_html": "",
            },
        )
    assert rc_again.json()["status"] == "ignored_duplicate"

    # Restore deleted tx so it shows up in dashboard
    restored = client.post(f"/api/transactions/{crypto_tx_id}/restore")
    assert restored.status_code == 200
    assert restored.json()["is_deleted"] is False

    # 6. MyInvestor transfer email lands in pending queue
    r_tr = client.post(
        "/api/ingest/email",
        headers={"X-Ingest-Token": test_settings.ingest_api_token},
        json={
            "message_id": "msg-tr-1",
            "sender": "personal@gmail.com",
            "subject": "Fwd: CONFIRMACIÓN DE OPERACIÓN DE VALORES",
            "body_text": ANONYMIZED_MYINVESTOR_TRANSFER,
            "body_html": "",
        },
    )
    assert r_tr.status_code == 200
    assert r_tr.json()["status"] == "pending"

    # 7. Create Trade Republic Gold ETC asset + manual price + recurring template
    gold = client.post(
        "/api/assets",
        json={
            "name": "Xetra-Gold ETC",
            "isin": "DE000A0S9GB0",
            "asset_class": "etf",
            "quote_provider": "yahoo",
            "quote_symbol": "4GLD.DE",
            "quote_currency": "EUR",
        },
    )
    assert gold.status_code == 201
    gold_id = gold.json()["id"]

    mp = client.put(f"/api/assets/{gold_id}/manual-price", json={"manual_price_eur": "85.50"})
    assert mp.status_code == 200
    assert mp.json()["price_source"] == "manual"

    tpl = client.post(
        "/api/templates",
        json={
            "name": "Aportación Oro TR",
            "platform": "trade_republic",
            "asset_id": gold_id,
            "tx_type": "buy",
            "default_amount_eur": "150",
            "default_fees_eur": "0",
            "reminder_enabled": True,
            "reminder_day_of_month": 1,
        },
    )
    assert tpl.status_code == 201
    assert tpl.json()["is_due_this_month"] is True

    # 8. Dashboard summary & exports
    summary = client.get("/api/dashboard/summary")
    assert summary.status_code == 200
    sdata = summary.json()
    assert sdata["pending_count"] == 1
    assert Decimal(sdata["total_invested_eur"]) == Decimal("600.15")
    assert Decimal(sdata["total_fiscal_ref_rewards_eur"]) == Decimal("29.60")

    # Multi-asset chart history filter
    hist_all = client.get("/api/dashboard/history?range=ALL")
    assert hist_all.status_code == 200
    assert len(hist_all.json()) >= 1
    assert sum(p["buy_count"] for p in hist_all.json()) >= 2
    first_asset_id = sdata["holdings"][0]["asset_id"]
    hist_one = client.get(f"/api/dashboard/history?range=ALL&asset_ids={first_asset_id}")
    assert hist_one.status_code == 200
    assert len(hist_one.json()) >= 1

    # Asset standalone price history endpoint (mock external sync offline, test MAX & trade markers)
    with patch("app.routers.assets.fetch_ohlc_history_eur", new=AsyncMock(return_value=[])), patch(
        "app.routers.assets.sync_asset_history", new=AsyncMock(return_value=0)
    ):
        ph_res = client.get(f"/api/assets/{gold_id}/price-history?range=MAX")
        ph_first = client.get(f"/api/assets/{first_asset_id}/price-history?range=MAX")
    assert ph_res.status_code == 200
    assert Decimal(ph_res.json()["current_price_eur"]) == Decimal("85.50")
    assert ph_first.status_code == 200
    assert sum(p["buy_count"] for p in ph_first.json()["points"]) >= 1

    csv_res = client.get("/api/export/csv")
    assert csv_res.status_code == 200
    assert "IE000ZYRH0Q7" in csv_res.text

    json_res = client.get("/api/export/json")
    assert json_res.status_code == 200
    assert len(json_res.json()["transactions"]) == 2

    # 9. Consistent SQLite gzip backup works cleanly on WAL db
    sqlite_path = test_settings.sqlite_file_path
    assert sqlite_path is not None and sqlite_path.exists()
    gz_backup = create_sqlite_gzip_backup(sqlite_path, tmp_path / "backups")
    assert gz_backup.exists()
    with gzip.open(gz_backup, "rb") as f:
        header = f.read(16)
    assert header.startswith(b"SQLite format 3")


def test_myinvestor_iic_transfer_zeros_source_and_carries_fifo_cost(client, test_settings):
    _login(client)

    # 1. Original purchase of Fidelity MSCI World (IE00BYX5NX33) in 2024 for 700 EUR
    src_asset = client.post(
        "/api/assets",
        json={
            "name": "MSCI WORLD INDEX P ACC EUR",
            "isin": "IE00BYX5NX33",
            "asset_class": "fund",
            "quote_provider": "ft",
            "quote_symbol": "IE00BYX5NX33",
            "quote_currency": "EUR",
        },
    ).json()

    buy = client.post(
        "/api/transactions",
        json={
            "platform": "myinvestor",
            "asset_id": src_asset["id"],
            "tx_type": "buy",
            "trade_date": "2024-05-10T12:00:00Z",
            "quantity": "50",
            "unit_price": "14.00",
            "gross_amount": "700.00",
            "fees": "0",
            "net_amount_eur": "700.00",
        },
    )
    assert buy.status_code == 201

    # 2. Ingest MyInvestor IIC Transfer email Fidelity -> iShares (2025-10-03)
    res = client.post(
        "/api/ingest/email",
        headers={"X-Ingest-Token": test_settings.ingest_api_token},
        json={
            "message_id": "msg-iic-transfer-1",
            "sender": "personal@gmail.com",
            "subject": "Fwd: EJECUCION DE UNA ORDEN DE TRASPASO DE IIC ISHARES DEVELOPED WRD IN S EUR",
            "body_text": ANONYMIZED_MYINVESTOR_IIC_TRANSFER,
            "body_html": "",
        },
    )
    assert res.status_code == 200
    assert res.json()["status"] == "consolidated"

    # 3. Verify Fidelity is gone from active holdings, iShares holds 77.92 shares with 700 EUR FIFO cost & 0 realized PnL
    summary = client.get("/api/dashboard/summary").json()
    assert Decimal(summary["realized_pnl_eur"]) == Decimal("0")
    assert len(summary["holdings"]) == 1
    holding = summary["holdings"][0]
    assert holding["isin"] == "IE000ZYRH0Q7"
    assert Decimal(holding["quantity"]) == Decimal("77.92")
    assert Decimal(holding["cost_basis_eur"]) == Decimal("700.00")

    # 4. Verify FIFO lot preserves original 2024-05-10 acquisition date
    lots = client.get(f"/api/dashboard/lots/{holding['asset_id']}").json()
    assert len(lots["open_lots"]) == 1
    assert lots["open_lots"][0]["acq_date"].startswith("2024-05-10")
