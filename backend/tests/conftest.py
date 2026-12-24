from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.auth.security import brute_force_protector, ensure_admin_user
from app.config import Settings, get_settings
from app.db import Base, _configure_sqlite, get_db
from app.main import create_app


@pytest.fixture
def test_settings(tmp_path: Path) -> Settings:
    db_file = tmp_path / "test_finanzas.db"
    return Settings(
        app_env="test",
        database_url=f"sqlite:///{db_file}",
        static_dir=str(tmp_path / "no_static"),
        jwt_secret_key="test-secret-key-at-least-32-characters-long",
        cookie_secure=False,
        admin_username="admin",
        admin_initial_password="testpassword123",
        admin_password_hash="",
        ingest_api_token="test-ingest-secret",
        scheduler_enabled=False,
        brute_force_max_attempts=3,
        brute_force_window_minutes=15,
    )


@pytest.fixture
def db_session(test_settings: Settings) -> Generator[Session, None, None]:
    engine = create_engine(test_settings.database_url, connect_args={"check_same_thread": False}, future=True)
    event.listen(engine, "connect", _configure_sqlite)
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    db = TestingSessionLocal()
    ensure_admin_user(db, test_settings)
    try:
        yield db
    finally:
        db.close()
        engine.dispose()


@pytest.fixture
def client(test_settings: Settings, db_session: Session) -> Generator[TestClient, None, None]:
    brute_force_protector._attempts.clear()
    app = create_app(start_scheduler=False)

    def _override_db():
        yield db_session

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as c:
        yield c
