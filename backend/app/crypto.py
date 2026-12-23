"""Encryption of stored OAuth tokens and mail passwords (Fernet, AES-128-CBC + HMAC)."""

from __future__ import annotations

import json
import os
import stat
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from .config import get_settings


class CryptoError(RuntimeError):
    """The stored ciphertext could not be read with the configured key."""


def _key() -> bytes:
    settings = get_settings()
    configured = settings.encryption_key.strip()
    if configured:
        raw = configured.encode('ascii')
        try:
            Fernet(raw)
        except Exception as exc:  # noqa: BLE001 - invalid configuration must stop encryption
            raise RuntimeError(
                'ENCRYPTION_KEY must be a url-safe base64 32-byte key (generate one with: '
                'python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())")'
            ) from exc
        return raw
    path = settings.data_path / '.encryption_key'
    settings.data_path.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_nlink > 1:
            raise RuntimeError('Refusing to use an encryption key that is not a regular file: ' + str(path))
        if os.name == 'posix' and info.st_uid != os.geteuid():
            raise RuntimeError('The encryption key belongs to another user: ' + str(path))
        return path.read_bytes().strip()
    except FileNotFoundError:
        key = Fernet.generate_key()
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            os.write(fd, key)
        finally:
            os.close(fd)
        return key


def encrypt_json(value: Any) -> str:
    payload = json.dumps(value, separators=(',', ':')).encode('utf-8')
    return Fernet(_key()).encrypt(payload).decode('ascii')


def decrypt_json(ciphertext: str | None) -> Any:
    if not ciphertext:
        return {}
    try:
        return json.loads(Fernet(_key()).decrypt(ciphertext.encode('ascii')).decode('utf-8'))
    except (InvalidToken, ValueError, TypeError) as exc:
        raise CryptoError('Stored credentials could not be decrypted. Reconnect the email account.') from exc


def mask_email(address: str) -> str:
    local, _, domain = str(address or '').partition('@')
    if not domain:
        return ''
    return (local[:1] + '***') if local else '***' + '@' + domain
