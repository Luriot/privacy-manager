from __future__ import annotations

from fastapi import APIRouter, Depends

from ..config import get_settings
from ..deps import get_current_user
from ..jurisdictions import jurisdiction_options
from ..models import User

router = APIRouter(prefix='/api', tags=['meta'])


@router.get('/health')
def health() -> dict:
    return {'status': 'ok'}


@router.get('/meta')
def meta(user: User = Depends(get_current_user)) -> dict:
    settings = get_settings()
    return {
        'jurisdictions': jurisdiction_options(),
        'oauth': {
            'gmail_configured': settings.gmail_configured,
            'microsoft_configured': settings.microsoft_configured,
        },
    }
