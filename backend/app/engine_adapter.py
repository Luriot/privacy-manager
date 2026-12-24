"""Bridge between the web application and the original Python engine.

The engine keeps one JSON state file per profile. Each application profile gets its own
FDB_HOME below DATA_DIR/profiles, so two profiles never share brokers, requests or secrets.

The engine was written for a single interactive profile. This adapter:
  * builds an engine profile from an application Profile and an optional EmailAccount;
  * loads the bundled broker catalog offline (no registry download at web runtime);
  * serializes engine calls with a process lock plus the engine's own file lock;
  * supplies OAuth access tokens / SMTP passwords through the environment variables the
    engine already supports, so no secret is ever written to mail.json.
"""

from __future__ import annotations

import contextlib
import copy
import email
import email.policy
import html
import json
import logging
import os
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Iterator

from fuck_data_brokers import (
    addresses,
    errors as fdb_errors,
    formcheck,
    inbound,
    laws,
    mailsettings,
    outbound,
    person,
    records,
    regions,
    registry,
    replies,
    storage,
    telecom,
    templates,
    tracker,
)
from sqlalchemy.orm import Session

from .config import get_settings
from .mail import accounts as mail_accounts
from .models import EmailAccount, Profile

log = logging.getLogger(__name__)

_ENGINE_LOCK = threading.RLock()
_CATALOG_CACHE: dict[str, dict] | None = None


class EngineUserError(ValueError):
    """A safe, user-facing engine message."""


def _wrap(problem: Exception) -> EngineUserError:
    if isinstance(problem, fdb_errors.Oops):
        return EngineUserError(str(problem))
    return EngineUserError('The privacy engine could not complete this action. Check the server logs.')


def offline_catalog() -> dict[str, dict]:
    """The bundled worldwide broker catalog with the reviewed corrections already applied."""
    global _CATALOG_CACHE
    if _CATALOG_CACHE is None:
        shipped = json.loads(registry.BUNDLED_LIST.read_text(encoding='utf-8')) if registry.BUNDLED_LIST.exists() else {}
        data, _problems = registry.gather(
            shipped,
            fetcher=lambda url, known=None: (None, known or {}),
            conditional=False,
        )
        _CATALOG_CACHE = registry.usable(data['brokers'])
    return _CATALOG_CACHE


def reset_catalog_cache() -> None:
    global _CATALOG_CACHE
    _CATALOG_CACHE = None


def catalog_for(place: str) -> dict[str, dict]:
    if place in regions.PLACES:
        return {k: copy.deepcopy(v) for k, v in regions.reviewed(place).items() if v.get('mode') != 'manual'}
    return {k: copy.deepcopy(v) for k, v in offline_catalog().items()}


def profile_dir(profile_id: int) -> Path:
    settings = get_settings()
    root = settings.profiles_path
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    directory = root / ('profile-' + str(int(profile_id)))
    if not directory.resolve().is_relative_to(root.resolve()):
        raise EngineUserError('Invalid profile directory.')
    try:
        storage.private_folder(directory)
    except fdb_errors.Oops as problem:
        raise EngineUserError(str(problem)) from None
    return directory


def remove_profile_dir(profile_id: int) -> None:
    directory = profile_dir(profile_id)
    import shutil

    shutil.rmtree(directory, ignore_errors=True)


def engine_profile(profile: Profile, account: EmailAccount | None = None) -> dict:
    """Map the application profile to the fields the original templates read."""
    sender = account.email_address if account and account.status == 'connected' else profile.primary_email
    known = [profile.primary_email] + list(profile.extra_emails or [])
    seen: set[str] = set()
    others: list[str] = []
    for address in known:
        clean = str(address or '').strip()
        low = clean.lower()
        if clean and low != sender.lower() and low not in seen:
            seen.add(low)
            others.append(clean)
    result = {
        'name': profile.name,
        'email': sender,
        'city': profile.city or '',
        'region': profile.region or '',
        'country': profile.country or '',
        'place': profile.jurisdiction,
    }
    if others:
        result['email2'] = ', '.join(others)
    if profile.reply_only:
        result['reply_only'] = True
    if profile.alias_domain:
        result['alias_domain'] = profile.alias_domain
    return result


