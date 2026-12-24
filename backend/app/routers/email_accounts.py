from __future__ import annotations

from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from ..config import get_settings
from ..crypto import encrypt_json
from ..database import get_db
from ..deps import get_current_user, owned_account, require_csrf
from ..mail import accounts as mail_accounts
from ..mail import oauth
from ..models import Campaign, EmailAccount, Profile, User
from ..schemas import ImapAccountCreate
from ..services import audit, inbox

router = APIRouter(prefix='/api/email-accounts', tags=['email'])
OAUTH_COOKIE = 'pm_oauth_nonce'


def serialize_account(account: EmailAccount) -> dict:
    return {
        'id': account.id,
        'provider': account.provider,
        'email_address': account.email_address,
        'display_name': account.display_name,
        'status': account.status,
        'scopes': account.scopes,
        'last_sync_at': account.last_sync_at,
        'last_error': account.last_error,
        'has_credentials': account.has_credentials,
        'smtp_host': account.smtp_host,
        'smtp_port': account.smtp_port,
        'smtp_security': account.smtp_security,
        'imap_host': account.imap_host,
        'imap_port': account.imap_port,
        'imap_security': account.imap_security,
        'username': account.username,
        'created_at': account.created_at,
    }


@router.get('')
def list_accounts(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.query(EmailAccount).filter(EmailAccount.user_id == user.id).order_by(EmailAccount.created_at).all()
    return [serialize_account(row) for row in rows]


@router.post('', status_code=201)
def create_imap_account(payload: ImapAccountCreate, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    try:
        clean = mail_accounts.validate_imap_settings(
            email_address=payload.email_address,
            smtp_host=payload.smtp_host,
            smtp_port=payload.smtp_port,
            smtp_security=payload.smtp_security,
            imap_host=payload.imap_host,
            imap_port=payload.imap_port,
            imap_security=payload.imap_security,
            username=payload.username or payload.email_address,
            password=payload.password,
            display_name=payload.display_name,
        )
    except mail_accounts.MailError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    existing = (
        db.query(EmailAccount)
        .filter(EmailAccount.user_id == user.id, EmailAccount.provider == 'imap_smtp', EmailAccount.email_address == clean['email_address'])
        .first()
    )
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='That mailbox is already connected.')
    account = EmailAccount(
        user_id=user.id,
        provider='imap_smtp',
        email_address=clean['email_address'],
        display_name=clean['display_name'] or clean['email_address'],
        status='connected',
        credentials_encrypted=encrypt_json({'smtp_password': payload.password, 'imap_password': payload.password}),
        scopes='IMAP/SMTP',
        smtp_host=clean['smtp_host'],
        smtp_port=clean['smtp_port'],
        smtp_security=clean['smtp_security'],
        imap_host=clean['imap_host'],
        imap_port=clean['imap_port'],
        imap_security=clean['imap_security'],
        username=clean['username'],
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    audit.record(db, user.id, 'email_account.connected', entity_type='email_account', entity_id=account.id,
                 summary='IMAP/SMTP account connected.')
    db.commit()
    return serialize_account(account)


@router.post('/oauth/{provider}/start')
def oauth_start(provider: str, response: Response, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    try:
        url, nonce = oauth.start(provider, user, db)
    except (oauth.OAuthError, mail_accounts.MailError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    response.set_cookie(
        OAUTH_COOKIE, nonce, max_age=600, httponly=True, samesite='lax',
        secure=get_settings().cookie_secure, path='/',
    )
    return {'authorization_url': url}


@router.get('/oauth/{provider}/callback')
def oauth_callback(
    provider: str,
    request: Request,
    code: str = Query(''),
    state: str = Query(''),
    error: str = Query(''),
    db: Session = Depends(get_db),
) -> RedirectResponse:
    origin = get_settings().public_origin
    if error:
        response = RedirectResponse(origin + '/email?oauth_error=' + quote('The provider declined or cancelled the sign-in.'), status_code=303)
        response.delete_cookie(OAUTH_COOKIE, path='/')
        return response
    try:
        account = oauth.exchange(provider, code, state, db, browser_nonce=request.cookies.get(OAUTH_COOKIE, ''))
    except (oauth.OAuthError, mail_accounts.MailError) as exc:
        response = RedirectResponse(origin + '/email?oauth_error=' + quote(str(exc)[:200]), status_code=303)
        response.delete_cookie(OAUTH_COOKIE, path='/')
        return response
    audit.record(db, account.user_id, 'email_account.connected', entity_type='email_account', entity_id=account.id,
                 summary=f'{provider} mailbox connected.')
    db.commit()
    response = RedirectResponse(origin + '/email?connected=' + quote(provider), status_code=303)
    response.delete_cookie(OAUTH_COOKIE, path='/')
    return response


@router.post('/{account_id}/sync')
def sync_account(account_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    account = owned_account(db, user, account_id)
    try:
        return inbox.sync_account(db, user, account)
    except mail_accounts.MailError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None


@router.delete('/{account_id}', status_code=204)
def disconnect_account(account_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> Response:
    account = owned_account(db, user, account_id)
    provider = account.provider
    revoked = False
    try:
        revoked = mail_accounts.revoke_remote(account)
    except Exception:  # revoking at the provider is best effort
        revoked = False
    db.query(Profile).filter(Profile.user_id == user.id, Profile.email_account_id == account.id).update(
        {Profile.email_account_id: None}, synchronize_session=False
    )
    db.query(Campaign).filter(Campaign.user_id == user.id, Campaign.email_account_id == account.id).update(
        {Campaign.email_account_id: None}, synchronize_session=False
    )
    db.delete(account)
    db.commit()
    audit.record(db, user.id, 'email_account.disconnected', entity_type='email_account', entity_id=account_id,
                 summary=f'{provider} mailbox disconnected; stored credentials deleted' + ('; provider grant revoked.' if revoked else '.'))
    db.commit()
    return Response(status_code=204)
