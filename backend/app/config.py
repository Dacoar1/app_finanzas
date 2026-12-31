from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    app_name: str = "app_finanzas"
    database_url: str = "sqlite:///./finanzas.db"
    static_dir: str = "/app/static"

    jwt_secret_key: str = "dev-secret-change-me-in-production-min-32-chars"
    jwt_expire_days: int = 30
    cookie_secure: bool = False
    cookie_name: str = "finanzas_session"

    admin_username: str = "admin"
    admin_initial_password: str = "admin1234"
    admin_password_hash: str = ""

    ingest_api_token: str = "dev-ingest-token-change-me"

    scheduler_enabled: bool = True
    timezone: str = "Europe/Madrid"

    gcs_backup_bucket: str = ""
    gcs_backup_prefix: str = "app_finanzas"

    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:alerts@example.com"

    brute_force_max_attempts: int = 5
    brute_force_window_minutes: int = 15

    @property
    def sqlite_file_path(self) -> Path | None:
        if self.database_url.startswith("sqlite:///"):
            raw = self.database_url.replace("sqlite:///", "", 1)
            if raw == ":memory:":
                return None
            return Path(raw)
        return None


@lru_cache
def get_settings() -> Settings:
    return Settings()