def _prepare_state(state: dict, profile: Profile, account: EmailAccount | None) -> None:
    catalog = catalog_for(profile.jurisdiction)
    brokers = state.setdefault('brokers', {})
    if not brokers:
        state['brokers'] = catalog
    else:
        for key, broker in catalog.items():
            existing = brokers.get(key)
            if existing is None:
                brokers[key] = copy.deepcopy(broker)
                continue
            merged = {**existing, **copy.deepcopy(broker)}
            # A newer address learned from a broker's own reply stays until the list catches up.
            if existing.get('moved_to'):
                if (broker.get('email') or '').lower() == str(existing.get('moved_from') or '').lower():
                    merged['email'] = existing['moved_to']
                if (merged.get('email') or '').lower() == str(existing.get('moved_to') or '').lower():
                    merged['moved_from'] = existing.get('moved_from', '')
                    merged['moved_to'] = existing['moved_to']
            brokers[key] = merged
    state['profile'] = engine_profile(profile, account)
    if profile.jurisdiction in regions.PLACES:
        state['lists'] = 'regional:' + profile.jurisdiction
    else:
        state['lists'] = registry.shipped()
    state.setdefault('requests', {})
    state.setdefault('mail', [])


@contextlib.contextmanager
def _environment(updates: dict[str, str]) -> Iterator[None]:
    previous = {key: os.environ.get(key) for key in updates}
    os.environ.update(updates)
    try:
        yield
    finally:
        for key, value in previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


def _write_mail_settings(account: EmailAccount, access_token: str | None, smtp_password: str | None, imap_password: str | None) -> dict[str, str]:
    settings = get_settings()
    if account.provider in ('gmail', 'graph'):
        if not access_token:
            raise EngineUserError('No access token is available for this email account.')
        if account.provider == 'gmail':
            config = {'email': account.email_address, 'transport': 'gmail', 'client_id': settings.gmail_client_id or 'web'}
            env = {'FDB_GMAIL_ACCESS_TOKEN': access_token}
        else:
            config = {'email': account.email_address, 'transport': 'graph', 'client_id': settings.microsoft_client_id or 'web', 'tenant': settings.microsoft_tenant or 'common'}
            env = {'FDB_GRAPH_ACCESS_TOKEN': access_token}
    else:
        if not smtp_password and not imap_password:
            raise EngineUserError('No password is available for this email account.')
        try:
            mail_accounts.ensure_public_mail_host(account.smtp_host, label='SMTP')
            mail_accounts.ensure_public_mail_host(account.imap_host, label='IMAP')
        except mail_accounts.MailError as exc:
            raise EngineUserError(str(exc)) from None
        config = {
            'email': account.email_address,
            'transport': 'smtp',
            'SMTP': {'server': f'{account.smtp_host}:{account.smtp_port}', 'security': account.smtp_security, 'user': account.username or account.email_address},
            'IMAP': {'server': f'{account.imap_host}:{account.imap_port}', 'security': account.imap_security, 'user': account.username or account.email_address},
        }
        env = {}
        if smtp_password:
            env['FDB_SMTP_PASS'] = smtp_password
        if imap_password:
            env['FDB_IMAP_PASS'] = imap_password
    path = storage.record_file('mail.json')
    with storage.private_output(path) as out:
        out.write(json.dumps(config, indent=1).encode('utf-8'))
    return env


