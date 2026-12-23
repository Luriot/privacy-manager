"""Dashboard aggregates, derived from real engine request states and stored replies."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from .. import engine_adapter
from ..models import (
    AuditLog,
    Campaign,
    EmailAccount,
    EmailMessage,
    Notification,
    Profile,
    RemovalVerification,
    User,
)
from .campaigns import verified_refs

WAITING = {'awaiting_response', 'response_received', 'followup_ready', 'needs_attention', 'refused'}


def _as_datetime(value: int | None) -> datetime | None:
    if not value:
        return None
    return datetime.fromtimestamp(value, tz=timezone.utc).replace(tzinfo=None)


def build_dashboard(db: Session, user: User) -> dict:
    profiles = db.query(Profile).filter(Profile.user_id == user.id).all()
    pipeline = {
        'total': 0,
        'responded': 0,
        'generated': 0,
        'awaiting_response': 0,
        'response_received': 0,
        'followup_ready': 0,
        'accepted': 0,
        'confirmed': 0,
        'verified': 0,
        'opt_out': 0,
        'refused': 0,
        'failed': 0,
        'needs_attention': 0,
        'form_ready': 0,
        'cancelled': 0,
        'closed': 0,
    }
    upcoming: list[dict] = []
    recent_requests: list[dict] = []
    queued_followups = 0
    engine_to_read = 0
    brokers_identified = 0
    profile_summaries = []
    for profile in profiles:
        try:
            snapshot = engine_adapter.engine_state_for(profile)
        except engine_adapter.EngineUserError:
            profile_summaries.append({'id': profile.id, 'name': profile.name, 'requests': 0, 'error': True})
            continue
        verified = verified_refs(db, profile.id)
        brokers_identified = max(brokers_identified, len(engine_adapter.catalog_for(profile.jurisdiction)))
        queued_followups += len(snapshot.get('queued_mail', []))
        engine_to_read += len(snapshot.get('to_read', []))
        profile_count = 0
        for row in snapshot['requests']:
            profile_count += 1
            pipeline['total'] += 1
            if row.get('answers') or any('  Reply: ' in str(line) for line in row.get('log', [])):
                pipeline['responded'] += 1
            status = row['status']
            if status == 'accepted' and row['ref'] in verified:
                status = 'confirmed'
            if status in pipeline:
                pipeline[status] += 1
            if status in WAITING:
                due = _as_datetime(row.get('due_at'))
                if due:
                    upcoming.append({
                        'ref': row['ref'],
                        'profile_id': profile.id,
                        'profile_name': profile.name,
                        'broker_name': row['broker_name'],
                        'status': status,
                        'due_at': due,
                        'overdue': due < datetime.now(timezone.utc).replace(tzinfo=None),
                    })
            request_summary = {
                'ref': row['ref'],
                'profile_id': profile.id,
                'profile_name': profile.name,
                'broker_name': row['broker_name'],
                'status': status,
                'display_state': row['display_state'],
                'sent_at': _as_datetime(row.get('sent_at')),
                'due_at': _as_datetime(row.get('due_at')),
            }
            recent_requests.append(request_summary)
        profile_summaries.append({'id': profile.id, 'name': profile.name, 'requests': profile_count, 'verified': len(verified)})

    if not profiles:
        brokers_identified = len(engine_adapter.offline_catalog())

    verified_total = (
        db.query(RemovalVerification)
        .join(Profile, RemovalVerification.profile_id == Profile.id)
        .filter(Profile.user_id == user.id)
        .count()
    )
    pipeline['verified'] = verified_total

    attention_messages = (
        db.query(EmailMessage)
        .filter(
            EmailMessage.user_id == user.id,
            EmailMessage.needs_attention.is_(True),
            EmailMessage.handled_at.is_(None),
        )
        .count()
    )
    attention_items = (
        db.query(EmailMessage)
        .filter(
            EmailMessage.user_id == user.id,
            EmailMessage.needs_attention.is_(True),
            EmailMessage.handled_at.is_(None),
        )
        .order_by(EmailMessage.received_at.desc().nullslast(), EmailMessage.id.desc())
        .limit(5)
        .all()
    )
    sent_total = sum(1 for row in recent_requests if row['sent_at'])
    pending = sum(pipeline[key] for key in ('awaiting_response', 'response_received', 'followup_ready', 'needs_attention', 'refused'))
    accepted = pipeline['accepted'] + pipeline['confirmed']
    campaigns_active = (
        db.query(Campaign)
        .filter(Campaign.user_id == user.id, Campaign.status == 'active')
        .count()
    )
    accounts = db.query(EmailAccount).filter(EmailAccount.user_id == user.id).all()
    unread_notifications = (
        db.query(Notification)
        .filter(Notification.user_id == user.id, Notification.read_at.is_(None))
        .count()
    )
    recent_activity = (
        db.query(AuditLog)
        .filter(AuditLog.user_id == user.id)
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(8)
        .all()
    )
    upcoming.sort(key=lambda row: row['due_at'])
    recent_requests.sort(key=lambda row: row['sent_at'] or datetime.min, reverse=True)
    return {
        'totals': {
            'brokers_identified': brokers_identified,
            'requests_generated': pipeline['generated'] + pipeline['form_ready'],
            'requests_sent': sent_total,
            'requests_pending': pending,
            'confirmed_removals': accepted,
            'independently_verified': verified_total,
            'failed_requests': pipeline['failed'],
            'responses_requiring_attention': attention_messages + engine_to_read,
            'opt_out_unconfirmed': pipeline['opt_out'],
            'refused_requests': pipeline['refused'],
            'queued_followups': queued_followups,
        },
        'pipeline': pipeline,
        'upcoming_followups': upcoming[:10],
        'attention_items': [
            {
                'id': row.id,
                'broker_name': row.broker_name,
                'subject': row.subject,
                'classification': row.classification,
                'engine_action': row.engine_action,
                'received_at': row.received_at,
                'request_ref': row.request_ref,
                'profile_id': row.profile_id,
            }
            for row in attention_items
        ],
        'recent_requests': recent_requests[:8],
        'recent_activity': [
            {
                'id': row.id,
                'action': row.action,
                'summary': row.summary,
                'profile_id': row.profile_id,
                'created_at': row.created_at,
            }
            for row in recent_activity
        ],
        'profiles': profile_summaries,
        'campaigns_active': campaigns_active,
        'email_accounts': {
            'total': len(accounts),
            'connected': sum(1 for account in accounts if account.status == 'connected'),
        },
        'unread_notifications': unread_notifications,
        'has_profiles': bool(profiles),
        'has_email_accounts': bool(accounts),
    }
