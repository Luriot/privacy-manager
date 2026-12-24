"""Profile management: sensitive identity data isolated per application user."""

from __future__ import annotations

import json
import re

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from fuck_data_brokers import laws

from .. import engine_adapter
from ..models import AutomationSetting, EmailAccount, Profile, User
from ..validation import valid_email
from . import audit

PHONE_RE = re.compile(r'^\+?[\d\s().-]+$')


def _bad(detail: str) -> HTTPException:
    return HTTPException(status_code=422, detail=detail)


def _clean_list(values, label: str, limit: int, max_len: int) -> list[str]:
    if values is None:
        return []
    if not isinstance(values, list):
        raise _bad(label + ' must be a list.')
    cleaned: list[str] = []
    seen: set[str] = set()
    for value in values:
        text = ' '.join(str(value or '').split())
        if not text:
            continue
        if len(text) > max_len:
            raise _bad(label + ' contains a value that is too long.')
        if text.lower() not in seen:
            seen.add(text.lower())
            cleaned.append(text)
    if len(cleaned) > limit:
        raise _bad(label + ' may contain at most ' + str(limit) + ' values.')
    return cleaned


def _emails(values, label: str, limit: int) -> list[str]:
    cleaned = _clean_list(values, label, limit, 320)
    for address in cleaned:
        if not valid_email(address):
            raise _bad(label + ' contains an invalid email address.')
    return [address.lower() for address in cleaned]


def _phones(values) -> list[str]:
    cleaned = _clean_list(values, 'Phone numbers', 10, 40)
    for phone in cleaned:
        digits = re.sub(r'\D', '', phone)
        if not PHONE_RE.fullmatch(phone) or not 7 <= len(digits) <= 15:
            raise _bad('A phone number looks invalid. Use digits, spaces, dashes or a leading +.')
    return cleaned


def _other_info(value) -> dict:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise _bad('Other information must be an object.')
    if len(value) > 20:
        raise _bad('Other information may contain at most 20 entries.')
    cleaned = {}
    for key, item in value.items():
        if not isinstance(key, str) or not key.strip() or len(key) > 80:
            raise _bad('Other information has an invalid key.')
        if not isinstance(item, str) or len(item) > 500:
            raise _bad('Other information values must be short text.')
        cleaned[key.strip()] = item.strip()
    return cleaned


def _account_for(db: Session, user: User, account_id: int | None) -> EmailAccount | None:
    if account_id is None:
        return None
    account = db.get(EmailAccount, int(account_id))
    if not account or account.user_id != user.id:
        raise _bad('The selected email account does not exist.')
    if account.status != 'connected':
        raise _bad('The selected email account is not connected. Reconnect it first.')
    return account


def serialize_profile(profile: Profile) -> dict:
    account = profile.email_account
    return {
        'id': profile.id,
        'name': profile.name,
        'primary_email': profile.primary_email,
        'extra_emails': list(profile.extra_emails or []),
        'aliases': list(profile.aliases or []),
        'phone_numbers': list(profile.phone_numbers or []),
        'jurisdiction': profile.jurisdiction,
        'country': profile.country,
        'city': profile.city,
        'region': profile.region,
        'address_line1': profile.address_line1,
        'address_line2': profile.address_line2,
        'postal_code': profile.postal_code,
        'other_info': dict(profile.other_info or {}),
        'reply_only': bool(profile.reply_only),
        'alias_domain': profile.alias_domain or '',
        'email_account_id': profile.email_account_id,
        'email_account': (
            {
                'id': account.id,
                'email_address': account.email_address,
                'provider': account.provider,
                'status': account.status,
            }
            if account
            else None
        ),
        'created_at': profile.created_at,
        'updated_at': profile.updated_at,
    }


def _apply(profile: Profile, payload: dict, db: Session, user: User) -> Profile:
    name = ' '.join(str(payload.get('name') or '').split())
    if not name or len(name) > 200:
        raise _bad('Enter the full name used in removal requests.')
    primary_email = str(payload.get('primary_email') or '').strip().lower()
    if not valid_email(primary_email):
        raise _bad('Enter a valid primary email address.')
    extra = _emails(payload.get('extra_emails') or [], 'Other email addresses', 10)
    if primary_email in extra:
        raise _bad('The primary email address must not be repeated in other email addresses.')
    jurisdiction = str(payload.get('jurisdiction') or '')
    if jurisdiction not in laws.PLACES:
        raise _bad('Choose a supported jurisdiction.')
    country = ' '.join(str(payload.get('country') or '').split())[:120]
    city = ' '.join(str(payload.get('city') or '').split())[:120]
    region = ' '.join(str(payload.get('region') or '').split())[:120]
    try:
        engine_adapter.validate_location(jurisdiction, country, region)
    except engine_adapter.EngineUserError as exc:
        raise _bad(str(exc)) from None
    account = _account_for(db, user, payload.get('email_account_id'))

    profile.name = name
    profile.primary_email = primary_email
    profile.extra_emails = extra
    profile.aliases = _clean_list(payload.get('aliases') or [], 'Known aliases', 20, 120)
    profile.phone_numbers = _phones(payload.get('phone_numbers') or [])
    profile.jurisdiction = jurisdiction
    profile.country = country
    profile.city = city
    profile.region = region
    profile.address_line1 = ' '.join(str(payload.get('address_line1') or '').split())[:200]
    profile.address_line2 = ' '.join(str(payload.get('address_line2') or '').split())[:200]
    profile.postal_code = ' '.join(str(payload.get('postal_code') or '').split())[:30]
    profile.other_info = _other_info(payload.get('other_info'))
    profile.reply_only = bool(payload.get('reply_only', False))
    alias_domain = str(payload.get('alias_domain') or '').strip().lower().lstrip('@')
    if alias_domain and (len(alias_domain) > 255 or not re.fullmatch(r'([a-z0-9-]+\.)+[a-z]{2,}', alias_domain)):
        raise _bad('That does not look like a domain, such as optout.example.com.')
    profile.alias_domain = alias_domain
    profile.email_account = account
    return profile


