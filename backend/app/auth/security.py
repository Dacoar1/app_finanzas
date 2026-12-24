from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Cookie, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import get_db
from app.models import User

_hasher = PasswordHasher()


class BruteForceProtector:
    """In-memory sliding-window lockout for failed login attempts."""

    def __init__(self) -> None:
        self._attempts: dict[str, list[datetime]] = defaultdict(list)

    def _prune(self, key: str, window_minutes: int) -> list[datetime]:
        cutoff = datetime.now(timezone.utc) - timedelta(minutes=window_minutes)
        recent = [ts for ts in self._attempts[key] if ts > cutoff]
        self._attempts[key] = recent
        return recent

    def check_allowed(self, key: str, max_attempts: int, window_minutes: int) -> None:
        recent = self._prune(key, window_minutes)
        if len(recent) >= max_attempts:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Demasiados intentos fallidos. Espera {window_minutes} minutos antes de reintentar.",
            )

    def record_failure(self, key: str, window_minutes: int) -> None:
        self._prune(key, window_minutes)
        self._attempts[key].append(datetime.now(timezone.utc))

    def clear(self, key: str) -> None:
        self._attempts.pop(key, None)


brute_force_protector = BruteForceProtector()


def hash_password(plain_password: str) -> str:
    return _hasher.hash(plain_password)


def verify_password(password_hash: str, plain_password: str) -> bool:
    try:
        return _hasher.verify(password_hash, plain_password)
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def ensure_admin_user(db: Session, settings: Settings) -> User:
    existing = db.scalar(select(User).limit(1))
    if existing:
        return existing

    pwd_hash = settings.admin_password_hash.strip()
    if not pwd_hash:
        pwd_hash = hash_password(settings.admin_initial_password)

    user = User(username=settings.admin_username, password_hash=pwd_hash)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def create_session_token(user: User, settings: Settings) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.id),
        "username": user.username,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=settings.jwt_expire_days)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm="HS256")


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    max_age = settings.jwt_expire_days * 24 * 60 * 60
    response.set_cookie(
        key=settings.cookie_name,
        value=token,
        max_age=max_age,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=settings.cookie_name,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
    )


def get_client_key(request: Request, username: str) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else "unknown")
    return f"{ip}:{username.lower()}"


def get_current_user(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    session_cookie: str | None = Cookie(default=None, alias="finanzas_session"),
) -> User:
    token = session_cookie or request.cookies.get(settings.cookie_name)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No autenticado")

    try:
        payload = jwt.decode(token, settings.jwt_secret_key, algorithms=["HS256"])
        user_id = int(payload["sub"])
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sesión inválida o caducada")

    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Usuario no encontrado")

    # Sliding session refresh if more than 1 day has elapsed since iat
    iat = payload.get("iat")
    if iat and (datetime.now(timezone.utc).timestamp() - iat) > 86400:
        refreshed = create_session_token(user, settings)
        set_session_cookie(response, refreshed, settings)

    return user
