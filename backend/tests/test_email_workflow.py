from __future__ import annotations

import time
import secrets
from email.message import EmailMessage as StdEmailMessage
from email.utils import formatdate

from app.database import get_sessionmaker
from app.mail import accounts as mail_accounts
from app.models import EmailAccount, EmailMessage, User
from .conftest import FakeMailClient, create_gmail_account, create_profile, login, signup


def _gmail_profile(client, db):
    headers = signup(client)
    user = db.query(User).filter(User.email == 'me@example.com').first()
    account = create_gmail_account(db, user.id)
    profile = create_profile(client, headers, account.id, name='Avery Exampleton')
    return headers, account, profile


def _create_campaign(client, headers, profile, account, keys, name='Campaign'):
    response = client.post('/api/campaigns', headers=headers, json={
        'profile_id': profile['id'], 'email_account_id': account.id, 'name': name, 'broker_keys': keys,
    })
    assert response.status_code == 201, response.text
    return response.json()


def _fake_provider(monkeypatch, fake):
    monkeypatch.setattr('fuck_data_brokers.cloudmail.connect', lambda settings, interactive=False: fake)
    monkeypatch.setattr('fuck_data_brokers.outbound.time.sleep', lambda seconds: None)


def _reply_raw(broker_email: str, subject: str, body: str) -> bytes:
    message = StdEmailMessage()
    message['From'] = broker_email
    message['To'] = 'me@example.com'
    message['Subject'] = subject
    message['Message-ID'] = '<reply-' + secrets.token_hex(6) + '@broker.example.com>'
    message['Date'] = formatdate()
    message.set_content(body)
    return message.as_bytes()


def test_sending_and_reply_confirm_workflow_with_mocked_provider(client, db, monkeypatch):
    headers, account, profile = _gmail_profile(client, db)
    fake = FakeMailClient()
    _fake_provider(monkeypatch, fake)

    eligible = client.get('/api/brokers', params={'profile_id': profile['id'], 'eligible_only': True, 'page_size': 5}).json()['items']
    broker = eligible[0]
    campaign = _create_campaign(client, headers, profile, account, [broker['key']], 'People search')
    item = campaign['items'][0]
    assert item['state'] == 'generated'

    # Sending is a real send through the engine, but with the provider mocked.
    sent = client.post(f"/api/campaigns/{campaign['id']}/send", headers=headers, json={'item_ids': [item['id']]})
    assert sent.status_code == 200, sent.text
    sent_campaign = sent.json()
    assert sent_campaign['status'] == 'active'
    assert sent_campaign['items'][0]['state'] == 'awaiting_response'
    assert len(fake.sent) == 1
    outbound = fake.sent[0]
    assert outbound['To'] == broker['email']
    assert outbound['From'] == 'me@example.com'
    assert item['request_ref'] in outbound['Subject']
    assert outbound.get_body(('plain',)).get_content().strip().endswith('Avery Exampleton')

    # Sending is not deleting.
    dashboard = client.get('/api/dashboard').json()
    assert dashboard['totals']['requests_sent'] == 1
    assert dashboard['totals']['confirmed_removals'] == 0
    assert dashboard['totals']['independently_verified'] == 0
    assert dashboard['pipeline']['awaiting_response'] == 1

    # The provider returns a reply from the broker's own domain naming the reference.
    raw = _reply_raw(broker['email'], f"Re: {outbound['Subject']}", 'Your data has been deleted from our systems. This request is complete.')
    fake.incoming = [(
        broker['email'], f"Re: {outbound['Subject']}", '<reply-1@broker.example.com>', time.time(), '',
        lambda: raw,
    )]
    sync = client.post(f"/api/email-accounts/{account.id}/sync", headers=headers)
    assert sync.status_code == 200, sync.text
    sync_body = sync.json()
    assert sync_body['new_messages'] == 1
    assert sync_body['messages'][0]['classification'] == 'done'
    assert sync_body['messages'][0]['needs_attention'] is False

    refreshed = client.get(f"/api/campaigns/{campaign['id']}").json()
    assert refreshed['items'][0]['state'] == 'accepted'
    dashboard = client.get('/api/dashboard').json()
    assert dashboard['totals']['confirmed_removals'] == 1
    assert dashboard['totals']['independently_verified'] == 0
    assert dashboard['totals']['requests_pending'] == 0

    # Independent verification is separate from the broker's claim.
    verified = client.post(f"/api/profiles/{profile['id']}/requests/{item['request_ref']}/verify", headers=headers, json={'note': 'Checked the live listing.'})
    assert verified.status_code == 200, verified.text
    dashboard = client.get('/api/dashboard').json()
    assert dashboard['totals']['independently_verified'] == 1
    assert client.get(f"/api/campaigns/{campaign['id']}").json()['items'][0]['state'] == 'confirmed'

    # Syncing the same message again does not duplicate it or change the state.
    sync_again = client.post(f"/api/email-accounts/{account.id}/sync", headers=headers)
    assert sync_again.status_code == 200
    assert db.query(EmailMessage).filter(EmailMessage.user_id == account.user_id).count() == 2  # outbound + inbound


