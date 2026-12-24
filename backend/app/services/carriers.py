"""Phone companies: list local carriers, declare yours, prepare a letter or form sheet."""

from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .. import engine_adapter
from ..models import Profile, User
from . import audit


def _bad(detail: str, code=status.HTTP_400_BAD_REQUEST) -> HTTPException:
    return HTTPException(status_code=code, detail=detail)


def list_carriers(profile: Profile) -> dict:
    try:
        return engine_adapter.telecom_listing(profile)
    except engine_adapter.EngineUserError as exc:
        raise _bad(str(exc)) from None


def choose_carrier(db: Session, user: User, profile: Profile, key: str, phone: str | None = None, drop: bool = False) -> dict:
    try:
        result = engine_adapter.telecom_choose(profile, key, phone, drop)
    except engine_adapter.EngineUserError as exc:
        raise _bad(str(exc)) from None
    action = 'carrier.removed' if drop else 'carrier.chosen'
    summary = f"{result.get('carrier', 'Carrier')} marked as not yours." if drop else f"{result.get('carrier', 'Carrier')} marked as your phone company."
    audit.record(db, user.id, action, profile_id=profile.id, entity_type='carrier', entity_id=key,
                 summary=summary)
    db.commit()
    return result
