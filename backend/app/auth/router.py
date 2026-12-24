from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import (
    brute_force_protector,
    clear_session_cookie,
    create_session_token,
    get_client_key,
    get_current_user,
    hash_password,
    set_session_cookie,
    verify_password,
)
from app.config import Settings, get_settings
from app.db import get_db
from app.models import User
from app.schemas import ChangePasswordRequest, GenericMessage, LoginRequest, UserOut

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login", response_model=UserOut)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    key = get_client_key(request, payload.username)
    brute_force_protector.check_allowed(
        key,
        max_attempts=settings.brute_force_max_attempts,
        window_minutes=settings.brute_force_window_minutes,
    )

    user = db.scalar(select(User).where(User.username == payload.username))
    if not user or not verify_password(user.password_hash, payload.password):
        brute_force_protector.record_failure(key, window_minutes=settings.brute_force_window_minutes)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario o contraseña incorrectos",
        )

    brute_force_protector.clear(key)
    token = create_session_token(user, settings)
    set_session_cookie(response, token, settings)
    return user


@router.post("/logout", response_model=GenericMessage)
def logout(response: Response, settings: Settings = Depends(get_settings)) -> GenericMessage:
    clear_session_cookie(response, settings)
    return GenericMessage(message="Sesión cerrada")


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)) -> User:
    return current_user


@router.post("/change-password", response_model=GenericMessage)
def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> GenericMessage:
    if not verify_password(current_user.password_hash, payload.current_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="La contraseña actual no coincide")

    current_user.password_hash = hash_password(payload.new_password)
    db.add(current_user)
    db.commit()
    token = create_session_token(current_user, settings)
    set_session_cookie(response, token, settings)
    return GenericMessage(message="Contraseña actualizada correctamente")
