"""Mailbox synchronization, reply classification and conversation history."""

from __future__ import annotations

import logging
import secrets
from datetime import datetime

from fastapi import HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from .. import engine_adapter
from ..mail import accounts as mail_accounts
from ..models import (
    Campaign,
    CampaignItem,
    EmailAccount,
    EmailMessage,
    Profile,
    User,
    utcnow,
)
from . import audit, notifications
from .campaigns import sync_items_for_profile

log = logging.getLogger(__name__)

ATTENTION_KINDS = {
    'unconfirmed', 'stranger', 'unreadable', 'unclear',
    'wants_id', 'wants_details', 'use_form', 'click_link', 'refused',
}


def _bad(detail: str, code=status.HTTP_400_BAD_REQUEST) -> HTTPException:
    return HTTPException(status_code=code, detail=detail)


def list_messages(
    db: Session,
    user: User,
    *,
    q: str = '',
    classification: str = '',
    profile_id: int | None = None,
    account_id: int | None = None,
    attention: bool | None = None,
    direction: str = '',
    page: int = 1,
    page_size: int = 50,
) -> dict:
    query = db.query(EmailMessage).filter(EmailMessage.user_id == user.id)
    if q:
        pattern = f'%{q.strip()}%'
        query = query.filter(or_(
            EmailMessage.subject.ilike(pattern),
            EmailMessage.body_text.ilike(pattern),
            EmailMessage.broker_name.ilike(pattern),
            EmailMessage.sender.ilike(pattern),
            EmailMessage.request_ref.ilike(pattern),
        ))
    if classification:
        query = query.filter(EmailMessage.classification == classification)
    if profile_id is not None:
        query = query.filter(EmailMessage.profile_id == profile_id)
    if account_id is not None:
        query = query.filter(EmailMessage.account_id == account_id)
    if attention is not None:
        query = query.filter(EmailMessage.needs_attention.is_(attention))
    if direction:
        query = query.filter(EmailMessage.direction == direction)
    total = query.count()
    page_size = max(1, min(100, int(page_size or 50)))
    pages = max(1, -(-total // page_size))
    page = max(1, min(int(page or 1), pages))
    rows = (
        query.order_by(EmailMessage.received_at.desc().nullslast(), EmailMessage.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return {
        'total': total,
        'page': page,
        'pages': pages,
        'page_size': page_size,
        'items': [serialize_message(row) for row in rows],
    }


def serialize_message(row: EmailMessage, *, include_body: bool = True) -> dict:
    return {
        'id': row.id,
        'profile_id': row.profile_id,
        'campaign_id': row.campaign_id,
        'account_id': row.account_id,
        'request_ref': row.request_ref,
        'broker_key': row.broker_key,
        'broker_name': row.broker_name,
        'direction': row.direction,
        'source': row.source,
        'message_id': row.message_id,
        'sender': row.sender,
        'recipients': list(row.recipients or []),
        'subject': row.subject,
        'body_text': row.body_text if include_body else '',
        'received_at': row.received_at,
        'classification': row.classification,
        'engine_action': row.engine_action,
        'needs_attention': bool(row.needs_attention),
        'handled_at': row.handled_at,
        'created_at': row.created_at,
    }


def get_message(db: Session, user: User, message_id: int) -> EmailMessage:
    row = db.get(EmailMessage, message_id)
    if not row or row.user_id != user.id:
        raise _bad('Message not found.', status.HTTP_404_NOT_FOUND)
    return row


def mark_handled(db: Session, user: User, row: EmailMessage) -> dict:
    row.needs_attention = False
    row.handled_at = utcnow()
    db.commit()
    audit.record(db, user.id, 'reply.reviewed', profile_id=row.profile_id, entity_type='message', entity_id=row.id,
                 summary='Reply marked as reviewed.')
    db.commit()
    return serialize_message(row)


def _campaign_index(db: Session, profile_id: int) -> dict[str, dict]:
    rows = (
        db.query(CampaignItem, Campaign)
        .join(Campaign, CampaignItem.campaign_id == Campaign.id)
        .filter(Campaign.profile_id == profile_id, CampaignItem.request_ref.isnot(None))
        .all()
    )
    index: dict[str, dict] = {}
    for item, campaign in rows:
        index[item.request_ref] = {
            'campaign_id': campaign.id,
            'broker_key': item.broker_key,
            'broker_name': item.broker_name,
        }
    return index


def _record_account_error(db: Session, account: EmailAccount, message: str) -> None:
    account.status = 'error'
    account.last_error = message[:500]
    account.updated_at = utcnow()
    db.commit()


def _sync_profile_account(db: Session, user: User, profile: Profile, account: EmailAccount) -> list[EmailMessage]:
    """Read the account's relevant mail and let the engine classify each message."""
    try:
        access, imap_password = mail_accounts.read_credentials(db, account)
    except mail_accounts.MailError as exc:
        _record_account_error(db, account, str(exc))
        raise
    index = _campaign_index(db, profile.id)
    created: list[EmailMessage] = []
    seen_ids: set[str] = set()

    def on_message(found: dict, raw: bytes) -> None:
        parsed = engine_adapter.parse_message(raw)
        message_id = parsed['message_id']
        if message_id in seen_ids:
            return
        seen_ids.add(message_id)
        existing = (
            db.query(EmailMessage)
            .filter(EmailMessage.account_id == account.id, EmailMessage.message_id == message_id)
            .first()
        )
        if existing:
            return
        ref = found.get('ref') or ''
        link = index.get(ref, {})
        kind = found.get('kind', '')
        row = EmailMessage(
            user_id=user.id,
            profile_id=profile.id,
            campaign_id=link.get('campaign_id'),
            account_id=account.id,
            request_ref=ref or None,
            broker_key=link.get('broker_key'),
            broker_name=found.get('broker') or link.get('broker_name') or '',
            direction='inbound',
            source='mailbox',
            message_id=message_id,
            thread_id=parsed['thread_id'],
            sender=parsed['sender'],
            recipients=parsed['recipients'],
            subject=parsed['subject'],
            body_text=parsed['body_text'],
            received_at=parsed['received_at'] or utcnow(),
            classification=kind[:40],
            engine_action=str(found.get('meaning') or '')[:2000],
            needs_attention=kind in ATTENTION_KINDS,
        )
        db.add(row)
        db.flush()
        created.append(row)

    try:
        engine_adapter.sync_mailbox(
            profile,
            account,
            access_token=access,
            imap_password=imap_password,
            on_message=on_message,
        )
    except engine_adapter.EngineUserError as exc:
        db.commit()
        _record_account_error(db, account, str(exc))
        raise _bad(str(exc))
    except mail_accounts.MailError as exc:
        _record_account_error(db, account, str(exc))
        raise _bad(str(exc)) from None

    account.last_sync_at = utcnow()
    account.last_error = ''
    account.status = 'connected'
    db.commit()
    sync_items_for_profile(db, user, profile)
    for row in created:
        audit.record(db, user.id, 'email.received', profile_id=profile.id, entity_type='message', entity_id=row.id,
                     summary=f"Reply received for {row.broker_name or 'a request'} (read as {row.classification})."
                     + (' Needs attention.' if row.needs_attention else ''))
        if row.needs_attention:
            notifications.create(
                db, user.id, 'attention',
                f"Reply needs attention: {row.broker_name or 'broker'}",
                row.engine_action[:1000] if row.engine_action else 'Open the inbox to review this response.',
                f'/inbox?message={row.id}',
                profile_id=profile.id,
            )
    db.commit()
    return created


def profiles_for_account(db: Session, user: User, account: EmailAccount) -> list[Profile]:
    assigned = db.query(Profile).filter(Profile.user_id == user.id, Profile.email_account_id == account.id).all()
    via_campaign = (
        db.query(Profile)
        .join(Campaign, Campaign.profile_id == Profile.id)
        .filter(Profile.user_id == user.id, Campaign.email_account_id == account.id)
        .all()
    )
    seen: set[int] = set()
    result = []
    for profile in [*assigned, *via_campaign]:
        if profile.id not in seen:
            seen.add(profile.id)
            result.append(profile)
    return result


def sync_account(db: Session, user: User, account: EmailAccount) -> dict:
    if account.status == 'revoked' or not account.credentials_encrypted:
        raise _bad('This email account is not connected.')
    profiles = profiles_for_account(db, user, account)
    if not profiles:
        raise _bad('Assign this email account to a profile or campaign before syncing.')
    created = []
    errors = []
    for profile in profiles:
        try:
            created += _sync_profile_account(db, user, profile, account)
        except HTTPException as exc:
            errors.append({'profile_id': profile.id, 'error': str(exc.detail)})
        except mail_accounts.MailError as exc:
            errors.append({'profile_id': profile.id, 'error': str(exc)})
    if errors and not created:
        raise _bad(errors[0]['error'])
    return {
        'account_id': account.id,
        'last_sync_at': account.last_sync_at,
        'new_messages': len(created),
        'messages': [serialize_message(row) for row in created],
        'errors': errors,
    }


def record_manual_reply(db: Session, user: User, profile: Profile, ref: str, text: str, automatic: bool = False) -> dict:
    text = str(text or '').strip()
    if not text:
        raise _bad('Paste the reply text.', status.HTTP_422_UNPROCESSABLE_ENTITY)
    if len(text) > 100_000:
        raise _bad('That reply is too long.')
    try:
        result = engine_adapter.paste_reply(profile, ref, text, automatic=automatic)
    except engine_adapter.EngineUserError as exc:
        raise _bad(str(exc)) from None
    index = _campaign_index(db, profile.id)
    link = index.get(ref, {})
    kind = result.get('kind', '')
    row = EmailMessage(
        user_id=user.id,
        profile_id=profile.id,
        campaign_id=link.get('campaign_id'),
        account_id=None,
        request_ref=ref,
        broker_key=link.get('broker_key'),
        broker_name=result.get('broker') or link.get('broker_name') or '',
        direction='inbound',
        source='manual',
        message_id='manual:' + secrets.token_hex(16),
        sender='',
        recipients=[],
        subject='Pasted reply',
        body_text=text[:200_000],
        received_at=utcnow(),
        classification=kind[:40],
        engine_action=str(result.get('meaning') or '')[:2000],
        needs_attention=kind in ATTENTION_KINDS,
    )
    db.add(row)
    db.commit()
    sync_items_for_profile(db, user, profile)
    audit.record(db, user.id, 'reply.pasted', profile_id=profile.id, entity_type='request', entity_id=ref,
                 summary=f"Reply pasted for {result.get('broker', '')} and read as {kind}.")
    if row.needs_attention:
        notifications.create(
            db, user.id, 'attention', f"Reply needs attention: {row.broker_name or 'broker'}",
            row.engine_action[:1000], f'/inbox?message={row.id}', profile_id=profile.id,
        )
    db.commit()
    return {
        'result': {key: value for key, value in result.items() if key != 'answer'},
        'message': serialize_message(row),
    }
