"""Encrypted email-account credentials and OAuth token refresh."""

from __future__ import annotations

import logging
import re
import ipaddress
import socket
from datetime import timedelta

import httpx
from sqlalchemy.orm import Session

from ..config import get_settings
from ..crypto import CryptoError, decrypt_json, encrypt_json
from ..models import EmailAccount, utcnow
from ..validation import valid_email

log = logging.getLogger(__name__)


class MailError(ValueError):
    """A safe, user-facing mail integration error."""


def credentials(account: EmailAccount) -> dict:
    try:
        value = decrypt_json(account.credentials_encrypted)
    except CryptoError as exc:
        raise MailError(str(exc)) from None
    return value if isinstance(value, dict) else {}


def save_credentials(account: EmailAccount, value: dict) -> None:
    account.credentials_encrypted = encrypt_json(value)


def smtp_password(account: EmailAccount) -> str:
    value = credentials(account)
    password = value.get('smtp_password')
    if not isinstance(password, str) or not password:
        raise MailError('No SMTP password is stored for this account.')
    return password


def imap_password(account: EmailAccount) -> str:
    value = credentials(account)
    password = value.get('imap_password') or value.get('smtp_password')
    if not isinstance(password, str) or not password:
        raise MailError('No IMAP password is stored for this account.')
    return password


def _client_for(provider: str) -> tuple[str, str, str]:
    settings = get_settings()
    if provider == 'gmail':
        if not settings.gmail_configured:
            raise MailError('Gmail is not configured on this server. Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.')
        return settings.gmail_client_id, settings.gmail_client_secret, 'https://oauth2.googleapis.com/token'
    if provider == 'graph':
        if not settings.microsoft_configured:
            raise MailError('Microsoft sign-in is not configured on this server. Set MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET.')
        tenant = settings.microsoft_tenant or 'common'
        if not re.fullmatch(r'[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*', tenant):
            raise MailError('MICROSOFT_TENANT is not a valid tenant ID or domain.')
        return settings.microsoft_client_id, settings.microsoft_client_secret, f'https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token'
    raise MailError('Unknown OAuth provider.')


def _token_request(url: str, data: dict) -> dict:
    try:
        response = httpx.post(url, data=data, timeout=30, headers={'Accept': 'application/json'})
    except httpx.HTTPError as exc:
        log.warning('OAuth token endpoint unreachable: %s', type(exc).__name__)
        raise MailError('Could not reach the sign-in service. Check your connection and try again.') from None
    try:
        payload = response.json()
    except ValueError:
        payload = {}
    if response.status_code != 200 or not isinstance(payload, dict) or not payload.get('access_token'):
        # Never include the response body: it can contain credentials.
        raise MailError('The sign-in service refused the token request. Check the OAuth application settings and try again.')
    return payload


def refresh_access_token(db: Session, account: EmailAccount) -> str:
    if account.provider not in ('gmail', 'graph'):
        raise MailError('This account uses a password, not OAuth.')
    value = credentials(account)
    refresh = value.get('refresh_token')
    if not isinstance(refresh, str) or not refresh:
        raise MailError('No refresh token is stored. Reconnect the account.')
    if account.token_expires_at and account.token_expires_at > utcnow() + timedelta(seconds=60) and isinstance(value.get('access_token'), str):
        return value['access_token']
    client_id, client_secret, url = _client_for(account.provider)
    try:
        payload = _token_request(url, {
            'client_id': client_id,
            'client_secret': client_secret,
            'grant_type': 'refresh_token',
            'refresh_token': refresh,
        })
    except MailError as exc:
        account.status = 'error'
        account.last_error = str(exc)
        db.commit()
        raise
    value['access_token'] = payload['access_token']
    if isinstance(payload.get('refresh_token'), str) and payload['refresh_token']:
        value['refresh_token'] = payload['refresh_token']
    if isinstance(payload.get('token_type'), str):
        value['token_type'] = payload['token_type']
    account.credentials_encrypted = encrypt_json(value)
    expires = payload.get('expires_in')
    account.token_expires_at = utcnow() + timedelta(seconds=max(60, int(expires) - 60)) if expires else None
    account.status = 'connected'
    account.last_error = ''
    db.commit()
    return payload['access_token']


def access_token(db: Session, account: EmailAccount) -> str:
    if account.provider not in ('gmail', 'graph'):
        raise MailError('This account uses a password, not OAuth.')
    return refresh_access_token(db, account)


