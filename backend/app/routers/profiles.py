from __future__ import annotations

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, owned_profile, require_csrf
from ..models import Profile, User
from ..schemas import ImportStatePayload, ProfilePayload, ProfileUpdate
from ..services import profiles as profile_service

router = APIRouter(prefix='/api/profiles', tags=['profiles'])


@router.get('')
def list_profiles(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.query(Profile).filter(Profile.user_id == user.id).order_by(Profile.created_at).all()
    return [profile_service.serialize_profile(profile) for profile in rows]


@router.post('', status_code=201)
def create_profile(payload: ProfilePayload, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    profile = profile_service.create_profile(db, user, payload.model_dump())
    return profile_service.serialize_profile(profile)


@router.post('/import', status_code=201)
def import_profile(payload: ImportStatePayload, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    return profile_service.import_profile_state(db, user, payload.model_dump())


@router.get('/{profile_id}')
def get_profile(profile_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, profile_id)
    return profile_service.serialize_profile(profile)


@router.patch('/{profile_id}')
def update_profile(profile_id: int, payload: ProfileUpdate, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, profile_id)
    profile = profile_service.update_profile(db, user, profile, payload.model_dump(exclude_unset=True))
    return profile_service.serialize_profile(profile)


@router.delete('/{profile_id}', status_code=204)
def delete_profile(profile_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> Response:
    profile = owned_profile(db, user, profile_id)
    profile_service.delete_profile(db, user, profile)
    return Response(status_code=204)
