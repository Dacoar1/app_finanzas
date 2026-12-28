from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal
import hmac
import json
import uuid

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import get_current_user
from app.config import Settings, get_settings
from app.db import get_db
from app.engine.fifo import LedgerTx, ZERO, run_fifo_engine
from app.ingestion.cryptocom import parse_cryptocom_email
from app.ingestion.myinvestor import (
    is_myinvestor_transfer_email,
    parse_myinvestor_email,
    parse_myinvestor_transfer_email,
)
from app.ingestion.utils import detect_platform, html_to_clean_text
from app.models import Asset, PendingEmail, Transaction, User
from app.quotes.providers import fetch_crypto_historical_eur_on_date
from app.schemas import (
    EmailIngestPayload,
    EmailIngestResponse,
    GenericMessage,
    PendingApproveRequest,
    PendingEmailOut,
    PendingPairTransferRequest,
    TransactionOut,
)
from app.routers.transactions import _compute_defaults_for_tx, _serialize_tx

router = APIRouter(tags=["ingestion"])


def _verify_ingest_token(
    x_ingest_token: str | None = Header(default=None, alias="X-Ingest-Token"),
    settings: Settings = Depends(get_settings),
) -> None:
    if not x_ingest_token or not hmac.compare_digest(x_ingest_token, settings.ingest_api_token):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token de ingesta inválido")


def _find_or_create_myinvestor_asset(db: Session, isin: str, name: str, currency: str) -> Asset:
    asset = db.scalar(select(Asset).where(Asset.isin == isin))
    if asset:
        return asset
    asset = Asset(
        name=name,
        isin=isin,
        asset_class="fund",
        quote_provider="ft",
        quote_symbol=isin,
        quote_currency=currency or "EUR",
    )
    db.add(asset)
    db.flush()
    return asset


def _find_or_create_crypto_asset(db: Session, symbol: str) -> Asset:
    sym = symbol.upper().strip()
    asset = db.scalar(
        select(Asset).where(Asset.asset_class == "crypto", Asset.quote_symbol == sym)
    )
    if asset:
        return asset
    names = {"BTC": "Bitcoin (BTC)", "ETH": "Ethereum (ETH)", "CRO": "Cronos (CRO)", "SOL": "Solana (SOL)"}
    asset = Asset(
        name=names.get(sym, f"{sym} (Crypto)"),
        isin=None,
        asset_class="crypto",
        quote_provider="binance",
        quote_symbol=sym,
        quote_currency="EUR",
    )
    db.add(asset)
    db.flush()
    return asset


def _store_pending(
    db: Session,
    external_id: str,
    payload: EmailIngestPayload,
    clean_text: str,
    platform: str | None,
    pending_status: str,
    error_message: str | None,
    draft: dict | None,
) -> PendingEmail:
    existing = db.scalar(select(PendingEmail).where(PendingEmail.external_id == external_id))
    if existing:
        return existing

    pending = PendingEmail(
        external_id=external_id,
        sender=payload.sender,
        subject=payload.subject,
        received_at=payload.received_at or datetime.now(timezone.utc),
        raw_body_text=clean_text,
        raw_body_html=payload.body_html or "",
        detected_platform=platform,
        status=pending_status,
        error_message=error_message,
        parsed_draft_json=json.dumps(draft, ensure_ascii=False) if draft else None,
    )
    db.add(pending)
    db.commit()
    db.refresh(pending)
    return pending


