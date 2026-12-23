"""In-app notifications for replies, follow-ups and deadlines."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy.orm import Session

from ..models import AutomationSetting, Notification, User, utcnow


def enabled(db: Session, user_id: int) -> bool:
    setting = db.query(AutomationSetting).filter(AutomationSetting.user_id == user_id).first()
    return True if setting is None else bool(setting.notifications_enabled)


def create(
    db: Session,
    user_id: int,
    kind: str,
    title: str,
    body: str = '',
    link: str = '',
    *,
    profile_id: int | None = None,
    dedupe_hours: int = 0,
) -> Notification | None:
    if not enabled(db, user_id):
        return None
    if dedupe_hours:
        since = utcnow() - timedelta(hours=dedupe_hours)
        existing = (
            db.query(Notification)
            .filter(
                Notification.user_id == user_id,
                Notification.title == title[:200],
                Notification.link == link[:255],
                Notification.created_at >= since,
            )
            .first()
        )
        if existing:
            return existing
    entry = Notification(
        user_id=user_id,
        profile_id=profile_id,
        kind=kind[:40],
        title=title[:200],
        body=body[:2000],
        link=link[:255],
    )
    db.add(entry)
    return entry


def list_notifications(db: Session, user: User, *, unread_only: bool = False, limit: int = 50) -> dict:
    query = db.query(Notification).filter(Notification.user_id == user.id)
    unread = query.filter(Notification.read_at.is_(None)).count()
    if unread_only:
        query = query.filter(Notification.read_at.is_(None))
    rows = query.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(max(1, min(200, limit))).all()
    return {
        'unread': unread,
        'items': [
            {
                'id': row.id,
                'kind': row.kind,
                'title': row.title,
                'body': row.body,
                'link': row.link,
                'profile_id': row.profile_id,
                'read_at': row.read_at,
                'created_at': row.created_at,
            }
            for row in rows
        ],
    }


def mark_read(db: Session, user: User, notification_id: int | None = None) -> int:
    query = db.query(Notification).filter(Notification.user_id == user.id, Notification.read_at.is_(None))
    if notification_id is not None:
        query = query.filter(Notification.id == notification_id)
    rows = query.all()
    now = utcnow()
    for row in rows:
        row.read_at = now
    db.commit()
    return len(rows)
