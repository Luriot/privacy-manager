from fastapi.testclient import TestClient

from app.main import app
from app.models import Profile, User
from app.security import hash_password
from .conftest import create_imap_account, create_profile, first_eligible_broker, login, signup


def _second_client_with_user(db, client):
    other = User(email='other@example.com', display_name='Other', password_hash=hash_password('other correct horse battery'))
    db.add(other)
    db.commit()
    second = TestClient(app)
    headers = login(second, 'other@example.com', 'other correct horse battery')
    return second, headers, other.id


def test_profiles_are_isolated_between_users(client, db, app_env):
    headers_a = signup(client)
    account_a = create_imap_account(client, headers_a, 'a@example.com')
    profile_a = create_profile(client, headers_a, account_a, name='Alice Example', primary_email='a@example.com')

    second, headers_b, _ = _second_client_with_user(db, client)
    account_b = create_imap_account(second, headers_b, 'b@example.com')
    profile_b = create_profile(second, headers_b, account_b, name='Bob Example', primary_email='b@example.com', jurisdiction='texas', region='TX')

    # Another user's profile and nested resources are indistinguishable from missing.
    assert second.get(f"/api/profiles/{profile_a['id']}").status_code == 404
    assert second.patch(f"/api/profiles/{profile_a['id']}", headers=headers_b, json={'name': 'Hijack'}).status_code == 404
    assert second.delete(f"/api/profiles/{profile_a['id']}", headers=headers_b).status_code == 404
    assert second.get('/api/brokers', params={'profile_id': profile_a['id']}).status_code == 404
    assert second.get(f"/api/profiles/{profile_a['id']}/requests").status_code == 404

    # A campaign cannot point at another user's profile or mailbox.
    broker = first_eligible_broker(client, profile_a['id'])
    cross = second.post('/api/campaigns', headers=headers_b, json={
        'profile_id': profile_a['id'], 'email_account_id': account_b, 'name': 'x', 'broker_keys': [broker['key']],
    })
    assert cross.status_code == 404
    cross_account = second.post('/api/campaigns', headers=headers_b, json={
        'profile_id': profile_b['id'], 'email_account_id': account_a, 'name': 'x', 'broker_keys': [broker['key']],
    })
    assert cross_account.status_code == 404

    # Profiles are isolated in their own engine folders.
    from app import engine_adapter

    assert engine_adapter.profile_dir(profile_a['id']) != engine_adapter.profile_dir(profile_b['id'])
    assert engine_adapter.profile_dir(profile_a['id']).exists()
    assert engine_adapter.profile_dir(profile_b['id']).exists()

    # Both users can independently request the same broker.
    campaign_a = client.post('/api/campaigns', headers=headers_a, json={
        'profile_id': profile_a['id'], 'email_account_id': account_a, 'name': 'A', 'broker_keys': [broker['key']],
    })
    campaign_b = second.post('/api/campaigns', headers=headers_b, json={
        'profile_id': profile_b['id'], 'email_account_id': account_b, 'name': 'B', 'broker_keys': [broker['key']],
    })
    assert campaign_a.status_code == 201, campaign_a.text
    assert campaign_b.status_code == 201, campaign_b.text

    # User B cannot read user A's campaign.
    assert second.get(f"/api/campaigns/{campaign_a.json()['id']}").status_code == 404
    # User A's message list never includes user B's data (no messages exist here, but ownership scope is enforced).
    assert second.get('/api/profiles').json()[0]['id'] == profile_b['id']


def test_duplicate_prevention_and_draft_lifecycle(client, db, app_env):
    headers = signup(client)
    account_id = create_imap_account(client, headers)
    profile = create_profile(client, headers, account_id)
    broker = first_eligible_broker(client, profile['id'])
    payload = {'profile_id': profile['id'], 'email_account_id': account_id, 'name': 'First', 'broker_keys': [broker['key']]}

    created = client.post('/api/campaigns', headers=headers, json=payload)
    assert created.status_code == 201, created.text
    campaign = created.json()
    assert campaign['item_count'] == 1
    item = campaign['items'][0]
    assert item['state'] == 'generated'
    assert item['subject'] and item['body']
    assert item['request_ref'].startswith('req-')

    # The same broker cannot be requested twice for the same profile.
    duplicate = client.post('/api/campaigns', headers=headers, json=payload)
    assert duplicate.status_code == 400
    detail = duplicate.json()['detail']
    assert 'skipped' in detail
    assert any(skip['broker_key'] == broker['key'] for skip in detail['skipped'])

    # Editing updates the real engine request used for sending.
    edited = client.patch(f"/api/campaigns/{campaign['id']}/items/{item['id']}", headers=headers, json={
        'subject': 'Custom subject line', 'body': item['body'] + '\n\nEdited by the user.',
    })
    assert edited.status_code == 200, edited.text
    assert edited.json()['items'][0]['subject'] == 'Custom subject line'
    assert 'Edited by the user.' in edited.json()['items'][0]['body']

    # Removing the draft cleans up the engine request and allows it to be generated again.
    removed = client.delete(f"/api/campaigns/{campaign['id']}/items/{item['id']}", headers=headers)
    assert removed.status_code == 200
    assert removed.json()['item_count'] == 0
    recreated = client.post('/api/campaigns', headers=headers, json={**payload, 'name': 'Second'})
    assert recreated.status_code == 201, recreated.text

    # A draft campaign can be cancelled and deleted; its engine drafts are discarded.
    cancelled = client.post(f"/api/campaigns/{recreated.json()['id']}/cancel", headers=headers)
    assert cancelled.status_code == 200
    assert cancelled.json()['status'] == 'cancelled'
    deleted = client.delete(f"/api/campaigns/{recreated.json()['id']}", headers=headers)
    assert deleted.status_code == 204
    again = client.post('/api/campaigns', headers=headers, json={**payload, 'name': 'Third'})
    assert again.status_code == 201, again.text


def test_profile_validation_and_deletion(client, db, app_env):
    headers = signup(client)
    account_id = create_imap_account(client, headers)

    bad_country = client.post('/api/profiles', headers=headers, json={
        'name': 'Avery', 'primary_email': 'me@example.com', 'jurisdiction': 'california', 'country': 'France',
        'email_account_id': account_id,
    })
    assert bad_country.status_code == 422
    bad_email = client.post('/api/profiles', headers=headers, json={
        'name': 'Avery', 'primary_email': 'not-an-email', 'jurisdiction': 'california',
    })
    assert bad_email.status_code == 422

    profile = create_profile(client, headers, account_id)
    from app import engine_adapter

    folder = engine_adapter.profile_dir(profile['id'])
    broker = first_eligible_broker(client, profile['id'])
    client.post('/api/campaigns', headers=headers, json={
        'profile_id': profile['id'], 'email_account_id': account_id, 'name': 'Draft', 'broker_keys': [broker['key']],
    })
    assert folder.exists()
    assert client.delete(f"/api/profiles/{profile['id']}", headers=headers).status_code == 204
    assert not folder.exists()
    assert db.query(Profile).count() == 0
    # Deleting the profile also removed its campaigns.
    assert client.get('/api/campaigns').json() == []