@router.post("/api/ingest/email", response_model=EmailIngestResponse)
async def ingest_email(
    payload: EmailIngestPayload,
    db: Session = Depends(get_db),
    _auth: None = Depends(_verify_ingest_token),
) -> EmailIngestResponse:
    clean_text = html_to_clean_text(payload.body_text, payload.body_html)
    platform = detect_platform(payload.sender, payload.subject, clean_text)

    if not platform:
        # Store unrecognized email in pending queue only if it wasn't already seen
        pending = _store_pending(
            db=db,
            external_id=f"msg:{payload.message_id}",
            payload=payload,
            clean_text=clean_text,
            platform=None,
            pending_status="parse_error",
            error_message="No se reconoció el formato del correo (ni MyInvestor ni Crypto.com).",
            draft=None,
        )
        return EmailIngestResponse(
            status="pending",
            pending_id=pending.id,
            external_id=pending.external_id,
            detail=pending.error_message,
        )

    if platform == "myinvestor":
        # Specialized handler for MyInvestor IIC Transfer Confirmation emails
        # ('EJECUCION DE UNA ORDEN DE TRASPASO DE IIC ...')
        if is_myinvestor_transfer_email(payload.subject, payload.body_text, payload.body_html):
            try:
                tr = parse_myinvestor_transfer_email(payload.body_text, payload.body_html)
            except Exception as exc:
                pending = _store_pending(
                    db=db,
                    external_id=f"msg:{payload.message_id}",
                    payload=payload,
                    clean_text=clean_text,
                    platform="myinvestor",
                    pending_status="parse_error",
                    error_message=str(exc),
                    draft={"platform": "myinvestor"},
                )
                return EmailIngestResponse(
                    status="pending",
                    pending_id=pending.id,
                    external_id=pending.external_id,
                    detail=str(exc),
                )

            group_id = f"myinv-tr:{tr.transfer_ref}"
            leg_ext_id = f"myinvestor:tr:{tr.transfer_ref}:{tr.leg}"
            existing_leg = db.scalar(select(Transaction).where(Transaction.external_id == leg_ext_id))
            if existing_leg:
                return EmailIngestResponse(
                    status="ignored_duplicate",
                    transaction_id=existing_leg.id,
                    external_id=leg_ext_id,
                    detail="Traspaso ya registrado (o editado/descartado manualmente)",
                )

            src_asset = _find_or_create_myinvestor_asset(db, tr.source_isin, tr.source_name, tr.currency)
            dst_asset = _find_or_create_myinvestor_asset(db, tr.dest_isin, tr.dest_name, tr.currency)

            if tr.leg == "out":
                # If an auto-generated placeholder transfer_out existed from an earlier SUSCR email, update it
                auto_out_id = f"myinvestor:tr:{tr.transfer_ref}:out-auto"
                auto_out = db.scalar(select(Transaction).where(Transaction.external_id == auto_out_id))
                if auto_out and not auto_out.is_manual_override:
                    auto_out.trade_date = tr.trade_date
                    auto_out.value_date = tr.value_date
                    auto_out.quantity = tr.quantity
                    auto_out.unit_price = tr.unit_price
                    auto_out.gross_amount = tr.gross_amount
                    auto_out.fees = tr.fees
                    auto_out.net_amount_eur = tr.net_amount_eur
                    auto_out.external_id = leg_ext_id
                    auto_out.notes = f"Reembolso por traspaso hacia {dst_asset.name}"
                    db.add(auto_out)
                    db.commit()
                    db.refresh(auto_out)
                    return EmailIngestResponse(
                        status="consolidated",
                        transaction_id=auto_out.id,
                        external_id=leg_ext_id,
                    )

                tx_out = Transaction(
                    platform="myinvestor",
                    asset_id=src_asset.id,
                    tx_type="transfer_out",
                    trade_date=tr.trade_date,
                    value_date=tr.value_date,
                    quantity=tr.quantity,
                    unit_price=tr.unit_price,
                    gross_amount=tr.gross_amount,
                    fees=tr.fees,
                    tax_withheld=Decimal("0"),
                    net_amount_eur=tr.net_amount_eur,
                    currency=tr.currency,
                    fx_rate_to_eur=Decimal("1"),
                    transfer_group_id=group_id,
                    source_metadata_json=json.dumps({"raw_operation": tr.raw_operation, "dest_isin": tr.dest_isin}, ensure_ascii=False),
                    source="email",
                    external_id=leg_ext_id,
                    review_status="auto_unreviewed",
                    is_manual_override=False,
                    is_deleted=False,
                    notes=f"Reembolso por traspaso hacia {dst_asset.name}",
                )
                db.add(tx_out)
                db.commit()
                db.refresh(tx_out)
                return EmailIngestResponse(
                    status="consolidated",
                    transaction_id=tx_out.id,
                    external_id=leg_ext_id,
                )

            # tr.leg == "in" (SUSCR.POR TRASPASO): create transfer_in on dest_asset and
            # automatically create companion transfer_out on source_asset if not already present.
            existing_out = db.scalar(
                select(Transaction).where(
                    Transaction.transfer_group_id == group_id,
                    Transaction.tx_type == "transfer_out",
                    Transaction.is_deleted.is_(False),
                )
            )
            if not existing_out:
                prior_rows = db.scalars(
                    select(Transaction)
                    .where(
                        Transaction.is_deleted.is_(False),
                        Transaction.trade_date <= tr.trade_date,
                    )
                    .order_by(Transaction.trade_date.asc(), Transaction.id.asc())
                ).all()
                fifo_prior = run_fifo_engine(
                    [
                        LedgerTx(
                            id=r.id,
                            platform=r.platform,
                            asset_id=r.asset_id,
                            tx_type=r.tx_type,
                            trade_date=r.trade_date,
                            quantity=r.quantity,
                            net_amount_eur=r.net_amount_eur,
                            gross_amount=r.gross_amount,
                            fees=r.fees,
                            tax_withheld=r.tax_withheld,
                            fx_rate_to_eur=r.fx_rate_to_eur,
                            market_value_ref_eur=r.market_value_ref_eur,
                            transfer_group_id=r.transfer_group_id,
                            split_ratio=r.split_ratio,
                        )
                        for r in prior_rows
                    ]
                )
                open_src_qty = sum(
                    (lot.quantity for lot in fifo_prior.open_lots_by_asset.get(src_asset.id, [])),
                    ZERO,
                )
                if open_src_qty > ZERO:
                    implied_unit_px = (tr.net_amount_eur / open_src_qty).quantize(Decimal("0.0001"))
                    auto_out = Transaction(
                        platform="myinvestor",
                        asset_id=src_asset.id,
                        tx_type="transfer_out",
                        trade_date=tr.trade_date - timedelta(minutes=1),
                        value_date=tr.value_date,
                        quantity=open_src_qty,
                        unit_price=implied_unit_px,
                        gross_amount=tr.gross_amount,
                        fees=Decimal("0"),
                        tax_withheld=Decimal("0"),
                        net_amount_eur=tr.net_amount_eur,
                        currency=tr.currency,
                        fx_rate_to_eur=Decimal("1"),
                        transfer_group_id=group_id,
                        source_metadata_json=json.dumps({"auto_generated_from": leg_ext_id, "dest_isin": tr.dest_isin}, ensure_ascii=False),
                        source="email",
                        external_id=f"myinvestor:tr:{tr.transfer_ref}:out-auto",
                        review_status="auto_unreviewed",
                        is_manual_override=False,
                        is_deleted=False,
                        notes=f"Traspaso total hacia {dst_asset.name} (arrastre FIFO)",
                    )
                    db.add(auto_out)

            tx_in = Transaction(
                platform="myinvestor",
                asset_id=dst_asset.id,
                tx_type="transfer_in",
                trade_date=tr.trade_date,
                value_date=tr.value_date,
                quantity=tr.quantity,
                unit_price=tr.unit_price,
                gross_amount=tr.gross_amount,
                fees=tr.fees,
                tax_withheld=Decimal("0"),
                net_amount_eur=tr.net_amount_eur,
                currency=tr.currency,
                fx_rate_to_eur=Decimal("1"),
                transfer_group_id=group_id,
                source_metadata_json=json.dumps({"raw_operation": tr.raw_operation, "source_isin": tr.source_isin}, ensure_ascii=False),
                source="email",
                external_id=leg_ext_id,
                review_status="auto_unreviewed",
                is_manual_override=False,
                is_deleted=False,
                notes=f"Suscripción por traspaso desde {src_asset.name}",
            )
            db.add(tx_in)
            db.commit()
            db.refresh(tx_in)
            return EmailIngestResponse(
                status="consolidated",
                transaction_id=tx_in.id,
                external_id=leg_ext_id,
            )

        try:
            parsed = parse_myinvestor_email(payload.body_text, payload.body_html)
        except Exception as exc:
            pending = _store_pending(
                db=db,
                external_id=f"msg:{payload.message_id}",
                payload=payload,
                clean_text=clean_text,
                platform="myinvestor",
                pending_status="parse_error",
                error_message=str(exc),
                draft={"platform": "myinvestor"},
            )
            return EmailIngestResponse(
                status="pending",
                pending_id=pending.id,
                external_id=pending.external_id,
                detail=str(exc),
            )

        # Dedup + RF-02 manual override & soft-delete tombstone protection
        existing_tx = db.scalar(select(Transaction).where(Transaction.external_id == parsed.external_id))
        if existing_tx:
            return EmailIngestResponse(
                status="ignored_duplicate",
                transaction_id=existing_tx.id,
                external_id=parsed.external_id,
                detail="Operación ya registrada (o editada/descartada manualmente)",
            )

        asset = _find_or_create_myinvestor_asset(db, parsed.isin, parsed.asset_name, parsed.currency)

        if parsed.needs_transfer_pair:
            draft = {
                "platform": "myinvestor",
                "asset_id": asset.id,
                "asset_name": asset.name,
                "isin": asset.isin,
                "tx_type": parsed.tx_type,
                "raw_operation": parsed.raw_operation,
                "trade_date": parsed.trade_date.isoformat(),
                "value_date": parsed.value_date.isoformat() if parsed.value_date else None,
                "quantity": str(parsed.quantity),
                "unit_price": str(parsed.unit_price),
                "gross_amount": str(parsed.gross_amount),
                "fees": str(parsed.fees),
                "tax_withheld": str(parsed.tax_withheld),
                "net_amount_eur": str(parsed.net_amount_eur),
                "currency": parsed.currency,
                "fx_rate_to_eur": str(parsed.fx_rate_to_eur),
            }
            pending = _store_pending(
                db=db,
                external_id=parsed.external_id,
                payload=payload,
                clean_text=clean_text,
                platform="myinvestor",
                pending_status="needs_transfer_pair",
                error_message="Traspaso detectado: empareja con su pata correspondiente para conservar lotes FIFO.",
                draft=draft,
            )
            return EmailIngestResponse(
                status="pending",
                pending_id=pending.id,
                external_id=parsed.external_id,
                detail=pending.error_message,
            )

        tx = Transaction(
            platform="myinvestor",
            asset_id=asset.id,
            tx_type=parsed.tx_type,
            trade_date=parsed.trade_date,
            value_date=parsed.value_date,
            quantity=parsed.quantity,
            unit_price=parsed.unit_price,
            gross_amount=parsed.gross_amount,
            fees=parsed.fees,
            tax_withheld=parsed.tax_withheld,
            net_amount_eur=parsed.net_amount_eur,
            currency=parsed.currency,
            fx_rate_to_eur=parsed.fx_rate_to_eur,
            source_metadata_json=json.dumps({"raw_operation": parsed.raw_operation}, ensure_ascii=False),
            source="email",
            external_id=parsed.external_id,
            review_status="auto_unreviewed",
            is_manual_override=False,
            is_deleted=False,
        )
        db.add(tx)
        db.commit()
        db.refresh(tx)
        return EmailIngestResponse(
            status="consolidated",
            transaction_id=tx.id,
            external_id=parsed.external_id,
        )

    # platform == "cryptocom"
    try:
        parsed_c = parse_cryptocom_email(
            payload.body_text,
            payload.body_html,
            payload.received_at,
            payload.message_id,
        )
    except Exception as exc:
        pending = _store_pending(
            db=db,
            external_id=f"msg:{payload.message_id}",
            payload=payload,
            clean_text=clean_text,
            platform="cryptocom",
            pending_status="parse_error",
            error_message=str(exc),
            draft={"platform": "cryptocom"},
        )
        return EmailIngestResponse(
            status="pending",
            pending_id=pending.id,
            external_id=pending.external_id,
            detail=str(exc),
        )

    existing_tx = db.scalar(select(Transaction).where(Transaction.external_id == parsed_c.external_id))
    if existing_tx:
        return EmailIngestResponse(
            status="ignored_duplicate",
            transaction_id=existing_tx.id,
            external_id=parsed_c.external_id,
            detail="Conversión ya registrada (o editada/descartada manualmente)",
        )

    asset = _find_or_create_crypto_asset(db, parsed_c.received_asset)

    # Look up historical EUR price on conversion date for fiscal reference (non-blocking if offline)
    market_ref_eur: Decimal | None = None
    unit_ref_eur = Decimal("0")
    try:
        async with httpx.AsyncClient() as client:
            hist_px = await fetch_crypto_historical_eur_on_date(
                parsed_c.received_asset,
                parsed_c.trade_date.date(),
                client,
            )
            if hist_px is not None:
                unit_ref_eur = hist_px
                market_ref_eur = (parsed_c.received_quantity * hist_px).quantize(Decimal("0.01"))
    except Exception:
        pass

    meta = {
        "sold_asset": parsed_c.sold_asset,
        "sold_quantity": str(parsed_c.sold_quantity),
        "received_asset": parsed_c.received_asset,
        "received_quantity": str(parsed_c.received_quantity),
        "unit_market_ref_eur": str(unit_ref_eur) if unit_ref_eur > 0 else None,
    }
    tx = Transaction(
        platform="cryptocom",
        asset_id=asset.id,
        tx_type="reward",
        trade_date=parsed_c.trade_date,
        quantity=parsed_c.received_quantity,
        unit_price=Decimal("0"),
        gross_amount=Decimal("0"),
        fees=Decimal("0"),
        tax_withheld=Decimal("0"),
        net_amount_eur=Decimal("0"),  # Out-of-pocket cost = 0 EUR
        currency="EUR",
        fx_rate_to_eur=Decimal("1"),
        market_value_ref_eur=market_ref_eur,
        source_metadata_json=json.dumps(meta, ensure_ascii=False),
        source="email",
        external_id=parsed_c.external_id,
        review_status="auto_unreviewed",
        is_manual_override=False,
        is_deleted=False,
        notes=f"Traspaso promocional {parsed_c.sold_quantity} {parsed_c.sold_asset} → {parsed_c.received_quantity} {parsed_c.received_asset}",
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)
    return EmailIngestResponse(
        status="consolidated",
        transaction_id=tx.id,
        external_id=parsed_c.external_id,
    )


