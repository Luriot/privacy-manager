from __future__ import annotations

import time
from email.message import EmailMessage as StdEmailMessage
from email.utils import formatdate

from app import engine_adapter
from app.models import Profile, User
from app.worker import tasks
from .conftest import FakeMailClient, create_gmail_account, create_profile, signup


def _setup(client, db):
    headers = signup(client)
    user = db.query(User).filter(User.email == 'me@example.com').first()
    account = create_gmail_account(db, user.id)
    profile = create_profile(client, headers, account.id, name='Avery Exampleton')
    return headers, user, account, profile


def _fake_provider(monkeypatch, fake):
    monkeypatch.setattr('fuck_data_brokers.cloudmail.connect', lambda settings, interactive=False: fake)
    monkeypatch.setattr('fuck_data_brokers.outbound.time.sleep', lambda seconds: None)


def _create_and_send(client, headers, profile, account, broker, name='Campaign'):
    campaign = client.post('/api/campaigns', headers=headers, json={
        'profile_id': profile['id'], 'email_account_id': account.id, 'name': name, 'broker_keys': [broker['key']],
    }).json()
    item = campaign['items'][0]
    sent = client.post(f"/api/campaigns/{campaign['id']}/send", headers=headers, json={'item_ids': [item['id']]})
    assert sent.status_code == 200, sent.text
    return campaign, item


def _set_due(profile, ref: str):
    with engine_adapter.open_engine(profile, save=True) as state:
        state['requests'][ref]['due_at'] = int(time.time()) - 3600


def test_chase_creates_one_reminder_and_queue_can_be_reviewed_then_sent(client, db, monkeypatch):
    headers, user, account, profile = _setup(client, db)
    fake = FakeMailClient()
    _fake_provider(monkeypatch, fake)
    broker = client.get('/api/brokers', params={'profile_id': profile['id'], 'eligible_only': True, 'page_size': 5}).json()['items'][0]
    campaign, item = _create_and_send(client, headers, profile, account, broker)
    profile_object = db.get(Profile, profile['id'])
    _set_due(profile_object, item['request_ref'])

    chase = client.post(f"/api/profiles/{profile['id']}/follow-ups/run", headers=headers)
    assert chase.status_code == 200, chase.text
    body = chase.json()
    assert len(body['reminders']) == 1
    assert body['reminders'][0]['ref'] == item['request_ref']

    requests = client.get(f"/api/profiles/{profile['id']}/requests").json()
    row = next(entry for entry in requests['requests'] if entry['ref'] == item['request_ref'])
    assert 'reminder' in row['pending_followups']
    assert any(mail['label'] == 'reminder' for mail in requests['queued_mail'])
    assert len(fake.sent) == 1  # the initial request only; the reminder awaits review

    # A second chase does not write another reminder for the same request.
    again = client.post(f"/api/profiles/{profile['id']}/follow-ups/run", headers=headers)
    assert again.status_code == 200
    assert again.json()['reminders'] == []

    sent = client.post(f"/api/profiles/{profile['id']}/follow-ups/send", headers=headers)
    assert sent.status_code == 200, sent.text
    assert len(sent.json()['sent']) == 1
    assert len(fake.sent) == 2
    assert 'reminder' in str(fake.sent[1]['Subject']).lower() or item['request_ref'] in str(fake.sent[1]['Subject'])
    after = client.get(f"/api/profiles/{profile['id']}/requests").json()
    assert after['queued_mail'] == []
    row = next(entry for entry in after['requests'] if entry['ref'] == item['request_ref'])
    assert row['pending_followups'] == []

    # The worker does not send a reminder automatically unless the user opted in.
    automation = client.get('/api/settings/automation').json()
    assert automation['auto_send_followups'] is False
    assert automation['followups_enabled'] is True


def test_worker_respects_automation_opt_in_for_auto_sending(client, db, monkeypatch):
    headers, user, account, profile = _setup(client, db)
    fake = FakeMailClient()
    _fake_provider(monkeypatch, fake)
    eligible = client.get('/api/brokers', params={'profile_id': profile['id'], 'eligible_only': True, 'page_size': 5}).json()['items']
    _create_and_send(client, headers, profile, account, eligible[0], 'One')
    campaign, item = _create_and_send(client, headers, profile, account, eligible[1], 'Two')
    profile_object = db.get(Profile, profile['id'])
    _set_due(profile_object, item['request_ref'])

    # Default settings: the worker prepares the reminder but does not send it.
    summary = tasks.run_followups(db)
    assert summary['reminders'] >= 1
    assert summary['auto_sent'] == 0
    assert len(fake.sent) == 2  # two initial sends only
    queued = client.get(f"/api/profiles/{profile['id']}/requests").json()['queued_mail']
    assert any(mail['label'] == 'reminder' for mail in queued)

    # Turning automatic sending on sends only queued follow-ups, never first letters.
    updated = client.put('/api/settings/automation', headers=headers, json={
        'followups_enabled': True,
        'auto_send_followups': True,
        'inbox_sync_enabled': False,
    })
    assert updated.status_code == 200, updated.text
    summary = tasks.run_followups(db)
    assert summary['auto_sent'] >= 1
    assert len(fake.sent) == 3
    after = client.get(f"/api/profiles/{profile['id']}/requests").json()['queued_mail']
    assert after == []


def test_automation_settings_endpoint_round_trip_and_validation(client, db, app_env):
    headers = signup(client)
    current = client.get('/api/settings/automation').json()
    assert current['inbox_sync_enabled'] is True
    assert current['auto_send_followups'] is False
    updated = client.put('/api/settings/automation', headers=headers, json={
        'inbox_sync_enabled': False,
        'sync_interval_minutes': 1,
        'followups_enabled': False,
        'auto_send_followups': False,
        'notifications_enabled': False,
    })
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert body['inbox_sync_enabled'] is False
    assert body['sync_interval_minutes'] == 5  # clamped to the minimum
    assert body['followups_enabled'] is False
    assert body['notifications_enabled'] is False


def _reply_raw(broker_email: str, subject: str, body: str) -> bytes:
    message = StdEmailMessage()
    message['From'] = broker_email
    message['To'] = 'me@example.com'
    message['Subject'] = subject
    message['Message-ID'] = '<worker-reply-' + str(time.time_ns()) + '@broker.example.com>'
    message['Date'] = formatdate()
    message.set_content(body)
    return message.as_bytes()


def test_worker_inbox_sync_respects_interval_and_reads_replies(client, db, monkeypatch):
    headers, user, account, profile = _setup(client, db)
    fake = FakeMailClient()
    _fake_provider(monkeypatch, fake)
    broker = client.get('/api/brokers', params={'profile_id': profile['id'], 'eligible_only': True, 'page_size': 5}).json()['items'][0]
    campaign, item = _create_and_send(client, headers, profile, account, broker)
    outbound = fake.sent[0]
    raw = _reply_raw(broker['email'], f"Re: {outbound['Subject']}", 'Your data has been deleted from our systems.')
    fake.incoming = [(broker['email'], f"Re: {outbound['Subject']}", '<worker-reply@broker.example.com>', time.time(), '', lambda: raw)]

    summary = tasks.run_mailbox_sync(db)
    assert summary['synced'] == 1, summary
    assert summary['messages'] == 1
    assert client.get(f"/api/campaigns/{campaign['id']}").json()['items'][0]['state'] == 'accepted'

    # The interval prevents the worker from hammering the provider on every tick.
    again = tasks.run_mailbox_sync(db)
    assert again['synced'] == 0
    assert again['messages'] == 0
