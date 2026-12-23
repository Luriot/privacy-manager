"""Shared FastAPI dependencies: authenticated user, CSRF checks, ownership checks."""

from __future__ import annotations

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from .database import get_db
from .models import Campaign, EmailAccount, Profile, SessionToken, User, utcnow
from .security import csrf_matches, token_hash

SESSION_COOKIE = 'pm_session'
CSRF_COOKIE = 'pm_csrf'
CSRF_HEADER = 'x-csrf-token'


def get_session_token(request: Request, db: Session) -> SessionToken | None:
    raw = request.cookies.get(SESSION_COOKIE)
    if not raw:
        return None
    session = db.query(SessionToken).filter(SessionToken.token_hash == token_hash(raw)).first()
    if not session:
        return None
    if session.expires_at <= utcnow():
        db.delete(session)
        db.commit()
        return None
    return session


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    session = get_session_token(request, db)
    if not session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Sign in required.')
    user = db.get(User, session.user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Sign in required.')
    request.state.session = session
    request.state.user = user
    return user


def require_csrf(request: Request, user: User = Depends(get_current_user)) -> User:
    if request.method not in ('GET', 'HEAD', 'OPTIONS'):
        session: SessionToken | None = getattr(request.state, 'session', None)
        supplied = request.headers.get(CSRF_HEADER)
        if not session or not csrf_matches(session.csrf_token, supplied):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Missing or invalid CSRF token.')
    return user


def owned_profile(db: Session, user: User, profile_id: int) -> Profile:
    profile = db.get(Profile, profile_id)
    if not profile or profile.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Profile not found.')
    return profile


def owned_campaign(db: Session, user: User, campaign_id: int) -> Campaign:
    campaign = db.get(Campaign, campaign_id)
    if not campaign or campaign.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Campaign not found.')
    return campaign


def owned_account(db: Session, user: User, account_id: int) -> EmailAccount:
    account = db.get(EmailAccount, account_id)
    if not account or account.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Email account not found.')
    return account
