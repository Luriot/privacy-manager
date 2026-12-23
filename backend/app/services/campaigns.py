"""Removal campaigns: preview real engine drafts, edit, send, and track progress."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .. import engine_adapter
from ..mail import accounts as mail_accounts
from ..models import (
    Campaign,
    CampaignItem,
    EmailAccount,
    EmailMessage,
    Profile,
    RemovalVerification,
    User,
    utcnow,
)
from . import audit

TERMINAL_STATES = {'accepted', 'confirmed', 'closed', 'cancelled', 'failed'}


def _bad(detail, code=status.HTTP_400_BAD_REQUEST) -> HTTPException:
    return HTTPException(status_code=code, detail=detail)


def _account_credentials(db: Session, account: EmailAccount) -> tuple[str | None, str | None]:
    try:
        return mail_accounts.send_credentials(db, account)
    except mail_accounts.MailError as exc:
        raise _bad(str(exc), status.HTTP_400_BAD_REQUEST) from None


def verified_refs(db: Session, profile_id: int) -> set[str]:
    return {row[0] for row in db.query(RemovalVerification.request_ref).filter(RemovalVerification.profile_id == profile_id)}


def sync_campaign_items(db: Session, campaign: Campaign) -> None:
    profile = campaign.profile
    if not profile:
        return
    account = campaign.email_account if campaign.email_account and campaign.email_account.status == 'connected' else None
    try:
        requests = {row['ref']: row for row in engine_adapter.list_requests(profile, account)}
    except engine_adapter.EngineUserError:
        return
    verified = verified_refs(db, profile.id)
    for item in campaign.items:
        request = requests.get(item.request_ref) if item.request_ref else None
        if not request:
            if item.request_ref and not item.sent_at and item.state not in ('cancelled', 'form_ready'):
                item.state = 'cancelled'
            continue
        if request['subject']:
            item.subject = request['subject']
        if request['body']:
            item.body = request['body']
        state = request['status']
        if state == 'accepted' and item.request_ref in verified:
            state = 'confirmed'
        item.state = state
        if request['sent_at']:
            item.sent_at = datetime.fromtimestamp(request['sent_at'], tz=timezone.utc).replace(tzinfo=None)
    if campaign.status != 'cancelled':
        states = {item.state for item in campaign.items}
        if campaign.items and all(item.sent_at for item in campaign.items) and states <= {'accepted', 'confirmed', 'closed'}:
            campaign.status = 'completed'
        elif any(item.sent_at for item in campaign.items):
            campaign.status = 'active'
    campaign.updated_at = utcnow()
    db.flush()


def serialize_item(db: Session, item: CampaignItem, requests: dict, verified: set[str]) -> dict:
    request = requests.get(item.request_ref) if item.request_ref else None
    state = item.state
    if state == 'accepted' and item.request_ref in verified:
        state = 'confirmed'
    return {
        'id': item.id,
        'campaign_id': item.campaign_id,
        'broker_key': item.broker_key,
        'broker_name': item.broker_name,
        'request_ref': item.request_ref,
        'channel': item.channel,
        'subject': item.subject,
        'body': item.body,
        'state': state,
        'reason': item.reason,
        'sent_at': item.sent_at,
        'created_at': item.created_at,
        'updated_at': item.updated_at,
        'display_state': request['display_state'] if request else '',
        'due_at': datetime.fromtimestamp(request['due_at'], tz=timezone.utc).replace(tzinfo=None) if request and request.get('due_at') else None,
        'pending_followups': request['pending_followups'] if request else [],
        'broker_email': request['broker_email'] if request else '',
        'broker_website': request['broker_website'] if request else '',
        'broker_rights_url': request['broker_rights_url'] if request else '',
        'answers': request['answers'] if request else [],
        'log': request['log'] if request else [],
        'verified': item.request_ref in verified if item.request_ref else False,
        'can_edit': bool(item.request_ref and not item.sent_at and item.state in ('generated', 'form_ready', 'draft')),
        'can_send': bool(item.channel == 'email' and item.request_ref and not item.sent_at and item.state in ('generated', 'draft')),
        'can_mark_submitted': bool(item.channel == 'form' and item.request_ref and not item.sent_at and item.state == 'form_ready'),
    }


def serialize_campaign(db: Session, campaign: Campaign, *, sync: bool = True, include_items: bool = True) -> dict:
    if sync:
        sync_campaign_items(db, campaign)
        db.commit()
        db.refresh(campaign)
    profile = campaign.profile
    account = campaign.email_account
    requests: dict[str, dict] = {}
    if include_items and profile:
        try:
            requests = {
                row['ref']: row
                for row in engine_adapter.list_requests(profile, account if account and account.status == 'connected' else None)
            }
        except engine_adapter.EngineUserError:
            requests = {}
    verified = verified_refs(db, profile.id) if profile else set()
    items = [serialize_item(db, item, requests, verified) for item in campaign.items] if include_items else []
    counts: dict[str, int] = {}
    for item in campaign.items:
        state = 'confirmed' if item.request_ref in verified and item.state == 'accepted' else item.state
        counts[state] = counts.get(state, 0) + 1
    return {
        'id': campaign.id,
        'name': campaign.name,
        'status': campaign.status,
        'profile_id': campaign.profile_id,
        'profile_name': profile.name if profile else '',
        'email_account_id': campaign.email_account_id,
        'email_address': campaign.email_address or (account.email_address if account else ''),
        'created_at': campaign.created_at,
        'updated_at': campaign.updated_at,
        'sent_at': campaign.sent_at,
        'counts': counts,
        'item_count': len(campaign.items),
        'items': items,
    }


def create_campaign(db: Session, user: User, profile: Profile, account: EmailAccount, name: str, keys: list[str]) -> dict:
    name = ' '.join(str(name or '').split())
    if not name:
        name = 'Removal campaign'
    if len(name) > 160:
        raise _bad('Campaign name is too long.', status.HTTP_422_UNPROCESSABLE_ENTITY)
    keys = [str(key) for key in dict.fromkeys(keys or []) if key]
    if not keys:
        raise _bad('Select at least one broker.', status.HTTP_422_UNPROCESSABLE_ENTITY)
    if len(keys) > 500:
        raise _bad('Select at most 500 brokers per campaign.', status.HTTP_422_UNPROCESSABLE_ENTITY)
    if account.user_id != user.id or account.status != 'connected':
        raise _bad('Choose a connected email account.')
    results = engine_adapter.preview(profile, account, keys)
    generated = [row for row in results if row.get('ok')]
    skipped = [
        {'broker_key': row['broker_key'], 'broker_name': row['broker_name'], 'reason': row.get('reason', 'Not eligible.'),
         'ref': row.get('ref', '')}
        for row in results if not row.get('ok')
    ]
    if not generated:
        raise _bad({'message': 'No requests could be generated for the selected brokers.', 'skipped': skipped})
    campaign = Campaign(
        user_id=user.id,
        profile_id=profile.id,
        email_account_id=account.id,
        email_address=account.email_address,
        name=name,
        status='draft',
    )
    db.add(campaign)
    db.flush()
    for row in generated:
        db.add(CampaignItem(
            campaign_id=campaign.id,
            broker_key=row['broker_key'],
            broker_name=row['broker_name'],
            request_ref=row['ref'],
            channel=row['channel'],
            subject=row['subject'],
            body=row['body'],
            state=row['state'],
        ))
        audit.record(db, user.id, 'request.generated', profile_id=profile.id, entity_type='request', entity_id=row['ref'],
                     summary=f"Generated {row['channel']} request for {row['broker_name']}.")
    db.commit()
    db.refresh(campaign)
    audit.record(db, user.id, 'campaign.created', profile_id=profile.id, entity_type='campaign', entity_id=campaign.id,
                 summary=f"Campaign '{name}' created with {len(generated)} request(s).")
    db.commit()
    payload = serialize_campaign(db, campaign)
    payload['skipped'] = skipped
    return payload


def list_campaigns(db: Session, user: User) -> list[dict]:
    campaigns = db.query(Campaign).filter(Campaign.user_id == user.id).order_by(Campaign.created_at.desc()).all()
    verified_by_profile: dict[int, set[str]] = {}
    rows = []
    for campaign in campaigns:
        verified = verified_by_profile.setdefault(campaign.profile_id, verified_refs(db, campaign.profile_id))
        counts: dict[str, int] = {}
        for item in campaign.items:
            state = 'confirmed' if item.request_ref in verified and item.state == 'accepted' else item.state
            counts[state] = counts.get(state, 0) + 1
        rows.append({
            'id': campaign.id,
            'name': campaign.name,
            'status': campaign.status,
            'profile_id': campaign.profile_id,
            'profile_name': campaign.profile.name if campaign.profile else '',
            'email_account_id': campaign.email_account_id,
            'email_address': campaign.email_address,
            'created_at': campaign.created_at,
            'updated_at': campaign.updated_at,
            'sent_at': campaign.sent_at,
            'item_count': len(campaign.items),
            'counts': counts,
        })
    return rows


def get_campaign(db: Session, campaign: Campaign) -> dict:
    return serialize_campaign(db, campaign)


def update_item(db: Session, user: User, campaign: Campaign, item: CampaignItem, subject: str | None, body: str | None) -> dict:
    if item.campaign_id != campaign.id:
        raise _bad('Request not found in this campaign.', status.HTTP_404_NOT_FOUND)
    if not item.request_ref or item.sent_at or item.state not in ('generated', 'form_ready', 'draft'):
        raise _bad('This request can no longer be edited.')
    profile = campaign.profile
    try:
        updated = engine_adapter.edit_request(
            profile,
            item.request_ref,
            subject if subject is not None else item.subject,
            body if body is not None else item.body,
        )
    except engine_adapter.EngineUserError as exc:
        raise _bad(str(exc)) from None
    item.subject = updated.get('subject', item.subject)
    item.body = updated.get('body', item.body)
    item.updated_at = utcnow()
    db.commit()
    audit.record(db, user.id, 'request.modified', profile_id=profile.id, entity_type='request', entity_id=item.request_ref,
                 summary=f'Request for {item.broker_name} edited before sending.')
    db.commit()
    return get_campaign(db, campaign)


def remove_item(db: Session, user: User, campaign: Campaign, item: CampaignItem) -> dict:
    if item.sent_at or item.state not in ('generated', 'form_ready', 'draft', 'cancelled') or item.campaign_id != campaign.id:
        raise _bad('Only an unsent draft can be removed.', status.HTTP_409_CONFLICT)
    if item.request_ref and item.state != 'cancelled':
        engine_adapter.discard_drafts(campaign.profile, [item.request_ref])
    broker_name = item.broker_name
    ref = item.request_ref
    db.delete(item)
    db.commit()
    audit.record(db, user.id, 'request.removed', profile_id=campaign.profile_id, entity_type='request', entity_id=ref or '',
                 summary=f'Unsent request for {broker_name} removed from campaign.')
    db.commit()
    db.refresh(campaign)
    return get_campaign(db, campaign)


def _record_outbound_messages(db: Session, user: User, campaign: Campaign, account: EmailAccount) -> None:
    """Store sanitized copies of what actually went out, without duplicating rows."""
    recipients: dict[str, str] = {}
    try:
        recipients = {
            row['ref']: row.get('broker_email', '')
            for row in engine_adapter.list_requests(campaign.profile, account if account.status == 'connected' else None)
        }
    except engine_adapter.EngineUserError:
        recipients = {}
    for item in campaign.items:
        if not item.sent_at or not item.request_ref or item.channel != 'email':
            continue
        exists = (
            db.query(EmailMessage)
            .filter(
                EmailMessage.user_id == user.id,
                EmailMessage.request_ref == item.request_ref,
                EmailMessage.direction == 'outbound',
                EmailMessage.campaign_id == campaign.id,
            )
            .first()
        )
        if exists:
            continue
        db.add(EmailMessage(
            user_id=user.id,
            profile_id=campaign.profile_id,
            campaign_id=campaign.id,
            account_id=account.id,
            request_ref=item.request_ref,
            broker_key=item.broker_key,
            broker_name=item.broker_name,
            direction='outbound',
            source='campaign',
            message_id=f'outbound:{item.request_ref}:{int(item.sent_at.timestamp())}',
            sender=account.email_address,
            recipients=[recipients[item.request_ref]] if recipients.get(item.request_ref) else [],
            subject=item.subject,
            body_text=item.body,
            received_at=item.sent_at,
            classification='sent',
            engine_action=f'Sent from {account.email_address} to the broker.',
        ))


def _finish_campaign_after_send(db: Session, user: User, campaign: Campaign, account: EmailAccount) -> None:
    sync_campaign_items(db, campaign)
    db.commit()
    db.refresh(campaign)
    _record_outbound_messages(db, user, campaign, account)
    if campaign.sent_at is None and any(item.sent_at for item in campaign.items):
        campaign.sent_at = utcnow()
    db.commit()


def send_campaign(db: Session, user: User, campaign: Campaign, item_ids: list[int] | None = None) -> dict:
    if campaign.status not in ('draft', 'active'):
        raise _bad('This campaign cannot be sent in its current state.', status.HTTP_409_CONFLICT)
    profile = campaign.profile
    account = campaign.email_account
    if not account or account.status != 'connected':
        raise _bad('This campaign has no connected email account. Assign one and try again.')
    selected = campaign.items
    if item_ids is not None:
        wanted = {int(value) for value in item_ids}
        selected = [item for item in campaign.items if item.id in wanted]
    email_items = [item for item in selected if item.channel == 'email' and item.request_ref and not item.sent_at and item.state in ('generated', 'draft')]
    if not email_items:
        raise _bad('There are no unsent email requests in this campaign.')
    refs = [item.request_ref for item in email_items]
    access, password = _account_credentials(db, account)
    error: engine_adapter.EngineUserError | None = None
    try:
        engine_adapter.send_first_requests(profile, account, refs, access_token=access, smtp_password=password)
    except engine_adapter.EngineUserError as exc:
        error = exc
    _finish_campaign_after_send(db, user, campaign, account)
    if error is not None:
        raise _bad(str(error))
    audit.record(db, user.id, 'campaign.sent', profile_id=profile.id, entity_type='campaign', entity_id=campaign.id,
                 summary=f"Send attempted for {len(refs)} request(s) in campaign '{campaign.name}'.")
    for item in email_items:
        fresh = db.get(CampaignItem, item.id)
        if fresh and fresh.sent_at:
            audit.record(db, user.id, 'email.sent', profile_id=profile.id, entity_type='request', entity_id=item.request_ref,
                         summary=f'Email sent for {item.broker_name}. A sent email is not a removal.')
    db.commit()
    return get_campaign(db, campaign)


def mark_forms_submitted(db: Session, user: User, campaign: Campaign, item_ids: list[int]) -> dict:
    selected = [item for item in campaign.items if item.id in set(item_ids)]
    refs = [item.request_ref for item in selected if item.channel == 'form' and item.request_ref and not item.sent_at and item.state == 'form_ready']
    if not refs:
        raise _bad('No pending form sheets match this selection.')
    try:
        engine_adapter.mark_forms_submitted(campaign.profile, refs)
    except engine_adapter.EngineUserError as exc:
        raise _bad(str(exc)) from None
    sync_campaign_items(db, campaign)
    db.commit()
    for item in selected:
        if item.request_ref in refs:
            audit.record(db, user.id, 'form.submitted', profile_id=campaign.profile_id, entity_type='request',
                         entity_id=item.request_ref, summary=f'Form submission recorded for {item.broker_name}.')
    db.commit()
    return get_campaign(db, campaign)


def cancel_campaign(db: Session, user: User, campaign: Campaign) -> dict:
    if campaign.status == 'cancelled':
        return get_campaign(db, campaign)
    unsent_refs = [item.request_ref for item in campaign.items if item.request_ref and not item.sent_at and item.state in ('generated', 'form_ready', 'draft')]
    if unsent_refs:
        engine_adapter.discard_drafts(campaign.profile, unsent_refs)
    for item in campaign.items:
        if not item.sent_at and item.state in ('generated', 'form_ready', 'draft'):
            item.state = 'cancelled'
    if not any(item.sent_at for item in campaign.items):
        campaign.status = 'cancelled'
    campaign.updated_at = utcnow()
    db.commit()
    audit.record(db, user.id, 'campaign.cancelled', profile_id=campaign.profile_id, entity_type='campaign', entity_id=campaign.id,
                 summary=f"Campaign '{campaign.name}' cancelled; {len(unsent_refs)} unsent draft(s) removed.")
    db.commit()
    return get_campaign(db, campaign)


def delete_campaign(db: Session, user: User, campaign: Campaign) -> None:
    if any(item.sent_at for item in campaign.items):
        raise _bad('A campaign with sent requests is part of your history and cannot be deleted. Cancel remaining drafts instead.', status.HTTP_409_CONFLICT)
    refs = [item.request_ref for item in campaign.items if item.request_ref and item.state in ('generated', 'form_ready', 'draft')]
    if refs:
        engine_adapter.discard_drafts(campaign.profile, refs)
    name = campaign.name
    campaign_id = campaign.id
    profile_id = campaign.profile_id
    db.delete(campaign)
    db.commit()
    audit.record(db, user.id, 'campaign.deleted', profile_id=profile_id, entity_type='campaign', entity_id=campaign_id,
                 summary=f"Empty campaign '{name}' deleted.")
    db.commit()


def sync_items_for_profile(db: Session, user: User, profile: Profile) -> None:
    campaigns = db.query(Campaign).filter(Campaign.user_id == user.id, Campaign.profile_id == profile.id).all()
    for campaign in campaigns:
        sync_campaign_items(db, campaign)
    db.commit()