def test_send_request_draft_endpoint_uses_the_assigned_mailbox(client, db, monkeypatch):
    headers, account, profile = _gmail_profile(client, db)
    fake = FakeMailClient()
    _fake_provider(monkeypatch, fake)
    eligible = client.get('/api/brokers', params={'profile_id': profile['id'], 'eligible_only': True, 'page_size': 5}).json()['items']
    campaign = _create_campaign(client, headers, profile, account, [eligible[0]['key']], 'Single send')
    item = campaign['items'][0]
    response = client.post(
        f"/api/profiles/{profile['id']}/requests/{item['request_ref']}/send",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()['sent'] is True
    assert len(fake.sent) == 1
    outbound = db.query(EmailMessage).filter(EmailMessage.request_ref == item['request_ref'], EmailMessage.direction == 'outbound').all()
    assert any(row.source == 'request' for row in outbound)


def test_attention_classification_review_and_manual_paste(client, db, monkeypatch):
    headers, account, profile = _gmail_profile(client, db)
    fake = FakeMailClient()
    _fake_provider(monkeypatch, fake)

    eligible = client.get('/api/brokers', params={'profile_id': profile['id'], 'eligible_only': True, 'page_size': 5}).json()['items']
    broker = eligible[0]
    campaign = _create_campaign(client, headers, profile, account, [broker['key']], 'ID demand test')
    item = campaign['items'][0]
    assert client.post(f"/api/campaigns/{campaign['id']}/send", headers=headers, json={'item_ids': [item['id']]}).status_code == 200
    outbound = fake.sent[0]

    # A spoofed reply naming the reference must not close or advance the request.
    spoofed_raw = _reply_raw('attacker@example.org', f"Re: {outbound['Subject']}", 'Your data has been deleted.')
    fake.incoming = [('attacker@example.org', f"Re: {outbound['Subject']}", '<spoof-1@example.org>', time.time(), '', lambda: spoofed_raw)]
    spoof_sync = client.post(f"/api/email-accounts/{account.id}/sync", headers=headers)
    assert spoof_sync.status_code == 200, spoof_sync.text
    assert spoof_sync.json()['messages'][0]['classification'] == 'stranger'
    row = client.get(f"/api/campaigns/{campaign['id']}").json()['items'][0]
    assert row['state'] == 'awaiting_response'

    # The broker then demands an ID. It is classified and needs attention.
    raw = _reply_raw(broker['email'], f"Re: {outbound['Subject']}", 'Please provide a copy of your government-issued ID to verify your identity.')
    fake.incoming = [(broker['email'], f"Re: {outbound['Subject']}", '<reply-2@broker.example.com>', time.time(), '', lambda: raw)]
    sync = client.post(f"/api/email-accounts/{account.id}/sync", headers=headers)
    assert sync.status_code == 200, sync.text
    message = sync.json()['messages'][0]
    assert message['classification'] == 'wants_id'
    assert message['needs_attention'] is True
    dashboard = client.get('/api/dashboard').json()
    assert dashboard['totals']['responses_requiring_attention'] >= 1
    assert dashboard['attention_items']

    # Marking it reviewed clears the attention count for that message.
    reviewed = client.post(f"/api/inbox/messages/{message['id']}/review", headers=headers)
    assert reviewed.status_code == 200, reviewed.text
    assert reviewed.json()['handled_at'] is not None
    flagged = client.get('/api/inbox/messages', params={'attention': 'true'}).json()
    assert all(row['id'] != message['id'] for row in flagged['items'])

    # A pasted reply is classified by the same engine rules.
    second_broker = eligible[1]
    second = _create_campaign(client, headers, profile, account, [second_broker['key']], 'Pasted reply')
    second_item = second['items'][0]
    pasted = client.post(
        f"/api/profiles/{profile['id']}/requests/{second_item['request_ref']}/reply",
        headers=headers,
        json={'text': 'We have no records matching your name in our database.'},
    )
    assert pasted.status_code == 200, pasted.text
    assert pasted.json()['result']['kind'] == 'no_record'
    assert pasted.json()['message']['source'] == 'manual'
    refreshed = client.get(f"/api/campaigns/{second['id']}").json()['items'][0]
    assert refreshed['state'] == 'accepted'


def test_tokens_are_encrypted_and_never_returned(client, db, app_env):
    headers, account, _profile = _gmail_profile(client, db)
    stored = db.get(EmailAccount, account.id)
    assert stored.credentials_encrypted and 'fake-access-token' not in stored.credentials_encrypted
    assert 'fake-refresh-token' not in stored.credentials_encrypted
    listing = client.get('/api/email-accounts')
    assert listing.status_code == 200
    body = listing.text
    assert 'fake-access-token' not in body
    assert 'fake-refresh-token' not in body
    assert 'credentials_encrypted' not in body
    assert client.get(f'/api/email-accounts/{account.id}').status_code == 405


def test_expired_oauth_token_is_refreshed(db, monkeypatch, app_env):
    user = User(email='refresh@example.com', display_name='Refresh', password_hash='x')
    db.add(user)
    db.commit()
    account = EmailAccount(
        user_id=user.id, provider='gmail', email_address='refresh@example.com', display_name='Refresh',
        status='connected', credentials_encrypted='', scopes='gmail.send',
    )
    from app.crypto import encrypt_json
    from app.models import utcnow
    from datetime import timedelta

    account.credentials_encrypted = encrypt_json({'access_token': 'old', 'refresh_token': 'refresh-1'})
    account.token_expires_at = utcnow() - timedelta(minutes=5)
    db.add(account)
    db.commit()
    calls = []

    def fake_token_request(url, data):
        calls.append((url, data))
        return {'access_token': 'new-access', 'refresh_token': 'refresh-2', 'expires_in': 3600}

    monkeypatch.setenv('GMAIL_CLIENT_ID', 'client-id')
    monkeypatch.setenv('GMAIL_CLIENT_SECRET', 'client-secret')
    from app.config import get_settings
    get_settings.cache_clear()
    monkeypatch.setattr(mail_accounts, '_token_request', fake_token_request)

    token = mail_accounts.access_token(db, account)
    assert token == 'new-access'
    assert calls and calls[0][1]['grant_type'] == 'refresh_token'
    assert calls[0][1]['refresh_token'] == 'refresh-1'
    db.refresh(account)
    assert 'new-access' not in account.credentials_encrypted
    decrypted = mail_accounts.credentials(account)
    assert decrypted['access_token'] == 'new-access'
    assert decrypted['refresh_token'] == 'refresh-2'
    assert account.token_expires_at is not None and account.token_expires_at > __import__('app.models', fromlist=['utcnow']).utcnow()
