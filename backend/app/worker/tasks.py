"""Background jobs: periodic inbox synchronization, follow-up generation and optional auto-send."""

from __future__ import annotations

import logging
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy.orm import Session

from ..database import get_sessionmaker
from ..models import AutomationSetting, EmailAccount, OAuthState, Profile, SessionToken, User, utcnow
from .. import engine_adapter
from ..services import inbox as inbox_service
from ..services import requests as request_service
from .celery_app import celery

log = logging.getLogger('privacy_manager.worker')


def _users_with_settings(db: Session) -> list[tuple[User, AutomationSetting]]:
    """Every user gets the defaults even if they never opened the settings page."""
    rows = []
    for user in db.query(User).all():
        setting = db.query(AutomationSetting).filter(AutomationSetting.user_id == user.id).first()
        if setting is None:
            setting = AutomationSetting(user_id=user.id)
            db.add(setting)
            db.commit()
            db.refresh(setting)
        rows.append((user, setting))
    return rows


def run_mailbox_sync(db: Session) -> dict:
    summary = {'accounts': 0, 'synced': 0, 'messages': 0, 'errors': 0}
    for user, automation in _users_with_settings(db):
        if not automation.inbox_sync_enabled:
            continue
        accounts = db.query(EmailAccount).filter(EmailAccount.user_id == user.id, EmailAccount.status == 'connected').all()
        for account in accounts:
            if not inbox_service.profiles_for_account(db, user, account):
                continue
            summary['accounts'] += 1
            if account.last_sync_at and account.last_sync_at > utcnow() - timedelta(minutes=max(1, automation.sync_interval_minutes)):
                continue
            try:
                result = inbox_service.sync_account(db, user, account)
                summary['synced'] += 1
                summary['messages'] += int(result.get('new_messages', 0))
            except HTTPException as exc:
                db.rollback()
                summary['errors'] += 1
                log.warning('Mailbox sync failed for account %s (HTTP %s)', account.id, exc.status_code)
            except Exception as exc:  # noqa: BLE001 - one mailbox must not stop the rest
                db.rollback()
                summary['errors'] += 1
                log.warning('Mailbox sync failed for account %s: %s', account.id, type(exc).__name__)
    db.commit()
    return summary


def run_followups(db: Session) -> dict:
    summary = {'profiles': 0, 'reminders': 0, 'complaints': 0, 'auto_sent': 0, 'errors': 0}
    for user, automation in _users_with_settings(db):
        if not automation.followups_enabled:
            continue
        profiles = db.query(Profile).filter(Profile.user_id == user.id).all()
        for profile in profiles:
            summary['profiles'] += 1
            try:
                result = request_service.run_chase(db, user, profile)
                summary['reminders'] += len(result.get('reminders', []))
                summary['complaints'] += len(result.get('complaints', []))
            except HTTPException as exc:
                db.rollback()
                summary['errors'] += 1
                log.warning('Follow-up run failed for profile %s (HTTP %s)', profile.id, exc.status_code)
                continue
            except Exception as exc:  # noqa: BLE001
                db.rollback()
                summary['errors'] += 1
                log.warning('Follow-up run failed for profile %s: %s', profile.id, type(exc).__name__)
                continue
            if automation.auto_send_followups:
                account = profile.email_account
                if not account or account.status != 'connected':
                    continue
                try:
                    if not engine_adapter.queued_mail(profile):
                        continue
                except engine_adapter.EngineUserError:
                    continue
                try:
                    sent = request_service.send_followups(db, user, profile)
                    summary['auto_sent'] += len(sent.get('sent', []))
                except HTTPException as exc:
                    db.rollback()
                    summary['errors'] += 1
                    log.warning('Auto-send failed for profile %s (HTTP %s)', profile.id, exc.status_code)
                except Exception as exc:  # noqa: BLE001
                    db.rollback()
                    summary['errors'] += 1
                    log.warning('Auto-send failed for profile %s: %s', profile.id, type(exc).__name__)
    db.commit()
    return summary


def run_cleanup(db: Session) -> dict:
    now = utcnow()
    sessions = db.query(SessionToken).filter(SessionToken.expires_at <= now).delete(synchronize_session=False)
    states = db.query(OAuthState).filter(OAuthState.expires_at <= now).delete(synchronize_session=False)
    db.commit()
    return {'sessions': sessions, 'oauth_states': states}


def _with_session(function):
    session = get_sessionmaker()()
    try:
        return function(session)
    finally:
        session.close()


@celery.task(name='app.worker.tasks.sync_mailboxes')
def sync_mailboxes() -> dict:
    return _with_session(run_mailbox_sync)


@celery.task(name='app.worker.tasks.process_followups')
def process_followups() -> dict:
    return _with_session(run_followups)


@celery.task(name='app.worker.tasks.cleanup_sessions')
def cleanup_sessions() -> dict:
    return _with_session(run_cleanup)
