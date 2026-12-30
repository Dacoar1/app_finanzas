from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.auth.security import get_current_user
from app.db import get_db
from app.models import Asset, Template, Transaction, User
from app.schemas import GenericMessage, TransactionCreate, TransactionOut, TransactionUpdate, TransferCreate

router = APIRouter(prefix="/api/transactions", tags=["transactions"])


def _serialize_tx(tx: Transaction) -> TransactionOut:
    return TransactionOut(
        id=tx.id,
        platform=tx.platform,
        asset_id=tx.asset_id,
        asset_name=tx.asset.name if tx.asset else None,
        asset_isin=tx.asset.isin if tx.asset else None,
        asset_class=tx.asset.asset_class if tx.asset else None,
        tx_type=tx.tx_type,
        trade_date=tx.trade_date,
        value_date=tx.value_date,
        quantity=tx.quantity,
        unit_price=tx.unit_price,
        gross_amount=tx.gross_amount,
        fees=tx.fees,
        tax_withheld=tx.tax_withheld,
        net_amount_eur=tx.net_amount_eur,
        currency=tx.currency,
        fx_rate_to_eur=tx.fx_rate_to_eur,
        market_value_ref_eur=tx.market_value_ref_eur,
        transfer_group_id=tx.transfer_group_id,
        split_ratio=tx.split_ratio,
        source_metadata_json=tx.source_metadata_json,
        source=tx.source,
        external_id=tx.external_id,
        review_status=tx.review_status,
        is_manual_override=tx.is_manual_override,
        is_deleted=tx.is_deleted,
        notes=tx.notes,
        created_at=tx.created_at,
        updated_at=tx.updated_at,
    )


def _compute_defaults_for_tx(
    tx_type: str,
    quantity: Decimal,
    unit_price: Decimal,
    gross_amount: Decimal,
    fees: Decimal,
    tax_withheld: Decimal,
    net_amount_eur: Decimal,
    fx_rate_to_eur: Decimal,
) -> tuple[Decimal, Decimal]:
    zero = Decimal("0")
    gross = gross_amount if gross_amount > zero else (quantity * unit_price)
    if tx_type == "reward":
        return gross, zero
    if net_amount_eur > zero:
        return gross, net_amount_eur
    if tx_type in ("buy", "initial_position", "transfer_in"):
        return gross, (gross + fees) * fx_rate_to_eur
    if tx_type in ("sell", "transfer_out"):
        return gross, max(zero, (gross - fees) * fx_rate_to_eur)
    if tx_type == "dividend":
        return gross, max(zero, (gross - tax_withheld - fees) * fx_rate_to_eur)
    return gross, net_amount_eur


