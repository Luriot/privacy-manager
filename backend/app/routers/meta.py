from __future__ import annotations

from fastapi import APIRouter, Depends

from .. import brokers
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
        'app_name': settings.app_name,
        'environment': settings.environment,
        'jurisdictions': jurisdiction_options(),
        'broker_facets': brokers.facets(),
        'oauth': {
            'gmail_configured': settings.gmail_configured,
            'microsoft_configured': settings.microsoft_configured,
        },
        'public_base_url': settings.public_origin,
    }
