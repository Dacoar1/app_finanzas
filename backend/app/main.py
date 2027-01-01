from __future__ import annotations

from contextlib import asynccontextmanager
import logging
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.auth.router import router as auth_router
from app.auth.security import ensure_admin_user
from app.config import get_settings
from app.db import Base, SessionLocal, engine
from app.ingestion.router import router as ingestion_router
from app.jobs.scheduler import create_scheduler
from app.routers.assets import router as assets_router
from app.routers.dashboard import router as dashboard_router
from app.routers.export import router as export_router
from app.routers.push import router as push_router
from app.routers.templates import router as templates_router
from app.routers.transactions import router as transactions_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")


def create_app(start_scheduler: bool | None = None) -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        # Ensure tables exist (safe alongside Alembic migrations) and bootstrap single admin user
        Base.metadata.create_all(bind=engine)
        # Lightweight idempotent column upgrades for existing SQLite databases
        with engine.begin() as conn:
            cols = {row[1] for row in conn.execute(text("PRAGMA table_info(templates)")).fetchall()}
            if "auto_execute" not in cols:
                conn.execute(text("ALTER TABLE templates ADD COLUMN auto_execute BOOLEAN NOT NULL DEFAULT 0"))
            if "shift_weekends" not in cols:
                conn.execute(text("ALTER TABLE templates ADD COLUMN shift_weekends BOOLEAN NOT NULL DEFAULT 1"))
            if "last_auto_executed_period" not in cols:
                conn.execute(text("ALTER TABLE templates ADD COLUMN last_auto_executed_period VARCHAR(7)"))
            asset_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(assets)")).fetchall()}
            if "icon_url" not in asset_cols:
                conn.execute(text("ALTER TABLE assets ADD COLUMN icon_url TEXT"))
        db = SessionLocal()
        try:
            ensure_admin_user(db, settings)
        finally:
            db.close()

        sched = None
        should_start = settings.scheduler_enabled if start_scheduler is None else start_scheduler
        if should_start:
            sched = create_scheduler(settings)
            sched.start()
        try:
            yield
        finally:
            if sched:
                sched.shutdown(wait=False)

    app = FastAPI(
        title="app_finanzas API",
        version="1.0.0",
        docs_url="/api/docs" if settings.app_env != "production" else None,
        redoc_url=None,
        lifespan=lifespan,
    )

    @app.get("/api/health", tags=["health"])
    def health() -> dict[str, str]:
        return {"status": "ok", "app": settings.app_name}

    app.include_router(auth_router)
    app.include_router(assets_router)
    app.include_router(transactions_router)
    app.include_router(templates_router)
    app.include_router(dashboard_router)
    app.include_router(export_router)
    app.include_router(push_router)
    app.include_router(ingestion_router)

    # Serve compiled React + Vite PWA static bundle when available
    static_dir = Path(settings.static_dir)
    if static_dir.is_dir() and (static_dir / "index.html").is_file():
        assets_dir = static_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        no_cache_files = {"index.html", "sw.js", "push-sw.js", "registerSW.js", "manifest.webmanifest"}

        @app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
        def serve_spa(full_path: str):
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Endpoint no encontrado")
            candidate = (static_dir / full_path).resolve()
            if full_path and candidate.is_file() and str(candidate).startswith(str(static_dir.resolve())):
                headers = (
                    {"Cache-Control": "no-cache, no-store, must-revalidate"}
                    if candidate.name in no_cache_files
                    else {"Cache-Control": "public, max-age=31536000, immutable"}
                )
                return FileResponse(str(candidate), headers=headers)
            return FileResponse(
                str(static_dir / "index.html"),
                headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
            )

    return app


app = create_app()
