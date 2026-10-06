"""Engine e sessao do PostgreSQL."""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from painel.config import get_settings


def build_engine(url: str | None = None, *, echo: bool = False):
    settings = get_settings()
    return create_engine(url or settings.database_url, echo=echo, pool_pre_ping=True)


_engine = None
_Session: sessionmaker[Session] | None = None


def get_sessionmaker() -> sessionmaker[Session]:
    global _engine, _Session
    if _Session is None:
        _engine = build_engine()
        _Session = sessionmaker(bind=_engine, expire_on_commit=False)
    return _Session


@contextmanager
def session_scope() -> Iterator[Session]:
    factory = get_sessionmaker()
    session = factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
