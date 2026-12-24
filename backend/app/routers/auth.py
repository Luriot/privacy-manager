"""Local authentication: first-run setup, login, logout, session info."""

from __future__ import annotations

import threading

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import CSRF_COOKIE, SESSION_COOKIE, get_current_user, require_csrf
from ..models import SessionToken, User, utcnow
from ..schemas import Credentials, PasswordChange
from ..security import (
    DUMMY_PASSWORD_HASH,
    hash_password,
    login_throttle,
    new_session,
    token_hash,
    validate_password,
    verify_password,
)
from ..validation import valid_email

router = APIRouter(prefix='/api/auth', tags=['auth'])
_BOOTSTRAP_LOCK = threading.Lock()


def _serialize_bootstrap(db: Session) -> None:
    """Keep the first-user decision atomic inside one process and across PostgreSQL workers."""
    if db.bind is not None and db.bind.dialect.name == 'postgresql':
        db.execute(text('SELECT pg_advisory_xact_lock(:key)'), {'key': 72340172838076673})


def _set_session(response: Response, token: str, csrf: str) -> None:
    settings = get_settings()
    max_age = settings.session_days * 86400
    response.set_cookie(
        SESSION_COOKIE, token, max_age=max_age, httponly=True, samesite='lax',
        secure=settings.cookie_secure, path='/',
    )
    response.set_cookie(
        CSRF_COOKIE, csrf, max_age=max_age, httponly=False, samesite='lax',
        secure=settings.cookie_secure, path='/',
    )


def _clear_cookies(response: Response) -> None:
    response.delete_cookie(SESSION_COOKIE, path='/')
    response.delete_cookie(CSRF_COOKIE, path='/')


def _create_user(db: Session, email: str, password: str, display_name: str) -> User:
    email = str(email or '').strip().lower()
    if not valid_email(email):
        raise HTTPException(status_code=422, detail='Enter a valid email address.')
    problems = validate_password(password, email)
    if problems:
        raise HTTPException(status_code=422, detail=problems[0])
    user = User(
        email=email,
        display_name=' '.join(str(display_name or '').split())[:120],
        password_hash=hash_password(password),
    )
    db.add(user)
    db.flush()
    return user


def _login_response(db: Session, response: Response, user: User) -> dict:
    token, session = new_session(db, user.id)
    db.commit()
    _set_session(response, token, session.csrf_token)
    return _me_payload(user, session)


def _me_payload(user: User, session: SessionToken) -> dict:
    settings = get_settings()
    return {
        'user': {'id': user.id, 'email': user.email, 'display_name': user.display_name, 'created_at': user.created_at},
        'csrf_token': session.csrf_token,
        'oauth': {
            'gmail_configured': settings.gmail_configured,
            'microsoft_configured': settings.microsoft_configured,
        },
        'registration_allowed': settings.allow_registration,
    }


@router.get('/status')
def auth_status(request: Request, db: Session = Depends(get_db)) -> dict:
    settings = get_settings()
    users = db.query(User).count()
    token = request.cookies.get(SESSION_COOKIE)
    authenticated = False
    if token:
        session = db.query(SessionToken).filter(SessionToken.token_hash == token_hash(token)).first()
        authenticated = bool(session and session.expires_at > utcnow())
    return {
        'needs_setup': users == 0,
        'authenticated': authenticated,
        'registration_allowed': settings.allow_registration,
    }


@router.post('/setup')
def setup(payload: Credentials, response: Response, db: Session = Depends(get_db)) -> dict:
    with _BOOTSTRAP_LOCK:
        _serialize_bootstrap(db)
        if db.query(User).count() > 0:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='Setup has already been completed. Sign in instead.')
        user = _create_user(db, payload.email, payload.password, payload.display_name or 'Me')
        return _login_response(db, response, user)


@router.post('/register')
def register(payload: Credentials, response: Response, db: Session = Depends(get_db)) -> dict:
    settings = get_settings()
    with _BOOTSTRAP_LOCK:
        _serialize_bootstrap(db)
        if db.query(User).count() == 0:
            # First user can always set up.
            user = _create_user(db, payload.email, payload.password, payload.display_name or 'Me')
            return _login_response(db, response, user)
    if not settings.allow_registration:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Registration is disabled on this server.')
    if db.query(User).filter(User.email == payload.email.strip().lower()).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='That email is already registered.')
    user = _create_user(db, payload.email, payload.password, payload.display_name or 'Me')
    return _login_response(db, response, user)


@router.post('/login')
def login(payload: Credentials, request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    key = request.client.host if request.client else 'unknown'
    wait = login_throttle.begin_attempt(key)
    if wait:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail='Too many attempts. Try again in ' + str(wait) + ' seconds.',
            headers={'Retry-After': str(wait)},
        )
    email = str(payload.email or '').strip().lower()
    user = db.query(User).filter(User.email == email).first()
    password_ok = verify_password(user.password_hash if user else DUMMY_PASSWORD_HASH, payload.password or '')
    if not user or not password_ok:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Invalid email or password.')
    login_throttle.clear(key)
    # Opportunistic cleanup of expired sessions.
    db.query(SessionToken).filter(SessionToken.expires_at <= utcnow()).delete(synchronize_session=False)
    return _login_response(db, response, user)


@router.post('/logout')
def logout(response: Response, request: Request, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    session: SessionToken | None = getattr(request.state, 'session', None)
    if session:
        db.delete(session)
        db.commit()
    _clear_cookies(response)
    return {'ok': True}


@router.get('/me')
def me(request: Request, user: User = Depends(get_current_user)) -> dict:
    session: SessionToken = request.state.session
    return _me_payload(user, session)


@router.post('/change-password')
def change_password(payload: PasswordChange, request: Request, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    if not verify_password(user.password_hash, payload.current_password or ''):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Current password is incorrect.')
    problems = validate_password(payload.new_password, user.email)
    if problems:
        raise HTTPException(status_code=422, detail=problems[0])
    user.password_hash = hash_password(payload.new_password)
    session: SessionToken = request.state.session
    # Sign out every other session, keep this one.
    db.query(SessionToken).filter(SessionToken.user_id == user.id, SessionToken.id != session.id).delete(synchronize_session=False)
    db.commit()
    return {'ok': True}
