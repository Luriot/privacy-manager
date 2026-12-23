from __future__ import annotations

from app import engine_adapter
from app.models import (
    AuditLog,
    Campaign,
    CampaignItem,
    EmailAccount,
    EmailMessage,
    Profile,
    SessionToken,
    User,
)
from .conftest import create_gmail_account, create_profile, signup


def _build_account_data(client, db):
    headers = signup(client)
    user = db.query(User).filter(User.email == 'me@example.com').first()
    account = create_gmail_account(db, user.id)
    profile = create_profile(client, headers, account.id, name='Avery Exampleton')
    broker = client.get('/api/brokers', params={'profile_id': profile['id'], 'eligible_only': True, 'page_size': 5}).json()['items'][0]
    campaign = client.post('/api/campaigns', headers=headers, json={
        'profile_id': profile['id'], 'email_account_id': account.id, 'name': 'Exportable', 'broker_keys': [broker['key']],
    }).json()
    item = campaign['items'][0]
    pasted = client.post(
        f"/api/profiles/{profile['id']}/requests/{item['request_ref']}/reply",
        headers=headers,
        json={'text': 'Your data has been deleted from our systems.'},
    )
    assert pasted.status_code == 200, pasted.text
    return headers, user, account, profile, campaign


def test_export_contains_data_but_never_credentials(client, db, app_env):
    headers, user, account, profile, campaign = _build_account_data(client, db)
    exported = client.get('/api/account/export')
    assert exported.status_code == 200
    assert 'attachment' in exported.headers.get('content-disposition', '')
    text = exported.text
    assert 'Avery Exampleton' in text
    assert 'Exportable' in text
    assert 'fake-access-token' not in text
    assert 'fake-refresh-token' not in text
    assert 'credentials_encrypted' not in text
    assert 'password_hash' not in text
    payload = exported.json()
    assert payload['profiles'][0]['name'] == 'Avery Exampleton'
    assert payload['campaigns'][0]['items'][0]['state'] == 'accepted'
    assert payload['messages']
    assert payload['audit_logs']
    # Exporting does not modify data.
    assert db.query(Profile).count() == 1
    assert db.query(Campaign).count() == 1


def test_delete_account_requires_password_and_confirmation(client, db, app_env):
    headers, _user, _account, _profile, _campaign = _build_account_data(client, db)
    wrong = client.post('/api/account/delete', headers=headers, json={
        'password': 'incorrect password here', 'confirm_text': 'DELETE',
    })
    assert wrong.status_code == 403
    assert db.query(User).count() == 1

    not_confirmed = client.post('/api/account/delete', headers=headers, json={
        'password': 'correct horse battery', 'confirm_text': 'remove',
    })
    assert not_confirmed.status_code == 422
    assert db.query(User).count() == 1


def test_delete_account_removes_every_row_and_folder(client, db, app_env):
    headers, user, account, profile, campaign = _build_account_data(client, db)
    folder = engine_adapter.profile_dir(profile['id'])
    assert folder.exists()
    deleted = client.post('/api/account/delete', headers=headers, json={
        'password': 'correct horse battery', 'confirm_text': 'DELETE',
    })
    assert deleted.status_code == 200, deleted.text
    assert not folder.exists()
    assert db.query(User).count() == 0
    assert db.query(Profile).count() == 0
    assert db.query(EmailAccount).count() == 0
    assert db.query(Campaign).count() == 0
    assert db.query(CampaignItem).count() == 0
    assert db.query(EmailMessage).count() == 0
    assert db.query(AuditLog).count() == 0
    assert db.query(SessionToken).count() == 0
    assert client.get('/api/auth/me').status_code == 401
    assert client.get('/api/auth/status').json()['needs_setup'] is True
