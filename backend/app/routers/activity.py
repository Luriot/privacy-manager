from __future__ import annotations

import csv
import io
import json
from datetime import datetime, time

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, owned_profile
from ..models import AuditLog, User
from ..services import audit

router = APIRouter(prefix='/api/activity', tags=['activity'])


def _parse_dt(value: str, end: bool = False) -> datetime | None:
    if not value:
        return None
    try:
        if len(value) == 10:
            parsed = datetime.fromisoformat(value)
            return datetime.combine(parsed.date(), time.max if end else time.min)
        return datetime.fromisoformat(value.replace('Z', '+00:00')).replace(tzinfo=None)
    except ValueError:
        return None


def _csv_safe(value: object) -> str:
    text = '' if value is None else str(value)
    if text[:1] in ('=', '+', '-', '@', '\t', '\r'):
        return "'" + text
    return text


@router.get('')
def list_activity(
    q: str = '',
    action: str = '',
    profile_id: int | None = None,
    start: str = '',
    end: str = '',
    page: int = 1,
    page_size: int = 50,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if profile_id is not None:
        owned_profile(db, user, profile_id)
    return audit.query_logs(
        db, user, q=q, action=action, profile_id=profile_id,
        start=_parse_dt(start), end=_parse_dt(end, end=True), page=page, page_size=page_size,
    )


@router.get('/export')
def export_activity(
    format: str = Query('csv', pattern='^(csv|json)$'),
    q: str = '',
    action: str = '',
    profile_id: int | None = None,
    start: str = '',
    end: str = '',
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    if profile_id is not None:
        owned_profile(db, user, profile_id)
    query = db.query(AuditLog).filter(AuditLog.user_id == user.id)
    if q:
        pattern = f'%{q.strip()}%'
        query = query.filter(AuditLog.summary.ilike(pattern))
    if action:
        query = query.filter(AuditLog.action == action)
    if profile_id is not None:
        query = query.filter(AuditLog.profile_id == profile_id)
    parsed_start, parsed_end = _parse_dt(start), _parse_dt(end, end=True)
    if parsed_start:
        query = query.filter(AuditLog.created_at >= parsed_start)
    if parsed_end:
        query = query.filter(AuditLog.created_at <= parsed_end)
    rows = query.order_by(AuditLog.created_at.asc(), AuditLog.id.asc()).limit(20000).all()
    stamp = datetime.utcnow().strftime('%Y%m%d-%H%M%S')
    if format == 'json':
        content = json.dumps([
            {
                'id': row.id,
                'created_at': row.created_at.isoformat(),
                'action': row.action,
                'profile_id': row.profile_id,
                'entity_type': row.entity_type,
                'entity_id': row.entity_id,
                'summary': row.summary,
                'details': row.details,
            }
            for row in rows
        ], indent=2)
        return Response(content=content, media_type='application/json', headers={
            'Content-Disposition': f'attachment; filename="privacy-manager-activity-{stamp}.json"'
        })
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(['id', 'created_at', 'action', 'profile_id', 'entity_type', 'entity_id', 'summary', 'details'])
    for row in rows:
        writer.writerow([
            row.id, row.created_at.isoformat(), _csv_safe(row.action), row.profile_id or '',
            _csv_safe(row.entity_type), _csv_safe(row.entity_id), _csv_safe(row.summary),
            _csv_safe(json.dumps(row.details or {}, ensure_ascii=False)),
        ])
    return Response(content=output.getvalue(), media_type='text/csv', headers={
        'Content-Disposition': f'attachment; filename="privacy-manager-activity-{stamp}.csv"'
    })
