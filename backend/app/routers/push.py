from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session, joinedload

from app.auth.security import get_current_user
from app.config import Settings, get_settings
from app.db import get_db
from app.models import PriceAlertLog, PushSubscription, User
from app.notifications.push import get_or_create_alert_config, send_push_to_all
from app.schemas import (
    AlertConfigUpdate,
    GenericMessage,
    PriceAlertLogOut,
    PushConfigOut,
    PushSubscribeRequest,
    PushUnsubscribeRequest,
)

router = APIRouter(prefix="/api/push", tags=["push"])


def _serialize_config(db: Session, settings: Settings) -> PushConfigOut:
    cfg = get_or_create_alert_config(db, settings)
    sub_count = db.scalar(select(func.count(PushSubscription.id))) or 0
    logs = db.scalars(
        select(PriceAlertLog)
        .options(joinedload(PriceAlertLog.asset))
        .order_by(desc(PriceAlertLog.triggered_at))
        .limit(8)
    ).all()

    return PushConfigOut(
        vapid_public_key=cfg.vapid_public_key or "",
        enabled=cfg.enabled,
        crypto_threshold_pct=cfg.crypto_threshold_pct,
        stock_threshold_pct=cfg.stock_threshold_pct,
        etf_threshold_pct=cfg.etf_threshold_pct,
        fund_threshold_pct=cfg.fund_threshold_pct,
        cooldown_hours=cfg.cooldown_hours,
        subscription_count=sub_count,
        recent_alerts=[
            PriceAlertLogOut(
                id=log.id,
                asset_id=log.asset_id,
                asset_name=log.asset.name if log.asset else f"Activo #{log.asset_id}",
                direction=log.direction,
                change_pct=log.change_pct,
                price_eur=log.price_eur,
                reference_price_eur=log.reference_price_eur,
                triggered_at=log.triggered_at,
            )
            for log in logs
        ],
    )


@router.get("/config", response_model=PushConfigOut)
def get_push_config(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    _user: User = Depends(get_current_user),
) -> PushConfigOut:
    return _serialize_config(db, settings)


@router.put("/config", response_model=PushConfigOut)
def update_push_config(
    payload: AlertConfigUpdate,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    _user: User = Depends(get_current_user),
) -> PushConfigOut:
    cfg = get_or_create_alert_config(db, settings)
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(cfg, k, v)
    db.add(cfg)
    db.commit()
    db.refresh(cfg)
    return _serialize_config(db, settings)


@router.post("/subscribe", response_model=GenericMessage)
def subscribe_push(
    payload: PushSubscribeRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    _user: User = Depends(get_current_user),
) -> GenericMessage:
    get_or_create_alert_config(db, settings)
    ua = (request.headers.get("user-agent") or "")[:250]

    existing = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint))
    if existing:
        existing.p256dh = payload.keys.p256dh
        existing.auth = payload.keys.auth
        existing.user_agent = ua
        db.add(existing)
    else:
        db.add(
            PushSubscription(
                endpoint=payload.endpoint,
                p256dh=payload.keys.p256dh,
                auth=payload.keys.auth,
                user_agent=ua,
            )
        )
    db.commit()
    sub_count = db.scalar(select(func.count(PushSubscription.id))) or 0
    return GenericMessage(message="Dispositivo suscrito a notificaciones", extra={"subscription_count": sub_count})


@router.post("/unsubscribe", response_model=GenericMessage)
def unsubscribe_push(
    payload: PushUnsubscribeRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> GenericMessage:
    existing = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint))
    if existing:
        db.delete(existing)
        db.commit()
    sub_count = db.scalar(select(func.count(PushSubscription.id))) or 0
    return GenericMessage(message="Suscripción eliminada", extra={"subscription_count": sub_count})


@router.post("/test", response_model=GenericMessage)
def send_test_push(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    _user: User = Depends(get_current_user),
) -> GenericMessage:
    stats = send_push_to_all(
        db,
        settings,
        title="🔔 Finanzas · Alertas activas",
        body="Te avisaremos aquí cuando algún activo tenga un movimiento brusco.",
        url="/",
        tag="finanzas-test",
    )
    if stats["sent"] == 0:
        return GenericMessage(
            message="No se pudo entregar la notificación de prueba (comprueba que este dispositivo esté suscrito).",
            extra=stats,
        )
    return GenericMessage(message=f"Notificación de prueba enviada ({stats['sent']} dispositivo/s).", extra=stats)
