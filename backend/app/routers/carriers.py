from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, owned_profile, require_csrf
from ..models import User
from ..schemas import CarrierChoice
from ..services import carriers as carrier_service

router = APIRouter(prefix='/api/profiles/{profile_id}/carriers', tags=['carriers'])


@router.get('')
def list_carriers(profile_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, profile_id)
    return carrier_service.list_carriers(profile)


@router.post('/{key}')
def choose_carrier(
    profile_id: int,
    key: str,
    payload: CarrierChoice,
    user: User = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> dict:
    profile = owned_profile(db, user, profile_id)
    return carrier_service.choose_carrier(db, user, profile, key, payload.phone, payload.drop)