@contextlib.contextmanager
def open_engine(
    profile: Profile,
    account: EmailAccount | None = None,
    *,
    save: bool = False,
    with_mail: bool = False,
    access_token: str | None = None,
    smtp_password: str | None = None,
    imap_password: str | None = None,
):
    """Open one profile's engine state for a complete, serialized operation."""
    directory = profile_dir(profile.id)
    with _ENGINE_LOCK:
        with _environment({'FDB_HOME': str(directory)}):
            try:
                with storage.one_at_a_time():
                    state = storage.load()
                    _prepare_state(state, profile, account)
                    env: dict[str, str] = {}
                    if with_mail:
                        if account is None:
                            raise EngineUserError('Choose an email account for this action.')
                        env = _write_mail_settings(account, access_token, smtp_password, imap_password)
                    with _environment(env):
                        yield state
                        if save:
                            storage.save(state)
            except fdb_errors.Oops as problem:
                raise _wrap(problem) from None
            except EngineUserError:
                raise
            except Exception as problem:  # noqa: BLE001
                log.error('Engine operation failed for profile %s (%s)', profile.id, type(problem).__name__)
                raise EngineUserError('The privacy engine could not complete this action.') from None


def validate_location(place: str, country: str, region: str) -> None:
    from fuck_data_brokers import coverage

    if place not in laws.PLACES:
        raise EngineUserError('Choose a supported jurisdiction.')
    try:
        coverage.resolve(place, country or '', region or '')
    except fdb_errors.Oops:
        raise EngineUserError('The country or region does not match the chosen jurisdiction. Check your actual residence.') from None


def _ineligible_reason(state: dict, key: str, broker: dict, forms: bool) -> str:
    if not regions.visible(state, key):
        return 'Not available for this profile location.'
    if broker.get('same_as'):
        return 'Duplicate registration of another company.'
    if broker.get('left_out'):
        return 'Excluded by the reviewed list.'
    if key.startswith('app-') and not tracker.app_ok(state, key, ''):
        return 'Account platforms are excluded unless named explicitly; campaigns do not include them.'
    if broker.get('business') and not tracker.business_ok(state, broker, '', key):
        return 'Sells work-contact details; not included without an explicit opt-in.'
    if telecom.is_tel(key) and not telecom.tel_ok(state, key):
        return 'Phone carriers need a verified number opt-in before they can be contacted.'
    route = (not broker.get('email') and addresses.form_url(broker)) if forms else broker.get('email')
    if not route:
        return 'No verified email address or online form route.'
    if not laws.covers(state['profile']['place'], broker, key):
        return 'No verified removal route for this jurisdiction.'
    return 'Not eligible for this request.'


def preview(profile: Profile, account: EmailAccount | None, keys: list[str]) -> list[dict]:
    """Generate real engine drafts (never sent) for the selected brokers."""
    results: list[dict] = []
    with open_engine(profile, account, save=True) as state:
        brokers = state['brokers']
        asked = tracker.asked_keys(state, False)
        neutral: dict[str, dict] = {}
        email_keys: list[str] = []
        form_keys: list[str] = []
        for key in dict.fromkeys(keys):
            broker = brokers.get(key)
            if not broker:
                neutral[key] = {'ok': False, 'reason': 'Unknown broker.'}
                continue
            if key in asked:
                existing = [r for r in state['requests'].values() if r['broker'] == key]
                statuses = tracker.request_states(state)
                ref = existing[-1]['ref'] if existing else ''
                neutral[key] = {'ok': False, 'reason': 'A request already exists for this broker.', 'ref': ref,
                                'state': statuses.get(ref, '') if ref else ''}
                continue
            if broker.get('email'):
                if tracker.eligible_first(state, key, broker, '', False):
                    email_keys.append(key)
                else:
                    neutral[key] = {'ok': False, 'reason': _ineligible_reason(state, key, broker, False)}
            elif addresses.form_url(broker):
                if tracker.eligible_first(state, key, broker, '', True):
                    form_keys.append(key)
                else:
                    neutral[key] = {'ok': False, 'reason': _ineligible_reason(state, key, broker, True)}
            else:
                neutral[key] = {'ok': False, 'reason': _ineligible_reason(state, key, broker, False)}

        made = []
        if email_keys:
            made += tracker.prepare(state, limit=len(email_keys), keys=set(email_keys), confirm=lambda: True)
        if form_keys:
            made += tracker.prepare(state, limit=len(form_keys), keys=set(form_keys), forms=True, confirm=lambda: True)

        by_broker = {request['broker']: request for request in made}
        for key in dict.fromkeys(keys):
            request = by_broker.get(key)
            if request:
                results.append({
                    'broker_key': key,
                    'broker_name': brokers[key]['name'],
                    'ok': True,
                    'channel': 'form' if request.get('via') == 'form' else 'email',
                    'ref': request['ref'],
                    'subject': request.get('subject', ''),
                    'body': request.get('body', ''),
                    'state': 'form_ready' if request.get('via') == 'form' else 'generated',
                    'reason': '',
                })
            else:
                neutral_item = neutral.get(key, {'ok': False, 'reason': 'Not eligible for this request.'})
                broker = brokers.get(key, {})
                results.append({
                    'broker_key': key,
                    'broker_name': broker.get('name', key),
                    'ok': False,
                    'channel': '',
                    'ref': neutral_item.get('ref', ''),
                    'subject': '',
                    'body': '',
                    'state': neutral_item.get('state', ''),
                    'reason': neutral_item.get('reason', 'Not eligible for this request.'),
                })
    return results


