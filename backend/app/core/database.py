from collections.abc import Generator
import os
from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, URL, make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import settings


def normalize_database_url(raw_url: str) -> URL:
    """Normalize postgres:// and postgresql:// URLs to SQLAlchemy psycopg v3."""
    stripped = raw_url.strip()
    url = make_url(stripped)
    if stripped.startswith(("postgres://", "postgresql://")) or url.drivername in {
        "postgres",
        "postgresql",
    }:
        url = url.set(drivername="postgresql+psycopg")
    return url


def is_pooled_neon_url(url: URL) -> bool:
    """Return True when the SQLAlchemy URL targets a Neon PgBouncer pooler host."""
    host = (url.host or "").lower()
    return "-pooler." in host or host.endswith("-pooler")


def should_use_null_pool(url: URL) -> bool:
    """Use NullPool in Vercel serverless or production pooled-Neon deployments."""
    if os.getenv("VERCEL") == "1":
        return True
    return settings.APP_ENV.lower() == "production" and is_pooled_neon_url(url)


def create_app_engine(raw_url: str | None = None) -> Engine:
    """Create the SQLAlchemy engine with Neon/psycopg normalization and pooling."""
    normalized_url = normalize_database_url(raw_url or settings.DATABASE_URL)
    engine_kwargs: dict[str, Any] = {"future": True}
    if should_use_null_pool(normalized_url):
        engine_kwargs["poolclass"] = NullPool
    else:
        engine_kwargs["pool_pre_ping"] = True
    return create_engine(normalized_url, **engine_kwargs)


engine = create_app_engine()

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
    class_=Session,
)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
