"""Browser OAuth 2.0 authorization-code flow for Gmail and Microsoft Graph."""

from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import secrets
from datetime import timedelta
from urllib.parse import urlencode

import httpx
from sqlalchemy.orm import Session

from ..config import get_settings
from ..crypto import encrypt_json
from ..models import EmailAccount, OAuthState, User, utcnow
from .accounts import MailError, _client_for, _token_request

log = logging.getLogger(__name__)

GMAIL_SCOPES = [
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/gmail.readonly',
]
GRAPH_SCOPES = ['offline_access', 'User.Read', 'Mail.Send', 'Mail.Read']


class OAuthError(ValueError):
    """Safe OAuth failure; never carries a token or provider response body."""


def _pkce() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode('ascii')).digest()
    challenge = base64.urlsafe_b64encode(digest).decode('ascii').rstrip('=')
    return verifier, challenge


def _browser_hash(nonce: str) -> str:
    return hashlib.sha256(nonce.encode('utf-8')).hexdigest()


def start(provider: str, user: User, db: Session) -> tuple[str, str]:
    settings = get_settings()
    if provider == 'gmail':
        if not settings.gmail_configured:
            raise OAuthError('Gmail is not configured on this server. Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.')
        client_id = settings.gmail_client_id
        redirect = settings.google_redirect_uri
        authorize = 'https://accounts.google.com/o/oauth2/v2/auth'
        scope = ' '.join(GMAIL_SCOPES)
    elif provider == 'graph':
        if not settings.microsoft_configured:
            raise OAuthError('Microsoft sign-in is not configured on this server. Set MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET.')
        client_id = settings.microsoft_client_id
        redirect = settings.microsoft_redirect_uri
        tenant = settings.microsoft_tenant or 'common'
        authorize = f'https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize'
        scope = ' '.join(GRAPH_SCOPES)
    else:
        raise OAuthError('Unknown OAuth provider.')

    # Drop expired states opportunistically.
    db.query(OAuthState).filter(OAuthState.expires_at < utcnow()).delete(synchronize_session=False)
    verifier, challenge = _pkce()
    state_id = secrets.token_urlsafe(32)
    browser_nonce = secrets.token_urlsafe(32)
    db.add(OAuthState(
        id=state_id,
        user_id=user.id,
        provider=provider,
        code_verifier=verifier,
        browser_hash=_browser_hash(browser_nonce),
        expires_at=utcnow() + timedelta(minutes=10),
    ))
    db.commit()
    params = {
        'client_id': client_id,
        'redirect_uri': redirect,
        'response_type': 'code',
        'scope': scope,
        'state': state_id,
        'code_challenge': challenge,
        'code_challenge_method': 'S256',
    }
    if provider == 'gmail':
        params.update(access_type='offline', prompt='consent', include_granted_scopes='true')
    else:
        params['response_mode'] = 'query'
    return authorize + '?' + urlencode(params), browser_nonce


def _fetch_address(provider: str, access_token: str) -> str:
    headers = {'Authorization': 'Bearer ' + access_token, 'Accept': 'application/json'}
    try:
        if provider == 'gmail':
            response = httpx.get('https://gmail.googleapis.com/gmail/v1/users/me/profile', headers=headers, timeout=30)
            payload = response.json() if response.status_code == 200 else {}
            address = payload.get('emailAddress') if isinstance(payload, dict) else ''
        else:
            response = httpx.get('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', headers=headers, timeout=30)
            payload = response.json() if response.status_code == 200 else {}
            address = (payload.get('mail') or payload.get('userPrincipalName')) if isinstance(payload, dict) else ''
    except (httpx.HTTPError, ValueError):
        raise OAuthError('Could not read the signed-in mailbox address. Try again.') from None
    if not isinstance(address, str) or not address or '@' not in address:
        raise OAuthError('The provider did not return a usable mailbox address.')
    return address.lower()


def exchange(provider: str, code: str, state_id: str, db: Session, browser_nonce: str = '') -> EmailAccount:
    if not isinstance(code, str) or not code or len(code) > 4096:
        raise OAuthError('The provider did not return an authorization code.')
    state = db.get(OAuthState, state_id or '')
    if not state or state.provider != provider or state.expires_at <= utcnow():
        raise OAuthError('The sign-in link expired or was already used. Start again.')
    if not state.browser_hash or not browser_nonce or not hmac.compare_digest(state.browser_hash, _browser_hash(browser_nonce)):
        raise OAuthError('The sign-in link does not belong to this browser session. Start again.')
    user = db.get(User, state.user_id)
    if not user:
        raise OAuthError('The sign-in link belongs to an unknown user.')
    verifier = state.code_verifier
    db.delete(state)
    db.flush()

    settings = get_settings()
    client_id, client_secret, url = _client_for(provider)
    redirect = settings.google_redirect_uri if provider == 'gmail' else settings.microsoft_redirect_uri
    try:
        payload = _token_request(url, {
            'client_id': client_id,
            'client_secret': client_secret,
            'grant_type': 'authorization_code',
            'code': code,
            'redirect_uri': redirect,
            'code_verifier': verifier,
        })
    except MailError as exc:
        db.commit()
        raise OAuthError(str(exc)) from None
    access = payload['access_token']
    refresh = payload.get('refresh_token') if isinstance(payload.get('refresh_token'), str) else ''
    expires_in = payload.get('expires_in')
    try:
        address = _fetch_address(provider, access)
    except OAuthError:
        db.commit()
        raise

    account = (
        db.query(EmailAccount)
        .filter(EmailAccount.user_id == user.id, EmailAccount.provider == provider, EmailAccount.email_address == address)
        .first()
    )
    if account is None:
        account = EmailAccount(user_id=user.id, provider=provider, email_address=address, display_name=address)
        db.add(account)
    value = {
        'access_token': access,
        'token_type': payload.get('token_type', 'Bearer'),
        'scopes': payload.get('scope', ''),
    }
    if refresh:
        value['refresh_token'] = refresh
    else:
        from ..crypto import CryptoError, decrypt_json

        try:
            old = decrypt_json(account.credentials_encrypted)
            if isinstance(old, dict) and old.get('refresh_token'):
                value['refresh_token'] = old['refresh_token']
        except CryptoError:
            pass
    if 'refresh_token' not in value:
        db.commit()
        raise OAuthError('The provider did not issue a refresh token. Remove the app grant and connect again.')
    account.credentials_encrypted = encrypt_json(value)
    account.scopes = str(payload.get('scope', ''))[:1000]
    account.token_expires_at = utcnow() + timedelta(seconds=max(60, int(expires_in) - 60)) if expires_in else None
    account.status = 'connected'
    account.last_error = ''
    db.commit()
    return account
