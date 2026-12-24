from __future__ import annotations

from urllib.parse import parse_qs, urlsplit

from app.config import get_settings
from app.crypto import decrypt_json
from app.mail import oauth
from app.models import EmailAccount, OAuthState
from .conftest import create_gmail_account, create_imap_account, create_profile, signup


def _configure_google(monkeypatch):
    monkeypatch.setenv('GMAIL_CLIENT_ID', 'test-client-id')
    monkeypatch.setenv('GMAIL_CLIENT_SECRET', 'test-client-secret')
    monkeypatch.setenv('PUBLIC_BASE_URL', 'http://localhost:3000')
    get_settings.cache_clear()


def test_oauth_start_uses_pkce_minimal_scopes_and_state(client, db, monkeypatch):
    headers = signup(client)
    _configure_google(monkeypatch)
    started = client.post('/api/email-accounts/oauth/gmail/start', headers=headers)
    assert started.status_code == 200, started.text
    url = started.json()['authorization_url']
    parsed = urlsplit(url)
    assert parsed.netloc == 'accounts.google.com'
    params = {key: value[0] for key, value in parse_qs(parsed.query).items()}
    assert params['client_id'] == 'test-client-id'
    assert params['redirect_uri'] == 'http://localhost:3000/api/email-accounts/oauth/gmail/callback'
    assert params['response_type'] == 'code'
    assert params['code_challenge_method'] == 'S256'
    assert params['access_type'] == 'offline'
    assert 'gmail.send' in params['scope'] and 'gmail.readonly' in params['scope']
    assert 'https://mail.google.com/' not in params['scope']
    assert params['state']
    state = db.get(OAuthState, params['state'])
    assert state and state.provider == 'gmail' and state.code_verifier

    # Starting OAuth requires CSRF.
    assert client.post('/api/email-accounts/oauth/gmail/start').status_code == 403


def test_oauth_callback_exchanges_code_and_stores_encrypted_tokens(client, db, monkeypatch):
    headers = signup(client)
    _configure_google(monkeypatch)
    started = client.post('/api/email-accounts/oauth/gmail/start', headers=headers).json()
    state_id = parse_qs(urlsplit(started['authorization_url']).query)['state'][0]

    calls = []

    def fake_token_request(url, data):
        calls.append((url, data))
        return {
            'access_token': 'oauth-access-token',
            'refresh_token': 'oauth-refresh-token',
            'expires_in': 3600,
            'token_type': 'Bearer',
            'scope': 'gmail.send gmail.readonly',
        }

    monkeypatch.setattr(oauth, '_token_request', fake_token_request)
    monkeypatch.setattr(oauth, '_fetch_address', lambda provider, access_token: 'me@example.com')

    callback = client.get('/api/email-accounts/oauth/gmail/callback', params={'code': 'auth-code-123', 'state': state_id}, follow_redirects=False)
    assert callback.status_code == 303
    assert callback.headers['location'].startswith('http://localhost:3000/email?connected=gmail')
    assert calls and calls[0][1]['grant_type'] == 'authorization_code'
    assert calls[0][1]['redirect_uri'] == 'http://localhost:3000/api/email-accounts/oauth/gmail/callback'
    assert db.get(OAuthState, state_id) is None  # single use

    account = db.query(EmailAccount).filter(EmailAccount.provider == 'gmail').first()
    assert account and account.email_address == 'me@example.com'
    assert account.status == 'connected'
    assert 'oauth-access-token' not in (account.credentials_encrypted or '')
    assert 'oauth-refresh-token' not in (account.credentials_encrypted or '')
    creds = decrypt_json(account.credentials_encrypted)
    assert creds['access_token'] == 'oauth-access-token'
    assert creds['refresh_token'] == 'oauth-refresh-token'

    # A replayed callback cannot reuse the state.
    replay = client.get('/api/email-accounts/oauth/gmail/callback', params={'code': 'auth-code-123', 'state': state_id}, follow_redirects=False)
    assert replay.status_code == 303
    assert 'oauth_error=' in replay.headers['location']

    # The callback is public, but the account it created is still owned by the right user.
    assert client.get('/api/email-accounts').json()[0]['email_address'] == 'me@example.com'


def test_oauth_callback_requires_the_browser_that_started_the_flow(client, db, monkeypatch):
    headers = signup(client)
    _configure_google(monkeypatch)
    started = client.post('/api/email-accounts/oauth/gmail/start', headers=headers).json()
    state_id = parse_qs(urlsplit(started['authorization_url']).query)['state'][0]
    assert client.cookies.get('pm_oauth_nonce')

    # A different browser has the state URL but not the nonce cookie set by /start.
    client.cookies.delete('pm_oauth_nonce')
    callback = client.get(
        '/api/email-accounts/oauth/gmail/callback',
        params={'code': 'auth-code-123', 'state': state_id},
        follow_redirects=False,
    )
    assert callback.status_code == 303
    assert 'oauth_error=' in callback.headers['location']
    assert db.get(OAuthState, state_id) is not None
    assert db.query(EmailAccount).count() == 0


def test_oauth_start_reports_missing_configuration(client, db, app_env):
    headers = signup(client)
    response = client.post('/api/email-accounts/oauth/gmail/start', headers=headers)
    assert response.status_code == 400
    assert 'not configured' in response.json()['detail']
    callback = client.get('/api/email-accounts/oauth/graph/callback', params={'error': 'access_denied'}, follow_redirects=False)
    assert callback.status_code == 303
    assert 'oauth_error=' in callback.headers['location']


def test_followup_settings_and_profile_account_unassign(client, db, app_env):
    headers = signup(client)
    account_id = create_imap_account(client, headers)
    profile = create_profile(client, headers, account_id)
    assert profile['email_account']['id'] == account_id
    unassigned = client.patch(f"/api/profiles/{profile['id']}", headers=headers, json={'email_account_id': None})
    assert unassigned.status_code == 200, unassigned.text
    assert unassigned.json()['email_account_id'] is None
    assert unassigned.json()['email_account'] is None
    reassigned = client.patch(f"/api/profiles/{profile['id']}", headers=headers, json={'email_account_id': account_id})
    assert reassigned.status_code == 200
    assert reassigned.json()['email_account']['id'] == account_id


def test_unsent_drafts_are_redrafted_after_profile_change(client, db, app_env):
    headers = signup(client)
    account_id = create_imap_account(client, headers)
    profile = create_profile(client, headers, account_id)
    from .conftest import first_eligible_broker

    broker = first_eligible_broker(client, profile['id'])
    campaign = client.post('/api/campaigns', headers=headers, json={
        'profile_id': profile['id'], 'email_account_id': account_id, 'name': 'Redraft', 'broker_keys': [broker['key']],
    }).json()
    old_body = campaign['items'][0]['body']
    assert 'Avery Exampleton' in old_body
    updated = client.patch(f"/api/profiles/{profile['id']}", headers=headers, json={'name': 'Avery Newname'})
    assert updated.status_code == 200, updated.text
    refreshed = client.get(f"/api/campaigns/{campaign['id']}").json()
    assert 'Avery Newname' in refreshed['items'][0]['body']
    assert 'Avery Newname' in refreshed['items'][0]['subject']
    assert old_body != refreshed['items'][0]['body']
