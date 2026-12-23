import os

from app.models import SessionToken, User
from .conftest import login, signup


def test_first_run_setup_login_session_and_logout(client, db):
    status = client.get('/api/auth/status').json()
    assert status['needs_setup'] is True
    assert status['authenticated'] is False

    response = client.post('/api/auth/setup', json={
        'email': 'Me@Example.com',
        'password': 'correct horse battery',
        'display_name': 'Me',
    })
    assert response.status_code == 200, response.text
    assert response.json()['user']['email'] == 'me@example.com'
    csrf = client.cookies.get('pm_csrf')
    assert csrf and csrf == response.json()['csrf_token']
    cookies = response.headers.get_list('set-cookie')
    session_cookie = next(value for value in cookies if value.startswith('pm_session='))
    assert 'HttpOnly' in session_cookie
    assert 'SameSite=lax' in session_cookie.lower() or 'samesite=lax' in session_cookie.lower()

    # The raw session token is never stored in the database.
    token = client.cookies.get('pm_session')
    assert token
    stored = db.query(SessionToken).all()
    assert stored and all(row.token_hash != token for row in stored)
    user = db.query(User).first()
    assert user.password_hash.startswith('$argon2')
    assert 'correct horse battery' not in user.password_hash

    me = client.get('/api/auth/me')
    assert me.status_code == 200
    assert me.json()['user']['email'] == 'me@example.com'

    # A second setup is refused.
    assert client.post('/api/auth/setup', json={'email': 'x@example.com', 'password': 'another long password'}).status_code == 409

    # CSRF is enforced on mutations.
    missing = client.post('/api/profiles', json={
        'name': 'Avery', 'primary_email': 'me@example.com', 'jurisdiction': 'california',
    })
    assert missing.status_code == 403

    headers = {'X-CSRF-Token': csrf}
    assert client.post('/api/auth/logout', headers=headers).status_code == 200
    assert client.get('/api/auth/me').status_code == 401


def test_password_validation_and_wrong_login_are_safe(client, db):
    bad = client.post('/api/auth/setup', json={'email': 'me@example.com', 'password': 'short'})
    assert bad.status_code == 422
    signup(client)
    client.post('/api/auth/logout', headers={'X-CSRF-Token': client.cookies.get('pm_csrf')})
    wrong = client.post('/api/auth/login', json={'email': 'me@example.com', 'password': 'incorrect horse battery'})
    assert wrong.status_code == 401
    assert wrong.json()['detail'] == 'Invalid email or password.'
    unknown = client.post('/api/auth/login', json={'email': 'nobody@example.com', 'password': 'incorrect horse battery'})
    assert unknown.status_code == 401
    assert unknown.json()['detail'] == 'Invalid email or password.'


def test_registration_disabled_by_default_and_session_invalidation(client, db, monkeypatch):
    signup(client)
    headers = {'X-CSRF-Token': client.cookies.get('pm_csrf')}
    blocked = client.post('/api/auth/register', json={'email': 'other@example.com', 'password': 'another long password'})
    assert blocked.status_code == 403

    # Change password: other sessions are revoked, this session stays valid.
    other_login = client.post('/api/auth/login', json={'email': 'me@example.com', 'password': 'correct horse battery'})
    assert other_login.status_code == 200
    headers = {'X-CSRF-Token': client.cookies.get('pm_csrf')}
    changed = client.post('/api/auth/change-password', headers=headers, json={
        'current_password': 'correct horse battery',
        'new_password': 'a new correct horse battery',
    })
    assert changed.status_code == 200, changed.text
    assert db.query(SessionToken).count() == 1
    assert client.get('/api/auth/me').status_code == 200


def test_login_is_rate_limited(client, db):
    signup(client)
    client.post('/api/auth/logout', headers={'X-CSRF-Token': client.cookies.get('pm_csrf')})
    for _ in range(10):
        assert client.post('/api/auth/login', json={'email': 'me@example.com', 'password': 'wrong password here'}).status_code == 401
    blocked = client.post('/api/auth/login', json={'email': 'me@example.com', 'password': 'wrong password here'})
    assert blocked.status_code == 429
    assert 'Retry-After' in blocked.headers
