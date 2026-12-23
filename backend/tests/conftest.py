from __future__ import annotations

import os
import sys
import tempfile
from datetime import timedelta
from pathlib import Path

import pytest
from cryptography.fernet import Fernet

# Configure the app before importing modules that read settings at import time.
_BOOTSTRAP_DATA = tempfile.mkdtemp(prefix='pm-test-bootstrap-')
os.environ.update({
    'ENVIRONMENT': 'test',
    'DATABASE_URL': 'sqlite:///' + os.path.join(_BOOTSTRAP_DATA, 'bootstrap.db'),
    'DATA_DIR': _BOOTSTRAP_DATA,
    'ENCRYPTION_KEY': Fernet.generate_key().decode(),
    'PUBLIC_BASE_URL': 'http://localhost:3000',
    'COOKIE_SECURE': 'false',
    'GMAIL_CLIENT_ID': '',
    'GMAIL_CLIENT_SECRET': '',
    'MICROSOFT_CLIENT_ID': '',
    'MICROSOFT_CLIENT_SECRET': '',
})

BACKEND = Path(__file__).resolve().parent.parent
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from fastapi.testclient import TestClient  # noqa: E402

from app import engine_adapter  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.crypto import encrypt_json  # noqa: E402
from app.database import Base, get_engine, get_sessionmaker, reset_engine_cache  # noqa: E402
from app.main import app  # noqa: E402
from app.models import EmailAccount, User, utcnow  # noqa: E402
from app.security import login_throttle  # noqa: E402


@pytest.fixture()
def app_env(tmp_path, monkeypatch):
    monkeypatch.setenv('DATABASE_URL', 'sqlite:///' + str(tmp_path / 'test.db'))
    monkeypatch.setenv('DATA_DIR', str(tmp_path / 'data'))
    monkeypatch.setenv('ENCRYPTION_KEY', Fernet.generate_key().decode())
    monkeypatch.setenv('ENVIRONMENT', 'test')
    monkeypatch.setenv('COOKIE_SECURE', 'false')
    monkeypatch.setenv('GMAIL_CLIENT_ID', '')
    monkeypatch.setenv('GMAIL_CLIENT_SECRET', '')
    monkeypatch.setenv('MICROSOFT_CLIENT_ID', '')
    monkeypatch.setenv('MICROSOFT_CLIENT_SECRET', '')
    get_settings.cache_clear()
    reset_engine_cache()
    engine_adapter.reset_catalog_cache()
    login_throttle.reset()
    Base.metadata.create_all(get_engine())
    yield tmp_path
    get_settings.cache_clear()
    reset_engine_cache()
    engine_adapter.reset_catalog_cache()
    login_throttle.reset()


@pytest.fixture()
def client(app_env):
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def db(app_env):
    session = get_sessionmaker()()
    try:
        yield session
    finally:
        session.close()


def signup(client: TestClient, email: str = 'me@example.com', password: str = 'correct horse battery') -> dict:
    response = client.post('/api/auth/setup', json={'email': email, 'password': password, 'display_name': 'Me'})
    assert response.status_code == 200, response.text
    return {'X-CSRF-Token': client.cookies.get('pm_csrf') or response.json()['csrf_token']}


def login(client: TestClient, email: str = 'me@example.com', password: str = 'correct horse battery') -> dict:
    response = client.post('/api/auth/login', json={'email': email, 'password': password})
    assert response.status_code == 200, response.text
    return {'X-CSRF-Token': client.cookies.get('pm_csrf') or response.json()['csrf_token']}


def create_imap_account(client: TestClient, headers: dict, email: str = 'me@example.com') -> int:
    response = client.post('/api/email-accounts', headers=headers, json={
        'email_address': email,
        'display_name': 'Test mailbox',
        'password': 'app-password-123',
        'smtp_host': 'smtp.example.com',
        'smtp_port': 587,
        'smtp_security': 'starttls',
        'imap_host': 'imap.example.com',
        'imap_port': 993,
        'imap_security': 'ssl',
    })
    assert response.status_code == 201, response.text
    return response.json()['id']


def create_profile(client: TestClient, headers: dict, account_id: int | None = None, **overrides):
    payload = {
        'name': 'Avery Exampleton',
        'primary_email': 'me@example.com',
        'jurisdiction': 'california',
        'country': 'United States',
        'city': 'Sampleville',
        'region': 'CA',
        'extra_emails': [],
        'email_account_id': account_id,
    }
    payload.update(overrides)
    response = client.post('/api/profiles', headers=headers, json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def create_gmail_account(db, user_id: int, address: str = 'me@example.com') -> EmailAccount:
    account = EmailAccount(
        user_id=user_id,
        provider='gmail',
        email_address=address,
        display_name=address,
        status='connected',
        credentials_encrypted=encrypt_json({
            'access_token': 'fake-access-token',
            'refresh_token': 'fake-refresh-token',
            'token_type': 'Bearer',
        }),
        token_expires_at=utcnow() + timedelta(days=365),
        scopes='gmail.send gmail.readonly',
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    return account


def first_eligible_broker(client: TestClient, profile_id: int) -> dict:
    response = client.get('/api/brokers', params={'profile_id': profile_id, 'eligible_only': True, 'page_size': 5})
    assert response.status_code == 200, response.text
    items = response.json()['items']
    assert items, 'expected at least one eligible broker'
    return items[0]


class FakeMailClient:
    """Stand-in for Gmail/Graph used by the original engine's cloudmail adapter."""

    def __init__(self):
        self.sent = []
        self.incoming = []

    def send(self, message):
        self.sent.append(message)

    def messages(self, since):
        for item in self.incoming:
            yield item
