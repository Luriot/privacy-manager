from .conftest import create_imap_account, create_profile, first_eligible_broker, signup


def _profile_with_account(client):
    headers = signup(client)
    account_id = create_imap_account(client, headers)
    profile = create_profile(client, headers, account_id)
    return headers, account_id, profile


def test_broker_catalog_search_filters_and_capabilities(client, db, app_env):
    headers, _account_id, profile = _profile_with_account(client)
    found = client.get('/api/brokers', params={'q': '01Advertising'}).json()
    assert found['total'] >= 1
    broker = next(item for item in found['items'] if item['name'] == '01Advertising Inc.')
    assert broker['email_optout'] is True
    assert broker['ccpa_request'] is True
    assert broker['category'] == 'government_registry'
    assert broker['evidence_url']

    # A broker with no email must not claim email opt-out.
    form_only = client.get('/api/brokers', params={'method': 'form', 'page_size': 100}).json()['items']
    no_email = [item for item in form_only if not item['email_optout']]
    assert no_email, 'expected form-only brokers without an email route'
    assert all(item['online_form'] for item in no_email)

    filtered = client.get('/api/brokers', params={'country': 'United States', 'category': 'government_registry', 'method': 'ccpa', 'page_size': 100}).json()
    assert filtered['total'] > 0
    assert all('ccpa' in item['methods'] for item in filtered['items'])
    assert all('United States' in item['countries'] for item in filtered['items'])

    assert client.get('/api/brokers', params={'status': 'generated'}).status_code == 400
    with_profile = client.get('/api/brokers', params={'profile_id': profile['id'], 'eligible_only': True, 'page_size': 20}).json()
    assert with_profile['total'] > 0
    assert all(item['eligible'] for item in with_profile['items'])
    assert all(item['status'] == 'not_contacted' for item in with_profile['items'])


def test_campaign_preview_metadata_and_form_sheet(client, db, app_env):
    headers, account_id, profile = _profile_with_account(client)
    broker = first_eligible_broker(client, profile['id'])
    created = client.post('/api/campaigns', headers=headers, json={
        'profile_id': profile['id'], 'email_account_id': account_id, 'name': 'Metadata', 'broker_keys': [broker['key']],
    })
    assert created.status_code == 201, created.text
    campaign = created.json()
    ref = campaign['items'][0]['request_ref']

    # Broker list overlays the real request status.
    status_view = client.get('/api/brokers', params={'profile_id': profile['id'], 'status': 'generated'}).json()
    matching = [item for item in status_view['items'] if item['key'] == broker['key']]
    assert matching and matching[0]['request_ref'] == ref

    # The engine's request list shows the same reference.
    requests = client.get(f"/api/profiles/{profile['id']}/requests").json()
    row = next(item for item in requests['requests'] if item['ref'] == ref)
    assert row['status'] == 'generated'
    assert row['campaign']['campaign_id'] == campaign['id']

    # A form-only broker generates a form sheet that is marked submitted by the user.
    form_candidates = client.get('/api/brokers', params={
        'profile_id': profile['id'], 'method': 'form', 'eligible_only': True, 'page_size': 50,
    }).json()['items']
    form_broker = next(item for item in form_candidates if not item['email_optout'])
    form_campaign = client.post('/api/campaigns', headers=headers, json={
        'profile_id': profile['id'], 'email_account_id': account_id, 'name': 'Forms', 'broker_keys': [form_broker['key']],
    })
    assert form_campaign.status_code == 201, form_campaign.text
    form_item = form_campaign.json()['items'][0]
    assert form_item['channel'] == 'form'
    assert form_item['state'] == 'form_ready'
    assert form_item['can_edit'] is True
    assert form_item['can_send'] is False
    assert form_item['can_mark_submitted'] is True

    marked = client.post(f"/api/campaigns/{form_campaign.json()['id']}/forms-submitted", headers=headers, json={'item_ids': [form_item['id']]})
    assert marked.status_code == 200, marked.text
    updated = marked.json()['items'][0]
    assert updated['sent_at'] is not None
    assert updated['state'] == 'awaiting_response'
    assert updated['can_mark_submitted'] is False
