"""Request history, follow-ups and independent removal verification."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .. import engine_adapter
from ..mail import accounts as mail_accounts
from ..models import (
    Campaign,
    CampaignItem,
    EmailMessage,
    Profile,
    RemovalVerification,
    User,
    utcnow,
)
from . import audit, notifications
from .campaigns import sync_items_for_profile, verified_refs

TERMINAL = {'accepted', 'confirmed', 'closed', 'failed', 'cancelled', 'opt_out'}


def _bad(detail: str, code=status.HTTP_400_BAD_REQUEST) -> HTTPException:
    return HTTPException(status_code=code, detail=detail)


def _campaign_refs(db: Session, profile_id: int) -> dict[str, dict]:
    rows = (
        db.query(CampaignItem, Campaign)
        .join(Campaign, CampaignItem.campaign_id == Campaign.id)
        .filter(Campaign.profile_id == profile_id, CampaignItem.request_ref.isnot(None))
        .all()
    )
    out = {}
    for item, campaign in rows:
        out[item.request_ref] = {'campaign_id': campaign.id, 'campaign_name': campaign.name}
    return out


def list_requests(db: Session, user: User, profile: Profile) -> dict:
    try:
        snapshot = engine_adapter.engine_state_for(profile)
    except engine_adapter.EngineUserError as exc:
        raise _bad(str(exc)) from None
    verified = verified_refs(db, profile.id)
    refs = _campaign_refs(db, profile.id)
    rows = []
    for row in snapshot['requests']:
        row = dict(row)
        row['profile_id'] = profile.id
        row['profile_name'] = profile.name
        row['verified'] = row['ref'] in verified
        if row['ref'] in verified and row['status'] == 'accepted':
            row['status'] = 'confirmed'
        row['campaign'] = refs.get(row['ref'])
        row['due_at'] = datetime.fromtimestamp(row['due_at'], tz=timezone.utc).replace(tzinfo=None) if row.get('due_at') else None
        row['sent_at'] = datetime.fromtimestamp(row['sent_at'], tz=timezone.utc).replace(tzinfo=None) if row.get('sent_at') else None
        rows.append(row)
    outbox = engine_adapter.queued_mail(profile)
    queued: dict[str, list[dict]] = {}
    for item in outbox:
        queued.setdefault(item['ref'], []).append(item)
    return {
        'profile_id': profile.id,
        'profile_name': profile.name,
        'requests': rows,
        'queued_mail': outbox,
        'to_read': snapshot.get('to_read', []),
        'verified': sorted(verified),
        'counts': _count(rows),
        'queued_by_ref': queued,
    }


def _count(rows: list[dict]) -> dict:
    counts: dict[str, int] = {}
    for row in rows:
        counts[row['status']] = counts.get(row['status'], 0) + 1
    return counts


def verify_removal(db: Session, user: User, profile: Profile, ref: str, note: str = '') -> dict:
    try:
        snapshot = engine_adapter.engine_state_for(profile)
    except engine_adapter.EngineUserError as exc:
        raise _bad(str(exc)) from None
    row = next((item for item in snapshot['requests'] if item['ref'] == ref), None)
    if not row:
        raise _bad('Request not found.', status.HTTP_404_NOT_FOUND)
    if row['status'] not in ('accepted', 'opt_out'):
        raise _bad('Only a request the broker says it removed or opted out can be marked verified. Check the live listing first.')
    existing = (
        db.query(RemovalVerification)
        .filter(RemovalVerification.profile_id == profile.id, RemovalVerification.request_ref == ref)
        .first()
    )
    if existing:
        existing.note = str(note or '')[:1000]
        existing.verified_at = utcnow()
    else:
        db.add(RemovalVerification(
            user_id=user.id, profile_id=profile.id, request_ref=ref,
            note=str(note or '')[:1000], verified_at=utcnow(),
        ))
    db.commit()
    sync_items_for_profile(db, user, profile)
    audit.record(db, user.id, 'removal.verified', profile_id=profile.id, entity_type='request', entity_id=ref,
                 summary=f"Removal independently verified for {row['broker_name']} after checking the live listing.")
    db.commit()
    return {'ref': ref, 'broker_name': row['broker_name'], 'verified': True, 'note': str(note or '')[:1000]}


def unverify_removal(db: Session, user: User, profile: Profile, ref: str) -> None:
    row = (
        db.query(RemovalVerification)
        .filter(RemovalVerification.profile_id == profile.id, RemovalVerification.request_ref == ref)
        .first()
    )
    if not row:
        raise _bad('This request is not marked verified.', status.HTTP_404_NOT_FOUND)
    db.delete(row)
    db.commit()
    sync_items_for_profile(db, user, profile)
    audit.record(db, user.id, 'removal.unverified', profile_id=profile.id, entity_type='request', entity_id=ref,
                 summary='Independent verification removed.')
    db.commit()


def run_chase(db: Session, user: User, profile: Profile) -> dict:
    try:
        result = engine_adapter.run_chase(profile)
    except engine_adapter.EngineUserError as exc:
        raise _bad(str(exc)) from None
    sync_items_for_profile(db, user, profile)
    reminders = result.get('reminders', [])
    complaints = result.get('complaints', [])
    for item in reminders:
        audit.record(db, user.id, 'followup.ready', profile_id=profile.id, entity_type='request', entity_id=item['ref'],
                     summary=f"Follow-up prepared for {item['broker']}.")
        notifications.create(
            db, user.id, 'followup',
            f"Follow-up ready: {item['broker']}",
            'Review and send the reminder from your requests page.',
            f'/requests?ref={item["ref"]}', profile_id=profile.id, dedupe_hours=24,
        )
    for item in complaints:
        audit.record(db, user.id, 'complaint.ready', profile_id=profile.id, entity_type='request', entity_id=item['ref'],
                     summary=f"Complaint route available for {item['broker']}: {item['why']}.")
        notifications.create(
            db, user.id, 'deadline',
            f"Deadline passed: {item['broker']}",
            f"Complaint route: {item['regulator']}. {item['why']}",
            f'/requests?ref={item["ref"]}', profile_id=profile.id, dedupe_hours=72,
        )
    db.commit()
    return {
        'reminders': [{'ref': item['ref'], 'broker': item['broker'], 'to': item.get('to', ''), 'form': bool(item.get('form'))} for item in reminders],
        'complaints': complaints,
    }


def send_followups(db: Session, user: User, profile: Profile) -> dict:
    account = profile.email_account
    if not account or account.status != 'connected':
        raise _bad('Assign a connected email account to this profile before sending follow-ups.')
    queued = engine_adapter.queued_mail(profile)
    if not queued:
        raise _bad('There are no follow-ups waiting to send.')
    try:
        access, password = mail_accounts.send_credentials(db, account)
    except mail_accounts.MailError as exc:
        raise _bad(str(exc)) from None
    error = None
    try:
        done = engine_adapter.send_followups(profile, account, access_token=access, smtp_password=password)
    except engine_adapter.EngineUserError as exc:
        error = exc
        done = []
    sync_items_for_profile(db, user, profile)
    # Only rows whose engine queue item disappeared were actually sent.
    remaining = {(item['ref'], item['label']) for item in engine_adapter.queued_mail(profile)}
    sent_pairs = [(item['ref'], item['label']) for item in queued if (item['ref'], item['label']) not in remaining]
    refs = _campaign_refs(db, profile.id)
    for ref, label in sent_pairs:
        item = next((q for q in queued if q['ref'] == ref and q['label'] == label), None)
        if not item:
            continue
        link = refs.get(ref, {})
        db.add(EmailMessage(
            user_id=user.id,
            profile_id=profile.id,
            campaign_id=link.get('campaign_id'),
            account_id=account.id,
            request_ref=ref,
            broker_name=item['broker_name'],
            direction='outbound',
            source='followup',
            message_id=f'followup:{ref}:{label}:{int(utcnow().timestamp())}',
            sender=account.email_address,
            recipients=[item['to']] if item['to'] else [],
            subject=item['subject'],
            body_text=item['body'],
            received_at=utcnow(),
            classification='followup_sent',
            engine_action=f'Follow-up ({label}) sent from {account.email_address}.',
        ))
        audit.record(db, user.id, 'followup.sent', profile_id=profile.id, entity_type='request', entity_id=ref,
                     summary=f"Follow-up ({label}) sent for {item['broker_name']}.")
    db.commit()
    if error is not None:
        raise _bad(str(error))
    return {'sent': [{'ref': ref, 'label': label} for ref, label in sent_pairs], 'engine_done': done}