@router.get("/api/pending", response_model=list[PendingEmailOut])
def list_pending(
    include_resolved: bool = Query(default=False),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[PendingEmailOut]:
    stmt = select(PendingEmail).order_by(PendingEmail.received_at.desc(), PendingEmail.id.desc())
    if not include_resolved:
        stmt = stmt.where(PendingEmail.status.in_(["parse_error", "needs_review", "needs_transfer_pair"]))
    rows = db.scalars(stmt).all()
    return [PendingEmailOut.model_validate(r) for r in rows]


@router.post("/api/pending/{pending_id}/approve", response_model=TransactionOut)
def approve_pending(
    pending_id: int,
    payload: PendingApproveRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> TransactionOut:
    pending = db.get(PendingEmail, pending_id)
    if not pending:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Correo pendiente no encontrado")

    tx_in = payload.transaction
    asset = db.get(Asset, tx_in.asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")

    gross, net_eur = _compute_defaults_for_tx(
        tx_type=tx_in.tx_type,
        quantity=tx_in.quantity,
        unit_price=tx_in.unit_price,
        gross_amount=tx_in.gross_amount,
        fees=tx_in.fees,
        tax_withheld=tx_in.tax_withheld,
        net_amount_eur=tx_in.net_amount_eur,
        fx_rate_to_eur=tx_in.fx_rate_to_eur,
    )

    ext_id = pending.external_id
    dup = db.scalar(select(Transaction).where(Transaction.external_id == ext_id))
    if dup:
        ext_id = f"{ext_id}:manual-{uuid.uuid4().hex[:6]}"

    tx = Transaction(
        platform=tx_in.platform,
        asset_id=tx_in.asset_id,
        tx_type=tx_in.tx_type,
        trade_date=tx_in.trade_date,
        value_date=tx_in.value_date,
        quantity=tx_in.quantity,
        unit_price=tx_in.unit_price,
        gross_amount=gross,
        fees=tx_in.fees,
        tax_withheld=tx_in.tax_withheld,
        net_amount_eur=net_eur,
        currency=tx_in.currency.upper().strip(),
        fx_rate_to_eur=tx_in.fx_rate_to_eur,
        market_value_ref_eur=tx_in.market_value_ref_eur,
        transfer_group_id=tx_in.transfer_group_id,
        split_ratio=tx_in.split_ratio,
        source_metadata_json=tx_in.source_metadata_json,
        source="email",
        external_id=ext_id,
        review_status="reviewed",
        is_manual_override=True,
        is_deleted=False,
        notes=tx_in.notes,
    )
    db.add(tx)
    db.flush()

    pending.status = "resolved"
    pending.resolved_tx_id = tx.id
    db.add(pending)
    db.commit()
    db.refresh(tx)
    tx.asset = asset
    return _serialize_tx(tx)


@router.post("/api/pending/pair-transfer", response_model=list[TransactionOut])
def pair_pending_transfer(
    payload: PendingPairTransferRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[TransactionOut]:
    p_out = db.get(PendingEmail, payload.out_pending_id)
    p_in = db.get(PendingEmail, payload.in_pending_id)
    if not p_out or not p_in:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Correos pendientes no encontrados")

    tr = payload.transfer
    src = db.get(Asset, tr.source_asset_id)
    dst = db.get(Asset, tr.dest_asset_id)
    if not src or not dst:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo de origen o destino no encontrado")

    group_id = f"tr-{uuid.uuid4().hex[:12]}"
    tx_out = Transaction(
        platform=tr.platform,
        asset_id=src.id,
        tx_type="transfer_out",
        trade_date=tr.out_date,
        quantity=tr.out_quantity,
        unit_price=tr.out_unit_price,
        gross_amount=tr.out_quantity * tr.out_unit_price,
        fees=tr.fees_eur,
        net_amount_eur=tr.out_quantity * tr.out_unit_price,
        currency="EUR",
        fx_rate_to_eur=Decimal("1"),
        transfer_group_id=group_id,
        source="email",
        external_id=p_out.external_id,
        review_status="reviewed",
        is_manual_override=True,
        notes=tr.notes,
    )
    tx_in = Transaction(
        platform=tr.platform,
        asset_id=dst.id,
        tx_type="transfer_in",
        trade_date=tr.in_date,
        quantity=tr.in_quantity,
        unit_price=tr.in_unit_price,
        gross_amount=tr.in_quantity * tr.in_unit_price,
        fees=Decimal("0"),
        net_amount_eur=tr.in_quantity * tr.in_unit_price,
        currency="EUR",
        fx_rate_to_eur=Decimal("1"),
        transfer_group_id=group_id,
        source="email",
        external_id=p_in.external_id,
        review_status="reviewed",
        is_manual_override=True,
        notes=tr.notes,
    )
    db.add_all([tx_out, tx_in])
    db.flush()

    p_out.status = "resolved"
    p_out.resolved_tx_id = tx_out.id
    p_in.status = "resolved"
    p_in.resolved_tx_id = tx_in.id
    db.add_all([p_out, p_in])
    db.commit()
    db.refresh(tx_out)
    db.refresh(tx_in)
    tx_out.asset = src
    tx_in.asset = dst
    return [_serialize_tx(tx_out), _serialize_tx(tx_in)]


@router.post("/api/pending/{pending_id}/dismiss", response_model=GenericMessage)
def dismiss_pending(
    pending_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> GenericMessage:
    pending = db.get(PendingEmail, pending_id)
    if not pending:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Correo pendiente no encontrado")
    pending.status = "dismissed"
    db.add(pending)
    db.commit()
    return GenericMessage(message="Correo descartado de la bandeja")
