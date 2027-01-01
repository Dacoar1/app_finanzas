from __future__ import annotations

from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.auth.security import get_current_user
from app.config import Settings, get_settings
from app.db import get_db
from app.jobs.recurring import execute_recurring_template, next_execution_date_for_template
from app.models import Asset, Template, Transaction, User
from app.schemas import GenericMessage, TemplateCreate, TemplateOut, TemplateUpdate

router = APIRouter(prefix="/api/templates", tags=["templates"])


def _is_due_this_month(tpl: Template, db: Session, today: date) -> bool:
    if tpl.auto_execute:
        return False
    if not tpl.reminder_enabled or not tpl.reminder_day_of_month:
        return False
    if today.day < tpl.reminder_day_of_month:
        return False

    month_start = datetime(today.year, today.month, 1, tzinfo=timezone.utc)
    if tpl.last_used_at:
        last_used = tpl.last_used_at
        if last_used.tzinfo is None:
            last_used = last_used.replace(tzinfo=timezone.utc)
        if last_used >= month_start:
            return False

    existing_tx = db.scalar(
        select(Transaction.id)
        .where(
            Transaction.is_deleted.is_(False),
            Transaction.platform == tpl.platform,
            Transaction.asset_id == tpl.asset_id,
            Transaction.tx_type == tpl.tx_type,
            Transaction.trade_date >= month_start,
        )
        .limit(1)
    )
    return existing_tx is None


def _serialize_template(tpl: Template, db: Session, today: date) -> TemplateOut:
    return TemplateOut(
        id=tpl.id,
        name=tpl.name,
        platform=tpl.platform,
        asset_id=tpl.asset_id,
        asset_name=tpl.asset.name if tpl.asset else None,
        tx_type=tpl.tx_type,
        default_amount_eur=tpl.default_amount_eur,
        default_fees_eur=tpl.default_fees_eur,
        reminder_day_of_month=tpl.reminder_day_of_month,
        reminder_enabled=tpl.reminder_enabled,
        auto_execute=tpl.auto_execute,
        shift_weekends=tpl.shift_weekends,
        last_auto_executed_period=tpl.last_auto_executed_period,
        next_execution_date=next_execution_date_for_template(tpl, today),
        last_used_at=tpl.last_used_at,
        is_due_this_month=_is_due_this_month(tpl, db, today),
    )


@router.get("", response_model=list[TemplateOut])
def list_templates(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[TemplateOut]:
    today = date.today()
    rows = db.scalars(select(Template).options(joinedload(Template.asset)).order_by(Template.name.asc())).all()
    return [_serialize_template(t, db, today) for t in rows]


@router.get("/due-reminders", response_model=list[TemplateOut])
def due_reminders(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[TemplateOut]:
    today = date.today()
    rows = db.scalars(
        select(Template)
        .options(joinedload(Template.asset))
        .where(Template.reminder_enabled.is_(True), Template.auto_execute.is_(False))
        .order_by(Template.reminder_day_of_month.asc())
    ).all()
    return [out for t in rows if (out := _serialize_template(t, db, today)).is_due_this_month]


@router.post("", response_model=TemplateOut, status_code=status.HTTP_201_CREATED)
def create_template(
    payload: TemplateCreate,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> TemplateOut:
    asset = db.get(Asset, payload.asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")

    if payload.auto_execute and not payload.reminder_day_of_month:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Indica el día del mes (1-28) para las operaciones recurrentes automáticas",
        )

    tpl = Template(
        name=payload.name.strip(),
        platform=payload.platform,
        asset_id=payload.asset_id,
        tx_type=payload.tx_type,
        default_amount_eur=payload.default_amount_eur,
        default_fees_eur=payload.default_fees_eur,
        reminder_day_of_month=payload.reminder_day_of_month,
        reminder_enabled=payload.reminder_enabled or payload.auto_execute,
        auto_execute=payload.auto_execute,
        shift_weekends=payload.shift_weekends,
    )
    db.add(tpl)
    db.commit()
    db.refresh(tpl)
    tpl.asset = asset
    return _serialize_template(tpl, db, date.today())


@router.put("/{template_id}", response_model=TemplateOut)
def update_template(
    template_id: int,
    payload: TemplateUpdate,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> TemplateOut:
    tpl = db.scalar(select(Template).options(joinedload(Template.asset)).where(Template.id == template_id))
    if not tpl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Operación recurrente no encontrada")

    data = payload.model_dump(exclude_unset=True)
    if "asset_id" in data:
        asset = db.get(Asset, data["asset_id"])
        if not asset:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activo no encontrado")
        tpl.asset = asset

    for field, val in data.items():
        if isinstance(val, str):
            val = val.strip()
        setattr(tpl, field, val)

    if tpl.auto_execute and not tpl.reminder_day_of_month:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Indica el día del mes (1-28) para las operaciones recurrentes automáticas",
        )

    db.add(tpl)
    db.commit()
    db.refresh(tpl)
    return _serialize_template(tpl, db, date.today())


@router.post("/{template_id}/execute-now", response_model=GenericMessage)
async def execute_template_now(
    template_id: int,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    _user: User = Depends(get_current_user),
) -> GenericMessage:
    tpl = db.scalar(select(Template).options(joinedload(Template.asset)).where(Template.id == template_id))
    if not tpl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Operación recurrente no encontrada")

    tx = await execute_recurring_template(db, tpl, settings, exec_date=date.today(), force=True)
    if not tx:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No se pudo crear la operación")
    return GenericMessage(
        message="Operación creada (marcada como «Sin revisar» para ajustar participaciones reales).",
        extra={"transaction_id": tx.id},
    )


@router.delete("/{template_id}", response_model=GenericMessage)
def delete_template(
    template_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> GenericMessage:
    tpl = db.get(Template, template_id)
    if not tpl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Operación recurrente no encontrada")
    db.delete(tpl)
    db.commit()
    return GenericMessage(message="Operación recurrente eliminada")
