"""Audit trail: searchable, user-owned history without secrets or letter bodies."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..models import AuditLog, User


def record(
    db: Session,
    user_id: int,
    action: str,
    *,
    profile_id: int | None = None,
    entity_type: str = '',
    entity_id: str = '',
    summary: str = '',
    details: dict | None = None,
) -> AuditLog:
    entry = AuditLog(
        user_id=user_id,
        profile_id=profile_id,
        action=action[:80],
        entity_type=entity_type[:40],
        entity_id=str(entity_id)[:80],
        summary=summary[:1000],
        details=details or {},
    )
    db.add(entry)
    return entry


def query_logs(
    db: Session,
    user: User,
    *,
    q: str = '',
    action: str = '',
    profile_id: int | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
    page: int = 1,
    page_size: int = 50,
) -> dict:
    query = db.query(AuditLog).filter(AuditLog.user_id == user.id)
    if q:
        pattern = f'%{q.strip()}%'
        query = query.filter(or_(AuditLog.summary.ilike(pattern), AuditLog.action.ilike(pattern), AuditLog.entity_id.ilike(pattern)))
    if action:
        query = query.filter(AuditLog.action == action)
    if profile_id is not None:
        query = query.filter(AuditLog.profile_id == profile_id)
    if start:
        query = query.filter(AuditLog.created_at >= start)
    if end:
        query = query.filter(AuditLog.created_at <= end)
    total = query.count()
    page_size = max(1, min(200, int(page_size or 50)))
    pages = max(1, -(-total // page_size))
    page = max(1, min(int(page or 1), pages))
    rows = (
        query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return {
        'total': total,
        'page': page,
        'pages': pages,
        'page_size': page_size,
        'items': [
            {
                'id': row.id,
                'action': row.action,
                'profile_id': row.profile_id,
                'entity_type': row.entity_type,
                'entity_id': row.entity_id,
                'summary': row.summary,
                'details': row.details or {},
                'created_at': row.created_at,
            }
            for row in rows
        ],
    }