def request_views(state: dict) -> list[dict]:
    shown = tracker.request_states(state)
    queued: dict[str, list[str]] = {}
    for item in state.get('mail', []):
        queued.setdefault(item['ref'], []).append(item['label'])
    rows = []
    for ref, request in state['requests'].items():
        broker = state['brokers'].get(request['broker'], {})
        rows.append({
            'ref': ref,
            'broker_key': request['broker'],
            'broker_name': broker.get('name', request['broker']),
            'broker_email': broker.get('email', ''),
            'broker_website': broker.get('website', ''),
            'broker_rights_url': broker.get('rights_url', ''),
            'raw_state': request['state'],
            'display_state': shown.get(ref, request['state']),
            'status': campaign_state_for(request, shown.get(ref, '')),
            'channel': 'form' if request.get('via') == 'form' or records.form_waiting(request) else 'email',
            'subject': request.get('subject', ''),
            'body': request.get('body', ''),
            'sent_at': request.get('sent_at', 0),
            'due_at': request.get('due_at', 0),
            'their_ref': request.get('their_ref', ''),
            'answers': list(request.get('answers', [])),
            'log': list(request.get('log', [])),
            'pending_followups': queued.get(ref, []),
            'draft_path': request.get('draft', ''),
            'law': request.get('law', ''),
            'form_check': dict(request.get('form_check') or {}),
        })
    rows.sort(key=lambda row: (row['broker_name'].lower(), row['sent_at'] or 0))
    return rows


def campaign_state_for(request: dict, display: str = '') -> str:
    """A stable vocabulary used by the dashboard, campaign items and broker status filters."""
    state = request.get('state', '')
    if display and 'answer written' in display:
        return 'followup_ready'
    if display and 'form sheet written, not submitted' in display:
        return 'form_ready'
    if display and ('outside current regional coverage' in display or 'off the list' in display):
        return 'closed'
    if state == 'draft':
        return 'form_ready' if request.get('via') == 'form' else 'generated'
    if state in ('sent',):
        return 'awaiting_response'
    if state in ('acknowledged', 'answered', 'form_followup'):
        return 'response_received'
    if state in ('done', 'no_record'):
        return 'accepted'
    if state == 'suppressed':
        return 'opt_out'
    if state == 'refused':
        return 'refused'
    if state in ('bounced',):
        return 'failed'
    if state in ('id_wall', 'form_blocked'):
        return 'needs_attention'
    if state == 'form':
        return 'form_ready'
    return state or 'unknown'


def list_requests(profile: Profile, account: EmailAccount | None = None) -> list[dict]:
    with open_engine(profile, account) as state:
        return request_views(state)


def queued_mail(profile: Profile, account: EmailAccount | None = None) -> list[dict]:
    with open_engine(profile, account) as state:
        rows = []
        for item in state.get('mail', []):
            request = state['requests'].get(item['ref'])
            if not request:
                continue
            broker = state['brokers'].get(request['broker'], {})
            rows.append({
                'ref': item['ref'],
                'label': item['label'],
                'subject': item.get('subject', ''),
                'body': item.get('body', ''),
                'to': broker.get('email', ''),
                'broker_name': broker.get('name', request['broker']),
            })
        return rows


