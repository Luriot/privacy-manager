from __future__ import annotations

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from .. import engine_adapter
from ..database import get_db
from ..deps import get_current_user, owned_profile, require_csrf
from ..models import User
from ..schemas import ManualReply, VerificationCreate
from ..services import inbox as inbox_service
from ..services import requests as request_service

router = APIRouter(prefix='/api/profiles/{profile_id}', tags=['requests'])


@router.get('/requests')
def list_requests(profile_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, profile_id)
    return request_service.list_requests(db, user, profile)


@router.post('/requests/{ref}/verify')
def verify_request(profile_id: int, ref: str, payload: VerificationCreate, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, profile_id)
    return request_service.verify_removal(db, user, profile, ref, payload.note)


@router.delete('/requests/{ref}/verify')
def unverify_request(profile_id: int, ref: str, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> Response:
    profile = owned_profile(db, user, profile_id)
    request_service.unverify_removal(db, user, profile, ref)
    return Response(status_code=204)


@router.post('/requests/{ref}/reply')
def paste_reply(profile_id: int, ref: str, payload: ManualReply, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, profile_id)
    return inbox_service.record_manual_reply(db, user, profile, ref, payload.text, payload.automatic)


@router.post('/follow-ups/run')
def run_chase(profile_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, profile_id)
    return request_service.run_chase(db, user, profile)


@router.post('/follow-ups/send')
def send_followups(profile_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, profile_id)
    return request_service.send_followups(db, user, profile)


@router.get('/follow-ups')
def queued_followups(profile_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, profile_id)
    try:
        return {'items': engine_adapter.queued_mail(profile)}
    except engine_adapter.EngineUserError as exc:
        from fastapi import HTTPException

        raise HTTPException(status_code=400, detail=str(exc)) from None