def send_credentials(db: Session, account: EmailAccount) -> tuple[str | None, str | None]:
    """Return (oauth access token, SMTP password); exactly one is set."""
    if account.provider in ('gmail', 'graph'):
        return access_token(db, account), None
    return None, smtp_password(account)


def read_credentials(db: Session, account: EmailAccount) -> tuple[str | None, str | None]:
    """Return (oauth access token, IMAP password); exactly one is set."""
    if account.provider in ('gmail', 'graph'):
        return access_token(db, account), None
    return None, imap_password(account)


def revoke_remote(account: EmailAccount) -> bool:
    """Best-effort revocation at the provider. Returns True when the provider confirmed it."""
    if account.provider != 'gmail':
        return False
    try:
        value = credentials(account)
    except MailError:
        return False
    token = value.get('refresh_token') or value.get('access_token')
    if not isinstance(token, str) or not token:
        return False
    try:
        response = httpx.post('https://oauth2.googleapis.com/revoke', data={'token': token}, timeout=15)
        return response.status_code == 200
    except httpx.HTTPError:
        return False


def validate_imap_settings(
    *,
    email_address: str,
    smtp_host: str,
    smtp_port: int,
    smtp_security: str,
    imap_host: str,
    imap_port: int,
    imap_security: str,
    username: str,
    password: str,
    display_name: str = '',
) -> dict:
    host_re = re.compile(r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*')
    if not valid_email(email_address.strip().lower()):
        raise MailError('Enter a valid email address.')
    for label, host in (('SMTP', smtp_host), ('IMAP', imap_host)):
        if not host or len(host) > 253 or not host_re.fullmatch(host.strip()):
            raise MailError(f'Enter a valid {label} server hostname, without a URL or port.')
        ensure_public_mail_host(host, label=label, resolve=False)
    for label, port in (('SMTP', smtp_port), ('IMAP', imap_port)):
        if not isinstance(port, int) or not 1 <= port <= 65535:
            raise MailError(f'The {label} port must be between 1 and 65535.')
    if smtp_security not in ('starttls', 'ssl') or imap_security not in ('starttls', 'ssl'):
        raise MailError('Encryption must be starttls or ssl. Unencrypted mail is not supported.')
    if not isinstance(password, str) or not password or len(password) > 1024:
        raise MailError('Enter an app password.')
    username = (username or email_address).strip()
    if not username or len(username) > 320:
        raise MailError('Enter the mailbox username.')
    return {
        'email_address': email_address.strip().lower(),
        'display_name': (display_name or '').strip()[:120],
        'username': username,
        'smtp_host': smtp_host.strip().lower(),
        'smtp_port': int(smtp_port),
        'smtp_security': smtp_security,
        'imap_host': imap_host.strip().lower(),
        'imap_port': int(imap_port),
        'imap_security': imap_security,
    }


def _allowed_mail_hosts() -> set[str]:
    raw = str(getattr(get_settings(), 'mail_allowed_hosts', '') or '')
    return {host.strip().lower().rstrip('.') for host in raw.split(',') if host.strip()}


def _public_ip(address: str) -> bool:
    try:
        return ipaddress.ip_address(address.split('%', 1)[0]).is_global
    except ValueError:
        return False


def ensure_public_mail_host(host: str, *, label: str = 'mail', resolve: bool = True) -> None:
    """Reject local/private SMTP and IMAP destinations unless the operator allowlists them."""
    hostname = str(host or '').strip().lower().rstrip('.')
    if hostname in _allowed_mail_hosts():
        return
    if hostname == 'localhost' or hostname.endswith('.localhost'):
        raise MailError(f'The {label} server must be a public address. Set MAIL_ALLOWED_HOSTS for your own local mail bridge.')
    try:
        address = ipaddress.ip_address(hostname)
    except ValueError:
        address = None
    if address is not None:
        if not address.is_global:
            raise MailError(f'The {label} server must be a public address. Set MAIL_ALLOWED_HOSTS for your own local mail bridge.')
        return
    if not resolve:
        return
    try:
        resolved = socket.getaddrinfo(hostname, None, type=socket.SOCK_STREAM)
    except OSError:
        raise MailError(f'Could not resolve the {label} server name. Check it and try again.') from None
    if not resolved or any(not _public_ip(item[4][0]) for item in resolved):
        raise MailError(f'The {label} server resolves to a private or local address. Set MAIL_ALLOWED_HOSTS only for your own mail bridge.')