def edit_request(profile: Profile, ref: str, subject: str, body: str) -> dict:
    with open_engine(profile, save=True) as state:
        request = state['requests'].get(ref)
        if not request:
            raise EngineUserError('Request not found.')
        if request.get('sent_at'):
            raise EngineUserError('This request has already been sent. Edit is only possible before sending.')
        if request['state'] not in ('draft', 'form'):
            raise EngineUserError('Only an unsent draft or form sheet can be edited.')
        subject = ' '.join(str(subject).replace('\r', '').split())
        body = str(body).replace('\r\n', '\n').replace('\r', '\n').strip()
        if not body:
            raise EngineUserError('The request text cannot be empty.')
        if len(subject) > 500 or len(body) > 50000:
            raise EngineUserError('The request is too long.')
        broker = state['brokers'].get(request['broker'], {})
        request.update(subject=subject, body=body)
        if request.get('via') == 'form':
            request['subject'] = subject
        elif broker.get('email'):
            mine = telecom.with_phone(state, request['broker'], person.for_broker(state['profile'], broker))
            request['draft'] = outbound.write_draft(mine, broker['email'], subject, body, ref, 'request')
        records.log(request, 'Request edited in Privacy Manager.')
        return {**request, 'broker_name': broker.get('name', request['broker'])}


def discard_drafts(profile: Profile, refs: list[str]) -> list[str]:
    removed: list[str] = []
    with open_engine(profile, save=True) as state:
        home = storage.home()
        outbox = (home / 'outbox').resolve()
        for ref in refs:
            request = state['requests'].get(ref)
            if not request or request.get('sent_at') or request['state'] not in ('draft', 'form', 'form_blocked'):
                continue
            draft = request.get('draft')
            if draft:
                try:
                    path = Path(draft).resolve()
                    if path.parent == outbox and path.name.endswith(('.eml', '.html')):
                        path.unlink(missing_ok=True)
                except OSError:
                    pass
            del state['requests'][ref]
            state['mail'] = [item for item in state.get('mail', []) if item['ref'] != ref]
            removed.append(ref)
    return removed


def mark_forms_submitted(profile: Profile, refs: list[str]) -> list[str]:
    with open_engine(profile, save=True) as state:
        wanted = []
        for ref in refs:
            request = state['requests'].get(ref)
            if request and (request.get('via') == 'form' or records.form_waiting(request)):
                wanted.append(ref)
        if not wanted:
            raise EngineUserError('No pending form sheet matches those references.')
        return tracker.mark_sent(state, wanted)


def send_first_requests(
    profile: Profile,
    account: EmailAccount,
    refs: list[str],
    *,
    access_token: str | None = None,
    smtp_password: str | None = None,
) -> list[str]:
    with open_engine(profile, account, save=True, with_mail=True, access_token=access_token, smtp_password=smtp_password) as state:
        allowed = [ref for ref in refs if ref in state['requests']
                   and state['requests'][ref]['state'] == 'draft' and not state['requests'][ref].get('via') == 'form']
        if not allowed:
            raise EngineUserError('No unsent email requests match this campaign.')
        done = tracker.send_all(state, limit=len(allowed), first_letters=True, first_refs=set(allowed))
        return list(done)


def send_followups(
    profile: Profile,
    account: EmailAccount,
    *,
    access_token: str | None = None,
    smtp_password: str | None = None,
) -> list[str]:
    with open_engine(profile, account, save=True, with_mail=True, access_token=access_token, smtp_password=smtp_password) as state:
        if not state.get('mail'):
            raise EngineUserError('There are no follow-ups waiting to send.')
        done = tracker.send_all(state, limit=max(1, len(state['mail'])), first_letters=False)
        return list(done)


