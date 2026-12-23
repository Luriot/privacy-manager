from __future__ import annotations

import json
from datetime import datetime

from fastapi import APIRouter, Depends, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import Response as RawResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import CSRF_COOKIE, SESSION_COOKIE, get_current_user, require_csrf
from ..models import AutomationSetting, Notification, User
from ..schemas import AccountDelete, AutomationPayload
from ..services import account as account_service
from ..services import audit, notifications
from ..services.profiles import ensure_automation

router = APIRouter(prefix='/api', tags=['settings'])


def _serialize_automation(row: AutomationSetting) -> dict:
    return {
        'inbox_sync_enabled': bool(row.inbox_sync_enabled),
        'sync_interval_minutes': row.sync_interval_minutes,
        'followups_enabled': bool(row.followups_enabled),
        'auto_send_followups': bool(row.auto_send_followups),
        'notifications_enabled': bool(row.notifications_enabled),
        'updated_at': row.updated_at,
    }


@router.get('/settings/automation')
def get_automation(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    return _serialize_automation(ensure_automation(db, user))


@router.put('/settings/automation')
def update_automation(payload: AutomationPayload, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    row = ensure_automation(db, user)
    if payload.inbox_sync_enabled is not None:
        row.inbox_sync_enabled = payload.inbox_sync_enabled
    if payload.sync_interval_minutes is not None:
        row.sync_interval_minutes = max(5, min(1440, int(payload.sync_interval_minutes)))
    if payload.followups_enabled is not None:
        row.followups_enabled = payload.followups_enabled
    if payload.auto_send_followups is not None:
        row.auto_send_followups = payload.auto_send_followups
    if payload.notifications_enabled is not None:
        row.notifications_enabled = payload.notifications_enabled
    db.commit()
    audit.record(db, user.id, 'settings.automation_updated', entity_type='settings', entity_id='automation',
                 summary='Automation settings updated.')
    db.commit()
    db.refresh(row)
    return _serialize_automation(row)


@router.get('/notifications')
def list_notifications(unread_only: bool = False, limit: int = 50, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    return notifications.list_notifications(db, user, unread_only=unread_only, limit=limit)


@router.post('/notifications/{notification_id}/read')
def read_notification(notification_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    return {'updated': notifications.mark_read(db, user, notification_id)}


@router.post('/notifications/read-all')
def read_all_notifications(user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    return {'updated': notifications.mark_read(db, user, None)}


@router.get('/account/export')
def export_account(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> RawResponse:
    payload = account_service.export_data(db, user)
    stamp = datetime.utcnow().strftime('%Y%m%d-%H%M%S')
    return RawResponse(
        content=json.dumps(jsonable_encoder(payload), indent=2),
        media_type='application/json',
        headers={
            'Content-Disposition': f'attachment; filename="privacy-manager-export-{stamp}.json"',
            'Cache-Control': 'no-store',
        },
    )


@router.post('/account/delete')
def delete_account(payload: AccountDelete, response: Response, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    # The user row is deleted, so audit cannot reference it afterwards. Deletion is itself the requested record.
    account_service.delete_account(db, user, payload.password, payload.confirm_text)
    response.delete_cookie(SESSION_COOKIE, path='/')
    response.delete_cookie(CSRF_COOKIE, path='/')
    return {'ok': True}