@router.get("", response_model=list[TransactionOut])
def list_transactions(
    platform: str | None = Query(default=None),
    asset_id: int | None = Query(default=None),
    tx_type: str | None = Query(default=None),
    review_status: str | None = Query(default=None),
    include_deleted: bool = Query(default=False),
    only_deleted: bool = Query(default=False),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[TransactionOut]:
    stmt = (
        select(Transaction)
        .options(joinedload(Transaction.asset))
        .order_by(Transaction.trade_date.desc(), Transaction.id.desc())
    )
    if only_deleted:
        stmt = stmt.where(Transaction.is_deleted.is_(True))
    elif not include_deleted:
        stmt = stmt.where(Transaction.is_deleted.is_(False))
    if platform:
        stmt = stmt.where(Transaction.platform == platform)
    if asset_id:
        stmt = stmt.where(Transaction.asset_id == asset_id)
    if tx_type:
        stmt = stmt.where(Transaction.tx_type == tx_type)
    if review_status:
        stmt = stmt.where(Transaction.review_status == review_status)

    rows = db.scalars(stmt).all()
    return [_serialize_tx(t) for t in rows]


@router.post("", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
def create_transaction(
    payload: TransactionCreate,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> TransactionOut:
    asset = db.get(Asset, payload.asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")

    gross, net_eur = _compute_defaults_for_tx(
        tx_type=payload.tx_type,
        quantity=payload.quantity,
        unit_price=payload.unit_price,
        gross_amount=payload.gross_amount,
        fees=payload.fees,
        tax_withheld=payload.tax_withheld,
        net_amount_eur=payload.net_amount_eur,
        fx_rate_to_eur=payload.fx_rate_to_eur,
    )

    tx = Transaction(
        platform=payload.platform,
        asset_id=payload.asset_id,
        tx_type=payload.tx_type,
        trade_date=payload.trade_date,
        value_date=payload.value_date,
        quantity=payload.quantity,
        unit_price=payload.unit_price,
        gross_amount=gross,
        fees=payload.fees,
        tax_withheld=payload.tax_withheld,
        net_amount_eur=net_eur,
        currency=payload.currency.upper().strip(),
        fx_rate_to_eur=payload.fx_rate_to_eur,
        market_value_ref_eur=payload.market_value_ref_eur,
        transfer_group_id=payload.transfer_group_id,
        split_ratio=payload.split_ratio,
        source_metadata_json=payload.source_metadata_json,
        source="manual",
        review_status="reviewed",
        is_manual_override=False,
        is_deleted=False,
        notes=payload.notes,
    )
    db.add(tx)

    if payload.template_id:
        tpl = db.get(Template, payload.template_id)
        if tpl:
            tpl.last_used_at = datetime.now(timezone.utc)
            db.add(tpl)

    db.commit()
    db.refresh(tx)
    tx.asset = asset
    return _serialize_tx(tx)


@router.post("/transfer", response_model=list[TransactionOut], status_code=status.HTTP_201_CREATED)
def create_fund_transfer(
    payload: TransferCreate,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[TransactionOut]:
    src = db.get(Asset, payload.source_asset_id)
    dst = db.get(Asset, payload.dest_asset_id)
    if not src or not dst:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo de origen o destino no encontrado")
    if src.id == dst.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El activo de origen y destino deben ser distintos")

    group_id = f"tr-{uuid.uuid4().hex[:12]}"
    out_gross = payload.out_quantity * payload.out_unit_price
    in_gross = payload.in_quantity * payload.in_unit_price

    tx_out = Transaction(
        platform=payload.platform,
        asset_id=src.id,
        tx_type="transfer_out",
        trade_date=payload.out_date,
        quantity=payload.out_quantity,
        unit_price=payload.out_unit_price,
        gross_amount=out_gross,
        fees=payload.fees_eur,
        net_amount_eur=out_gross,
        currency="EUR",
        fx_rate_to_eur=Decimal("1"),
        transfer_group_id=group_id,
        source="manual",
        review_status="reviewed",
        notes=payload.notes,
    )
    tx_in = Transaction(
        platform=payload.platform,
        asset_id=dst.id,
        tx_type="transfer_in",
        trade_date=payload.in_date,
        quantity=payload.in_quantity,
        unit_price=payload.in_unit_price,
        gross_amount=in_gross,
        fees=Decimal("0"),
        net_amount_eur=in_gross,
        currency="EUR",
        fx_rate_to_eur=Decimal("1"),
        transfer_group_id=group_id,
        source="manual",
        review_status="reviewed",
        notes=payload.notes,
    )
    db.add_all([tx_out, tx_in])
    db.commit()
    db.refresh(tx_out)
    db.refresh(tx_in)
    tx_out.asset = src
    tx_in.asset = dst
    return [_serialize_tx(tx_out), _serialize_tx(tx_in)]


@router.put("/{tx_id}", response_model=TransactionOut)
def update_transaction(
    tx_id: int,
    payload: TransactionUpdate,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> TransactionOut:
    tx = db.scalar(select(Transaction).options(joinedload(Transaction.asset)).where(Transaction.id == tx_id))
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transacción no encontrada")

    data = payload.model_dump(exclude_unset=True)
    if "asset_id" in data and data["asset_id"] != tx.asset_id:
        new_asset = db.get(Asset, data["asset_id"])
        if not new_asset:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")
        tx.asset = new_asset

    only_review = set(data.keys()) == {"review_status"}
    for field, val in data.items():
        if field == "currency" and val:
            val = val.upper().strip()
        setattr(tx, field, val)

    # RF-02: Any manual edit marks override so future email syncs never overwrite user changes
    if not only_review:
        tx.is_manual_override = True
        tx.review_status = "reviewed"

    db.add(tx)
    db.commit()
    db.refresh(tx)
    return _serialize_tx(tx)


@router.delete("/{tx_id}", response_model=GenericMessage)
def delete_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> GenericMessage:
    tx = db.get(Transaction, tx_id)
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transacción no encontrada")

    # RF-02: Soft-delete preserves external_id as tombstone so email backfill never re-imports it
    if tx.external_id:
        tx.is_deleted = True
        tx.is_manual_override = True
        db.add(tx)
    else:
        db.delete(tx)

    db.commit()
    return GenericMessage(message="Transacción eliminada")


@router.post("/{tx_id}/restore", response_model=TransactionOut)
def restore_transaction(
    tx_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> TransactionOut:
    tx = db.scalar(select(Transaction).options(joinedload(Transaction.asset)).where(Transaction.id == tx_id))
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transacción no encontrada")
    tx.is_deleted = False
    db.add(tx)
    db.commit()
    db.refresh(tx)
    return _serialize_tx(tx)