def sync_mailbox(
    profile: Profile,
    account: EmailAccount,
    *,
    access_token: str | None = None,
    imap_password: str | None = None,
    on_message: Callable[[dict, bytes], None] | None = None,
) -> list[dict]:
    with open_engine(profile, account, save=True, with_mail=True, access_token=access_token, imap_password=imap_password) as state:
        try:
            found = inbound.inbox(state, on_message=on_message)
        except fdb_errors.Oops as problem:
            # Replies already acted on before the failure stay recorded.
            storage.save(state)
            raise _wrap(problem) from None
        return list(found)


def run_chase(profile: Profile) -> dict:
    with open_engine(profile, save=True) as state:
        return tracker.chase(state)


def redraft(profile: Profile, account: EmailAccount | None = None) -> list[str]:
    with open_engine(profile, account, save=True) as state:
        return list(tracker.redraft(state))


def paste_reply(profile: Profile, ref: str, text: str, automatic: bool = False) -> dict:
    with open_engine(profile, save=True) as state:
        try:
            return replies.read_reply(state, ref, text, automatic=automatic)
        except fdb_errors.Oops as problem:
            raise _wrap(problem) from None


def _safe_action_result(result: dict) -> dict:
    value = copy.deepcopy(result)
    answer = value.get('answer')
    if isinstance(answer, dict):
        answer.pop('draft', None)
    return value


def form_problem(profile: Profile, ref: str, reason: str) -> dict:
    with open_engine(profile, save=True) as state:
        return _safe_action_result(tracker.form_problem(state, ref, reason))


def form_demands_id(profile: Profile, ref: str) -> dict:
    with open_engine(profile, save=True) as state:
        return _safe_action_result(tracker.form_demands_id(state, ref))


def check_form(profile: Profile, ref: str, url: str = '') -> dict:
    with open_engine(profile, save=True) as state:
        return formcheck.form_check(state, ref, url)


def _ensure_telecom(state: dict) -> None:
    for key, broker in offline_catalog().items():
        if telecom.is_tel(key) and key not in state['brokers']:
            state['brokers'][key] = copy.deepcopy(broker)


def _telecom_keys(state: dict) -> dict[str, str]:
    return {broker.get('name', key): key for key, broker in state['brokers'].items() if telecom.is_tel(key)}


def telecom_listing(profile: Profile) -> dict:
    with open_engine(profile, save=True) as state:
        _ensure_telecom(state)
        listing = telecom.listing(state)
        keys = _telecom_keys(state)
        for row in listing['carriers']:
            row['key'] = keys.get(row['name'], '')
        return listing


def telecom_choose(profile: Profile, key: str, phone: str | None = None, drop: bool = False) -> dict:
    with open_engine(profile, save=True) as state:
        _ensure_telecom(state)
        key = str(key or '')
        if key not in state['brokers'] or not telecom.is_tel(key):
            raise EngineUserError('Choose a phone company from the list.')
        telecom.choose(state, key, phone, drop)
        request = None
        if not drop:
            tracker.redraft(state)
            request = tracker.telecom_letter(state, key)
        listing = telecom.listing(state)
        keys = _telecom_keys(state)
        for row in listing['carriers']:
            row['key'] = keys.get(row['name'], '')
        ref = request['ref'] if request else ''
        view = next((row for row in request_views(state) if row['ref'] == ref), None) if ref else None
        return {
            'carrier': state['brokers'][key]['name'],
            'yours': not drop,
            'request': view,
            'listing': listing,
        }


def import_state(profile: Profile, raw_state: dict, account: EmailAccount | None = None) -> None:
    if not isinstance(raw_state, dict):
        raise EngineUserError('The imported file must contain an engine state object.')
    if not isinstance(raw_state.get('brokers'), dict) or not isinstance(raw_state.get('requests'), dict):
        raise EngineUserError('The imported state must contain broker and request objects.')
    normalized = copy.deepcopy(raw_state)
    normalized['profile'] = engine_profile(profile, account)
    directory = profile_dir(profile.id)
    try:
        with _ENGINE_LOCK:
            with _environment({'FDB_HOME': str(directory)}):
                with storage.one_at_a_time():
                    storage.save(normalized)
    except fdb_errors.Oops as problem:
        raise _wrap(problem) from None
    except Exception as problem:  # noqa: BLE001
        log.error('Engine import failed for profile %s (%s)', profile.id, type(problem).__name__)
        raise EngineUserError('The imported state could not be saved.') from None