def create_profile(db: Session, user: User, payload: dict) -> Profile:
    profile = Profile(user_id=user.id)
    _apply(profile, payload, db, user)
    db.add(profile)
    db.commit()
    db.refresh(profile)
    audit.record(db, user.id, 'profile.created', profile_id=profile.id, entity_type='profile', entity_id=profile.id,
                 summary='Profile created.')
    db.commit()
    return profile


def import_profile_state(db: Session, user: User, payload: dict) -> dict:
    raw = payload.get('state')
    if not isinstance(raw, dict):
        raise _bad('Choose a state file exported from the Python engine.')
    try:
        if len(json.dumps(raw, separators=(',', ':'))) > 5_000_000:
            raise _bad('That state file is too large to import (maximum 5 MB).')
    except (TypeError, ValueError):
        raise _bad('The state file is not valid JSON data.') from None
    source = raw.get('profile')
    if not isinstance(source, dict):
        raise _bad('The state file has no profile. Export it from the engine first.')
    if not isinstance(raw.get('brokers'), dict) or not isinstance(raw.get('requests'), dict):
        raise _bad('The state file must contain broker and request objects.')
    email2 = source.get('email2') or ''
    extra = [part.strip() for part in str(email2).split(',') if part.strip()]
    account_id = payload.get('email_account_id')
    profile_data = {
        'name': str(source.get('name') or ''),
        'primary_email': str(source.get('email') or ''),
        'extra_emails': extra,
        'jurisdiction': str(source.get('place') or ''),
        'country': str(source.get('country') or ''),
        'city': str(source.get('city') or ''),
        'region': str(source.get('region') or ''),
        'reply_only': bool(source.get('reply_only')),
        'alias_domain': str(source.get('alias_domain') or ''),
        'email_account_id': account_id,
    }
    profile = Profile(user_id=user.id)
    _apply(profile, profile_data, db, user)
    db.add(profile)
    db.commit()
    db.refresh(profile)
    try:
        engine_adapter.import_state(profile, raw, profile.email_account)
    except engine_adapter.EngineUserError as exc:
        engine_adapter.remove_profile_dir(profile.id)
        db.delete(profile)
        db.commit()
        raise _bad(str(exc)) from None
    rewritten = 0
    try:
        rewritten = len(engine_adapter.redraft(profile, profile.email_account))
    except engine_adapter.EngineUserError:
        rewritten = 0
    audit.record(db, user.id, 'profile.imported', profile_id=profile.id, entity_type='profile', entity_id=profile.id,
                 summary=f"Imported engine state with {len(raw.get('requests') or {})} request(s) and {len(raw.get('brokers') or {})} broker(s).")
    db.commit()
    return {
        'profile': serialize_profile(profile),
        'imported': {'requests': len(raw.get('requests') or {}), 'brokers': len(raw.get('brokers') or {})},
        'rewritten': rewritten,
    }


def update_profile(db: Session, user: User, profile: Profile, payload: dict) -> Profile:
    # PATCH-style: fields absent from the payload keep their current values.
    current = serialize_profile(profile)
    # email_account_id: null is meaningful (unassign); other nulls mean "not supplied".
    merged = {**current, **{key: value for key, value in payload.items() if value is not None or key == 'email_account_id'}}
    _apply(profile, merged, db, user)
    db.commit()
    db.refresh(profile)
    audit.record(db, user.id, 'profile.updated', profile_id=profile.id, entity_type='profile', entity_id=profile.id,
                 summary='Profile details updated.')
    db.commit()
    try:
        account = profile.email_account
        rewritten = engine_adapter.redraft(profile, account if account and account.status == 'connected' else None)
    except engine_adapter.EngineUserError as problem:
        import logging

        logging.getLogger(__name__).warning('Redraft failed for profile %s (%s)', profile.id, type(problem).__name__)
        audit.record(db, user.id, 'request.redraft_failed', profile_id=profile.id, entity_type='profile', entity_id=profile.id,
                     summary='Unsent drafts could not be rewritten automatically after the profile change. Review them before sending.')
        db.commit()
        rewritten = []
    if rewritten:
        from .campaigns import sync_items_for_profile

        sync_items_for_profile(db, user, profile)
        audit.record(db, user.id, 'request.redrafted', profile_id=profile.id, entity_type='profile', entity_id=profile.id,
                     summary=f'{len(rewritten)} unsent request(s) rewritten with the new details.')
        db.commit()
    return profile


def delete_profile(db: Session, user: User, profile: Profile) -> None:
    profile_id = profile.id
    engine_adapter.remove_profile_dir(profile_id)
    db.delete(profile)
    db.commit()
    audit.record(db, user.id, 'profile.deleted', entity_type='profile', entity_id=profile_id,
                 summary='Profile and its stored request history deleted.')
    db.commit()


def ensure_automation(db: Session, user: User) -> AutomationSetting:
    setting = db.query(AutomationSetting).filter(AutomationSetting.user_id == user.id).first()
    if not setting:
        setting = AutomationSetting(user_id=user.id)
        db.add(setting)
        db.commit()
        db.refresh(setting)
    return setting
