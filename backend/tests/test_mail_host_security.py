from __future__ import annotations

from types import SimpleNamespace

import pytest

from app import engine_adapter
from app.config import get_settings
from app.mail import accounts as mail_accounts
from .conftest import signup


def _ip(*parts: int) -> str:
    return '.'.join(str(part) for part in parts)


def _payload(host: str, email: str = 'me@example.com') -> dict:
    return {
        'email_address': email,
        'display_name': 'Test mailbox',
        'password': 'app-password-123',
        'smtp_host': host,
        'smtp_port': 587,
        'smtp_security': 'starttls',
        'imap_host': host,
        'imap_port': 993,
        'imap_security': 'ssl',
    }


def test_private_mail_hosts_are_rejected_at_account_creation(client, app_env):
    headers = signup(client)
    for host in (_ip(127, 0, 0, 1), 'localhost', _ip(10, 0, 0, 1), _ip(169, 254, 169, 254)):
        response = client.post('/api/email-accounts', headers=headers, json=_payload(host))
        assert response.status_code == 422, (host, response.text)


def test_operator_allowlist_permits_a_local_mail_bridge(client, app_env, monkeypatch):
    headers = signup(client)
    monkeypatch.setenv('MAIL_ALLOWED_HOSTS', _ip(127, 0, 0, 1) + ', localhost')
    get_settings.cache_clear()
    response = client.post('/api/email-accounts', headers=headers, json=_payload(_ip(127, 0, 0, 1)))
    assert response.status_code == 201, response.text


def test_dns_resolution_to_private_address_is_rejected_before_connecting(monkeypatch):
    monkeypatch.setattr(
        mail_accounts.socket,
        'getaddrinfo',
        lambda *args, **kwargs: [(2, 1, 6, '', (_ip(10, 0, 0, 5), 0))],
    )
    with pytest.raises(mail_accounts.MailError):
        mail_accounts.ensure_public_mail_host('mail.example.com', label='SMTP')


def test_allowlisted_host_skips_dns_rejection(app_env, monkeypatch):
    monkeypatch.setenv('MAIL_ALLOWED_HOSTS', 'mail.example.com')
    get_settings.cache_clear()
    mail_accounts.ensure_public_mail_host('mail.example.com', label='SMTP')


def test_engine_refuses_to_write_mail_settings_for_private_resolution(app_env, monkeypatch):
    monkeypatch.setattr(
        mail_accounts.socket,
        'getaddrinfo',
        lambda *args, **kwargs: [(2, 1, 6, '', (_ip(192, 168, 1, 20), 0))],
    )
    account = SimpleNamespace(
        provider='imap_smtp',
        email_address='me@example.com',
        username='me@example.com',
        smtp_host='mail.example.com',
        smtp_port=587,
        smtp_security='starttls',
        imap_host='mail.example.com',
        imap_port=993,
        imap_security='ssl',
    )
    with pytest.raises(engine_adapter.EngineUserError):
        engine_adapter._write_mail_settings(account, None, 'app-password', 'app-password')
