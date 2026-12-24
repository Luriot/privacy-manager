from __future__ import annotations

from fuck_data_brokers import formcheck, tracker

from app import engine_adapter
from .conftest import create_profile, signup


def _import_state():
    state = {
        'profile': {
            'name': 'Avery Exampleton',
            'email': 'avery@example.com',
            'city': 'Sampleville',
            'region': 'CA',
            'country': 'USA',
            'place': 'california',
            'alias_domain': 'optout.example.com',
        },
        'brokers': engine_adapter.catalog_for('california'),
        'requests': {},
    }
    rows = tracker.prepare(state, limit=5, forms=True)
    assert rows
    return state


def test_import_state_creates_profile_with_requests(client, db, app_env):
    headers = signup(client)
    state = _import_state()
    response = client.post('/api/profiles/import', headers=headers, json={'state': state})
    assert response.status_code == 201, response.text
    body = response.json()
    profile = body['profile']
    assert profile['name'] == 'Avery Exampleton'
    assert profile['primary_email'] == 'avery@example.com'
    assert profile['alias_domain'] == 'optout.example.com'
    assert body['imported']['requests'] >= 1
    requests = client.get(f"/api/profiles/{profile['id']}/requests").json()['requests']
    assert requests and any(row['channel'] == 'form' for row in requests)


def test_form_problem_id_wall_and_check_form_actions(client, db, app_env, monkeypatch):
    headers = signup(client)
    state = _import_state()
    imported = client.post('/api/profiles/import', headers=headers, json={'state': state}).json()['profile']
    rows = client.get(f"/api/profiles/{imported['id']}/requests").json()['requests']
    form_rows = [row for row in rows if row['channel'] == 'form']
    assert len(form_rows) >= 2

    broken = client.post(
        f"/api/profiles/{imported['id']}/requests/{form_rows[0]['ref']}/form-problem",
        headers=headers,
        json={'reason': 'broken'},
    )
    assert broken.status_code == 200, broken.text
    assert broken.json().get('meaning')

    id_wall = client.post(
        f"/api/profiles/{imported['id']}/requests/{form_rows[1]['ref']}/id-wall",
        headers=headers,
    )
    assert id_wall.status_code == 200, id_wall.text
    assert id_wall.json().get('meaning')

    check = {
        'url': form_rows[1].get('broker_rights_url') or 'https://broker.example.com/privacy',
        'made_with': 'unknown',
        'needs': ['full name', 'email address'],
        'may_need': [],
        'optional': [],
        'requirements_verified': False,
        'email_check': False,
        'phone_check': False,
        'checked': '2026-12-24',
        'meaning': 'The form asks for your name and email.',
    }

    def fake_check(form_state, ref, url=''):
        form_state['requests'][ref]['form_check'] = {
            key: check[key]
            for key in ('url', 'made_with', 'needs', 'may_need', 'optional', 'requirements_verified', 'checked', 'meaning')
        }
        return {'ref': ref, 'broker': 'Example Broker', **check}

    monkeypatch.setattr(formcheck, 'form_check', fake_check)
    checked = client.post(
        f"/api/profiles/{imported['id']}/requests/{form_rows[1]['ref']}/check-form",
        headers=headers,
        json={'url': ''},
    )
    assert checked.status_code == 200, checked.text
    assert checked.json()['needs'] == ['full name', 'email address']
    refreshed = client.get(f"/api/profiles/{imported['id']}/requests").json()['requests']
    saved = next(row for row in refreshed if row['ref'] == form_rows[1]['ref'])
    assert saved['form_check']['meaning'] == check['meaning']


def test_carriers_listing_choose_and_drop(client, db, app_env):
    headers = signup(client)
    profile = create_profile(client, headers)
    listing = client.get(f"/api/profiles/{profile['id']}/carriers")
    assert listing.status_code == 200, listing.text
    carriers = listing.json()['carriers']
    assert carriers
    carrier = next((row for row in carriers if row['key']), None)
    assert carrier

    chosen = client.post(
        f"/api/profiles/{profile['id']}/carriers/{carrier['key']}",
        headers=headers,
        json={'phone': '+15550101234', 'drop': False},
    )
    assert chosen.status_code == 200, chosen.text
    body = chosen.json()
    assert body['carrier'] == carrier['name']
    assert body['yours'] is True
    assert body['request'] is not None or any(row['yours'] for row in body['listing']['carriers'])

    dropped = client.post(
        f"/api/profiles/{profile['id']}/carriers/{carrier['key']}",
        headers=headers,
        json={'drop': True},
    )
    assert dropped.status_code == 200, dropped.text
    assert dropped.json()['yours'] is False