def engine_state_for(profile: Profile, account: EmailAccount | None = None) -> dict:
    with open_engine(profile, account) as state:
        return copy.deepcopy({
            'requests': request_views(state),
            'queued_mail': [{'ref': m['ref'], 'label': m['label'], 'subject': m.get('subject', '')} for m in state.get('mail', [])],
            'to_read': list(state.get('to_read', [])),
        })


def broker_overlay(profile: Profile, account: EmailAccount | None = None) -> dict:
    """Per-broker request state and current eligibility for a profile.

    Returned under one engine lock so the browser sees one consistent snapshot.
    """
    with open_engine(profile, account) as state:
        shown = tracker.request_states(state)
        by_broker: dict[str, dict] = {}
        for ref, request in state['requests'].items():
            entry = {
                'ref': ref,
                'status': campaign_state_for(request, shown.get(ref, '')),
                'display_state': shown.get(ref, request['state']),
                'sent_at': request.get('sent_at', 0),
                'due_at': request.get('due_at', 0),
            }
            previous = by_broker.get(request['broker'])
            if previous is None or (entry['sent_at'], ref) >= (previous['sent_at'], previous['ref']):
                by_broker[request['broker']] = entry
        asked = tracker.asked_keys(state, False)
        eligible: dict[str, bool] = {}
        for key, broker in state['brokers'].items():
            if key in asked:
                eligible[key] = False
            elif broker.get('email'):
                eligible[key] = bool(tracker.eligible_first(state, key, broker, '', False))
            elif addresses.form_url(broker):
                eligible[key] = bool(tracker.eligible_first(state, key, broker, '', True))
            else:
                eligible[key] = False
        return {'requests': by_broker, 'eligible': eligible, 'queued_mail': len(state.get('mail', []))}


def parse_message(raw: bytes) -> dict:
    """Safe plain-text view of a received message for conversation history."""
    message = email.message_from_bytes(raw, policy=email.policy.default)
    part = message.get_body(('plain', 'html'))
    try:
        body = part.get_content() if part else ''
    except Exception:  # noqa: BLE001 - a hostile charset must not stop the sync
        body = ''
    if part and part.get_content_subtype() == 'html':
        body = html.unescape(re.sub(r'<[^<>]+>', ' ', body))
    message_id = (str(message.get('Message-ID') or '') or ('sha256:' + __import__('hashlib').sha256(raw).hexdigest())).strip()
    thread = ' '.join(str(value) for name in ('In-Reply-To', 'References') for value in message.get_all(name, ()))
    received: datetime | None = None
    try:
        from email.utils import parsedate_to_datetime

        date = message.get('Date')
        if date:
            parsed = parsedate_to_datetime(str(date))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=timezone.utc)
            received = parsed.astimezone(timezone.utc).replace(tzinfo=None)
    except (TypeError, ValueError):
        received = None
    return {
        'message_id': message_id[:512],
        'thread_id': thread[:512],
        'sender': str(message.get('From') or '')[:320],
        'recipients': [str(value)[:320] for value in (message.get_all('To', ()) or [])],
        'subject': ' '.join(str(message.get('Subject') or '').split())[:500],
        'body_text': str(body or '')[:200_000],
        'received_at': received,
    }


__all__ = [
    'EngineUserError',
    'catalog_for',
    'broker_overlay',
    'discard_drafts',
    'edit_request',
    'engine_profile',
    'engine_state_for',
    'list_requests',
    'mark_forms_submitted',
    'offline_catalog',
    'open_engine',
    'parse_message',
    'paste_reply',
    'preview',
    'profile_dir',
    'queued_mail',
    'redraft',
    'remove_profile_dir',
    'request_views',
    'reset_catalog_cache',
    'run_chase',
    'send_first_requests',
    'send_followups',
    'sync_mailbox',
    'validate_location',
]
