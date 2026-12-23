"""Account data export and complete deletion."""

from __future__ import annotations

import json
from datetime import datetime

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .. import engine_adapter
from ..mail import accounts as mail_accounts
from ..models import (
    AuditLog,
    AutomationSetting,
    Campaign,
    CampaignItem,
    EmailAccount,
    EmailMessage,
    Notification,
    OAuthState,
    Profile,
    RemovalVerification,
    SessionToken,
    User,
    utcnow,
)
from ..security import verify_password
from . import audit
from .campaigns import serialize_campaign
from .inbox import serialize_message
from .profiles import serialize_profile


def _safe_datetime(value):
    return value.isoformat() if isinstance(value, datetime) else value


def export_data(db: Session, user: User) -> dict:
    profiles = db.query(Profile).filter(Profile.user_id == user.id).all()
    accounts = db.query(EmailAccount).filter(EmailAccount.user_id == user.id).all()
    campaigns = db.query(Campaign).filter(Campaign.user_id == user.id).all()
    messages = db.query(EmailMessage).filter(EmailMessage.user_id == user.id).order_by(EmailMessage.id).all()
    verifications = db.query(RemovalVerification).filter(RemovalVerification.user_id == user.id).all()
    logs = db.query(AuditLog).filter(AuditLog.user_id == user.id).order_by(AuditLog.id).all()
    automation = db.query(AutomationSetting).filter(AutomationSetting.user_id == user.id).first()
    engine_requests = {}
    for profile in profiles:
        try:
            engine_requests[str(profile.id)] = engine_adapter.engine_state_for(profile)
        except engine_adapter.EngineUserError:
            engine_requests[str(profile.id)] = None
    return {
        'exported_at': utcnow().isoformat() + 'Z',
        'user': {'email': user.email, 'display_name': user.display_name, 'created_at': _safe_datetime(user.created_at)},
        'profiles': [serialize_profile(profile) for profile in profiles],
        'email_accounts': [
            {
                'id': account.id,
                'provider': account.provider,
                'email_address': account.email_address,
                'display_name': account.display_name,
                'status': account.status,
                'scopes': account.scopes,
                'last_sync_at': _safe_datetime(account.last_sync_at),
                'created_at': _safe_datetime(account.created_at),
            }
            for account in accounts
        ],
        'campaigns': [serialize_campaign(db, campaign, sync=False) for campaign in campaigns],
        'requests': engine_requests,
        'messages': [serialize_message(row) for row in messages],
        'verifications': [
            {'profile_id': row.profile_id, 'request_ref': row.request_ref, 'note': row.note, 'verified_at': _safe_datetime(row.verified_at)}
            for row in verifications
        ],
        'audit_logs': [
            {
                'id': row.id,
                'action': row.action,
                'profile_id': row.profile_id,
                'summary': row.summary,
                'details': row.details,
                'created_at': _safe_datetime(row.created_at),
            }
            for row in logs
        ],
        'automation': (
            {
                'inbox_sync_enabled': automation.inbox_sync_enabled,
                'sync_interval_minutes': automation.sync_interval_minutes,
                'followups_enabled': automation.followups_enabled,
                'auto_send_followups': automation.auto_send_followups,
                'notifications_enabled': automation.notifications_enabled,
            }
            if automation
            else None
        ),
        'notes': 'This export contains personal information and email contents. Store it privately. Credentials and tokens are never included.',
    }


def delete_account(db: Session, user: User, password: str, confirm_text: str) -> None:
    if confirm_text.strip().upper() != 'DELETE':
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail='Type DELETE to confirm.')
    if not verify_password(user.password_hash, password or ''):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Password is incorrect.')
    profiles = db.query(Profile).filter(Profile.user_id == user.id).all()
    profiles_info = [(profile.id, profile.name) for profile in profiles]
    accounts = db.query(EmailAccount).filter(EmailAccount.user_id == user.id).all()
    for account in accounts:
        try:
            mail_accounts.revoke_remote(account)
        except Exception:  # revoking is best effort; local deletion always proceeds
            pass
    # Engine folders contain every letter, reply and request record for the profile.
    for profile_id, _name in profiles_info:
        engine_adapter.remove_profile_dir(profile_id)

    # Explicit deletes work identically on SQLite and PostgreSQL, even without FK cascades.
    db.query(EmailMessage).filter(EmailMessage.user_id == user.id).delete(synchronize_session=False)
    db.query(RemovalVerification).filter(RemovalVerification.user_id == user.id).delete(synchronize_session=False)
    campaign_ids = [row[0] for row in db.query(Campaign.id).filter(Campaign.user_id == user.id).all()]
    if campaign_ids:
        db.query(CampaignItem).filter(CampaignItem.campaign_id.in_(campaign_ids)).delete(synchronize_session=False)
    db.query(Campaign).filter(Campaign.user_id == user.id).delete(synchronize_session=False)
    db.query(Notification).filter(Notification.user_id == user.id).delete(synchronize_session=False)
    db.query(AuditLog).filter(AuditLog.user_id == user.id).delete(synchronize_session=False)
    db.query(OAuthState).filter(OAuthState.user_id == user.id).delete(synchronize_session=False)
    db.query(SessionToken).filter(SessionToken.user_id == user.id).delete(synchronize_session=False)
    db.query(AutomationSetting).filter(AutomationSetting.user_id == user.id).delete(synchronize_session=False)
    db.query(EmailAccount).filter(EmailAccount.user_id == user.id).delete(synchronize_session=False)
    db.query(Profile).filter(Profile.user_id == user.id).delete(synchronize_session=False)
    db.delete(user)
    db.commit()
