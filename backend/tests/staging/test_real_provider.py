"""Real-provider staging check.

Run only with a dedicated staging mailbox and app password. It never sends a broker
request: it creates the account through our API, verifies the real IMAP login through
the backend sync endpoint, and checks SMTP authentication directly.
"""

from __future__ import annotations

import os
import smtplib
import ssl

import pytest

from ..conftest import create_profile, signup

pytestmark = pytest.mark.staging


def _config() -> dict:
    required = ['STAGING_MAIL_EMAIL', 'STAGING_MAIL_PASSWORD', 'STAGING_IMAP_HOST', 'STAGING_SMTP_HOST']
    missing = [name for name in required if not os.environ.get(name)]
    if missing:
        pytest.skip('staging provider credentials are not configured: missing ' + ', '.join(missing))
    return {
        'email': os.environ['STAGING_MAIL_EMAIL'],
        'password': os.environ['STAGING_MAIL_PASSWORD'],
        'imap_host': os.environ['STAGING_IMAP_HOST'],
        'imap_port': int(os.environ.get('STAGING_IMAP_PORT', '993')),
        'imap_security': os.environ.get('STAGING_IMAP_SECURITY', 'ssl'),
        'smtp_host': os.environ['STAGING_SMTP_HOST'],
        'smtp_port': int(os.environ.get('STAGING_SMTP_PORT', '587')),
        'smtp_security': os.environ.get('STAGING_SMTP_SECURITY', 'starttls'),
    }


def test_real_provider_imap_sync_and_smtp_login(client, db, app_env):
    config = _config()
    headers = signup(client)
    account_response = client.post('/api/email-accounts', headers=headers, json={
        'email_address': config['email'],
        'display_name': 'Staging provider',
        'password': config['password'],
        'smtp_host': config['smtp_host'],
        'smtp_port': config['smtp_port'],
        'smtp_security': config['smtp_security'],
        'imap_host': config['imap_host'],
        'imap_port': config['imap_port'],
        'imap_security': config['imap_security'],
    })
    assert account_response.status_code == 201, account_response.text
    account_id = account_response.json()['id']
    profile = create_profile(client, headers, account_id, primary_email=config['email'])

    synced = client.post(f'/api/email-accounts/{account_id}/sync', headers=headers)
    assert synced.status_code == 200, synced.text
    assert synced.json()['account_id'] == account_id

    context = ssl.create_default_context()
    if config['smtp_security'] == 'ssl':
        server = smtplib.SMTP_SSL(config['smtp_host'], config['smtp_port'], timeout=30, context=context)
    else:
        server = smtplib.SMTP(config['smtp_host'], config['smtp_port'], timeout=30)
        server.ehlo()
        server.starttls(context=context)
        server.ehlo()
    try:
        server.login(config['email'], config['password'])
        server.noop()
    finally:
        try:
            server.quit()
        except smtplib.SMTPException:
            server.close()

    assert profile['email_account_id'] == account_id
