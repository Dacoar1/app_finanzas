from __future__ import annotations

from datetime import datetime, timezone
import gzip
import logging
from pathlib import Path
import shutil
import sqlite3
import tempfile

from app.config import Settings

logger = logging.getLogger(__name__)


def create_sqlite_gzip_backup(sqlite_path: Path, dest_dir: Path) -> Path:
    """Performs a WAL-safe online SQLite backup via sqlite3.backup() and compresses it to .db.gz."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    raw_tmp = dest_dir / f"finanzas-{stamp}.db"
    gz_path = dest_dir / f"finanzas-{stamp}.db.gz"

    src_conn = sqlite3.connect(str(sqlite_path))
    dst_conn = sqlite3.connect(str(raw_tmp))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()

    with raw_tmp.open("rb") as f_in, gzip.open(gz_path, "wb", compresslevel=9) as f_out:
        shutil.copyfileobj(f_in, f_out)
    raw_tmp.unlink(missing_ok=True)
    return gz_path


def run_daily_gcs_backup(settings: Settings) -> str | None:
    """Creates a consistent compressed SQLite backup and uploads it to GCS when configured."""
    sqlite_path = settings.sqlite_file_path
    if not sqlite_path or not sqlite_path.exists():
        logger.info("Backup omitido: no existe archivo SQLite local.")
        return None

    bucket_name = (settings.gcs_backup_bucket or "").strip()
    if not bucket_name:
        logger.info("Backup GCS omitido: GCS_BACKUP_BUCKET no configurado.")
        return None

    try:
        from google.cloud import storage  # Lazy import so local dev without GCP creds stays lightweight

        with tempfile.TemporaryDirectory() as tmpdir:
            gz_path = create_sqlite_gzip_backup(sqlite_path, Path(tmpdir))
            prefix = settings.gcs_backup_prefix.strip("/")
            blob_name = f"{prefix}/{gz_path.name}" if prefix else gz_path.name

            client = storage.Client()
            bucket = client.bucket(bucket_name)
            blob = bucket.blob(blob_name)
            blob.upload_from_filename(str(gz_path), content_type="application/gzip")
            uri = f"gs://{bucket_name}/{blob_name}"
            logger.info("Backup diario subido correctamente a %s", uri)
            return uri
    except Exception as exc:
        logger.exception("Error subiendo backup diario a GCS: %s", exc)
        return None
