from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, owned_profile, require_csrf
from ..models import User
from ..services import inbox as inbox_service

router = APIRouter(prefix='/api/inbox', tags=['inbox'])


@router.get('/messages')
def list_messages(
    q: str = '',
    classification: str = '',
    profile_id: int | None = None,
    account_id: int | None = None,
    attention: bool | None = None,
    direction: str = '',
    page: int = 1,
    page_size: int = 50,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if profile_id is not None:
        owned_profile(db, user, profile_id)
    return inbox_service.list_messages(
        db, user, q=q, classification=classification, profile_id=profile_id, account_id=account_id,
        attention=attention, direction=direction, page=page, page_size=page_size,
    )


@router.get('/messages/{message_id}')
def get_message(message_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    row = inbox_service.get_message(db, user, message_id)
    return inbox_service.serialize_message(row)


@router.post('/messages/{message_id}/review')
def review_message(message_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    row = inbox_service.get_message(db, user, message_id)
    return inbox_service.mark_handled(db, user, row)
