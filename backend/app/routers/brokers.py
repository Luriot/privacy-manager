from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from .. import brokers
from ..database import get_db
from ..deps import get_current_user, owned_profile
from ..models import Profile, User
from ..services.campaigns import verified_refs

router = APIRouter(prefix='/api/brokers', tags=['brokers'])


@router.get('/facets')
def broker_facets(user: User = Depends(get_current_user)) -> dict:
    return brokers.facets()


@router.get('')
def list_brokers(
    q: str = '',
    country: str = '',
    jurisdiction: str = '',
    category: str = '',
    method: str = '',
    status_filter: str = Query('', alias='status'),
    eligible_only: bool = False,
    profile_id: int | None = None,
    page: int = 1,
    page_size: int = 25,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    profile: Profile | None = None
    if profile_id is not None:
        profile = owned_profile(db, user, profile_id)
    if status_filter and profile is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail='Choose a profile to filter by status.')
    return brokers.list_brokers(
        q=q,
        country=country,
        jurisdiction=jurisdiction,
        category=category,
        method=method,
        status=status_filter,
        eligible_only=eligible_only,
        profile=profile,
        verified_refs=verified_refs(db, profile.id) if profile else None,
        page=page,
        page_size=page_size,
    )


@router.get('/{key}')
def get_broker(
    key: str,
    profile_id: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    profile = owned_profile(db, user, profile_id) if profile_id is not None else None
    row = brokers.get_broker(key, profile, verified_refs(db, profile.id) if profile else None)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Broker not found.')
    return row
