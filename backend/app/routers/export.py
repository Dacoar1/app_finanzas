from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.auth.security import get_current_user
from app.db import get_db
from app.engine.fifo import LedgerTx, run_fifo_engine
from app.models import Asset, Transaction, User

router = APIRouter(prefix="/api/export", tags=["export"])


@router.get("/csv")
def export_csv(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> Response:
    txs = db.scalars(
        select(Transaction)
        .options(joinedload(Transaction.asset))
        .where(Transaction.is_deleted.is_(False))
        .order_by(Transaction.trade_date.asc(), Transaction.id.asc())
    ).all()

    buf = io.StringIO()
    # UTF-8 BOM so Spanish accents open cleanly in Excel on Windows
    buf.write("\ufeff")
    writer = csv.writer(buf, delimiter=";")
    writer.writerow([
        "ID",
        "Fecha Operación",
        "Fecha Valor",
        "Plataforma",
        "Activo",
        "ISIN",
        "Clase",
        "Tipo",
        "Cantidad",
        "Precio Unitario",
        "Importe Bruto",
        "Comisiones",
        "Retención",
        "Importe Neto EUR",
        "Divisa",
        "FX a EUR",
        "Ref. Fiscal Promoción EUR",
        "Grupo Traspaso",
        "Origen",
        "Referencia Externa",
        "Estado Revisión",
        "Notas",
    ])
    for tx in txs:
        writer.writerow([
            tx.id,
            tx.trade_date.isoformat(),
            tx.value_date.isoformat() if tx.value_date else "",
            tx.platform,
            tx.asset.name if tx.asset else "",
            tx.asset.isin if tx.asset and tx.asset.isin else "",
            tx.asset.asset_class if tx.asset else "",
            tx.tx_type,
            str(tx.quantity),
            str(tx.unit_price),
            str(tx.gross_amount),
            str(tx.fees),
            str(tx.tax_withheld),
            str(tx.net_amount_eur),
            tx.currency,
            str(tx.fx_rate_to_eur),
            str(tx.market_value_ref_eur) if tx.market_value_ref_eur is not None else "",
            tx.transfer_group_id or "",
            tx.source,
            tx.external_id or "",
            tx.review_status,
            tx.notes or "",
        ])

    filename = f"app_finanzas_ledger_{datetime.now(timezone.utc).strftime('%Y%m%d')}.csv"
    return Response(
        content=buf.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/json")
def export_json(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> Response:
    assets = db.scalars(select(Asset).order_by(Asset.id.asc())).all()
    txs = db.scalars(
        select(Transaction)
        .where(Transaction.is_deleted.is_(False))
        .order_by(Transaction.trade_date.asc(), Transaction.id.asc())
    ).all()

    ledger = [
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
        for tx in txs
    ]
    fifo = run_fifo_engine(ledger)

    payload = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "assets": [
            {
                "id": a.id,
                "name": a.name,
                "isin": a.isin,
                "asset_class": a.asset_class,
                "quote_provider": a.quote_provider,
                "quote_symbol": a.quote_symbol,
                "quote_currency": a.quote_currency,
            }
            for a in assets
        ],
        "transactions": [
            {
                "id": t.id,
                "platform": t.platform,
                "asset_id": t.asset_id,
                "tx_type": t.tx_type,
                "trade_date": t.trade_date.isoformat(),
                "value_date": t.value_date.isoformat() if t.value_date else None,
                "quantity": str(t.quantity),
                "unit_price": str(t.unit_price),
                "gross_amount": str(t.gross_amount),
                "fees": str(t.fees),
                "tax_withheld": str(t.tax_withheld),
                "net_amount_eur": str(t.net_amount_eur),
                "currency": t.currency,
                "fx_rate_to_eur": str(t.fx_rate_to_eur),
                "market_value_ref_eur": str(t.market_value_ref_eur) if t.market_value_ref_eur is not None else None,
                "transfer_group_id": t.transfer_group_id,
                "split_ratio": str(t.split_ratio) if t.split_ratio is not None else None,
                "source_metadata_json": t.source_metadata_json,
                "source": t.source,
                "external_id": t.external_id,
                "review_status": t.review_status,
                "notes": t.notes,
            }
            for t in txs
        ],
        "fifo_summary": {
            "realized_pnl_eur": str(fifo.realized_pnl_eur),
            "dividends_gross_eur": str(fifo.dividends_gross_eur),
            "dividends_tax_eur": str(fifo.dividends_tax_eur),
            "dividends_net_eur": str(fifo.dividends_net_eur),
            "total_fiscal_ref_rewards_eur": str(fifo.total_fiscal_ref_rewards_eur),
        },
    }

    filename = f"app_finanzas_export_{datetime.now(timezone.utc).strftime('%Y%m%d')}.json"
    return Response(
        content=json.dumps(payload, indent=2, ensure_ascii=False).encode("utf-8"),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
