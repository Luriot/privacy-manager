"""Password hashing, session tokens, CSRF tokens and login throttling."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from .config import get_settings
from .models import SessionToken, utcnow

HASHER = PasswordHasher()
DUMMY_PASSWORD_HASH = HASHER.hash('not-a-real-password')

MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_LENGTH = 128


def hash_password(password: str) -> str:
    return HASHER.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return HASHER.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def validate_password(password: str, email: str = '') -> list[str]:
    problems = []
    if len(password) < MIN_PASSWORD_LENGTH:
        problems.append(f'Password must be at least {MIN_PASSWORD_LENGTH} characters.')
    if len(password) > MAX_PASSWORD_LENGTH:
        problems.append(f'Password must be at most {MAX_PASSWORD_LENGTH} characters.')
    if password.strip() != password:
        problems.append('Password must not start or end with spaces.')
    if email and password.lower() == email.lower():
        problems.append('Password must not be the same as your email address.')
    return problems


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def new_session(db, user_id: int) -> tuple[str, SessionToken]:
    settings = get_settings()
    token = secrets.token_urlsafe(32)
    session = SessionToken(
        user_id=user_id,
        token_hash=token_hash(token),
        csrf_token=secrets.token_urlsafe(24),
        expires_at=utcnow() + timedelta(days=settings.session_days),
    )
    db.add(session)
    db.flush()
    return token, session


def csrf_matches(expected: str, supplied: str | None) -> bool:
    return bool(expected and supplied) and hmac.compare_digest(expected, supplied)


class LoginThrottle:
    """Small in-process limiter. Enough for a self-hosted single-user instance."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._attempts: dict[str, deque[float]] = defaultdict(deque)

    def begin_attempt(self, key: str) -> int:
        """Reserve an attempt before expensive password work, so a burst cannot bypass the limit."""
        settings = get_settings()
        window = settings.login_window_minutes * 60
        now = time.monotonic()
        with self._lock:
            attempts = self._attempts[key]
            while attempts and attempts[0] <= now - window:
                attempts.popleft()
            if len(attempts) >= settings.login_max_attempts:
                return max(1, int(attempts[0] + window - now))
            attempts.append(now)
        return 0

    def clear(self, key: str) -> None:
        with self._lock:
            self._attempts.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._attempts.clear()


login_throttle = LoginThrottle()
