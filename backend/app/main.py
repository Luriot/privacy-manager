"""FastAPI application entry point."""

from __future__ import annotations

import logging
import time

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from . import engine_adapter
from .config import get_settings
from .crypto import CryptoError
from .mail.accounts import MailError
from .mail.oauth import OAuthError
from .routers import (
    activity,
    auth,
    brokers,
    carriers,
    campaigns,
    dashboard,
    email_accounts,
    inbox,
    meta,
    profiles,
    requests,
    settings as settings_router,
)

log = logging.getLogger('privacy_manager')

settings = get_settings()
app = FastAPI(
    title='Privacy Manager API',
    version='0.1.0',
    docs_url='/api/docs' if settings.environment != 'production' else None,
    redoc_url=None,
    openapi_url='/api/openapi.json' if settings.environment != 'production' else None,
)


@app.middleware('http')
async def security_headers(request: Request, call_next):
    started = time.monotonic()
    response = await call_next(request)
    response.headers.setdefault('X-Content-Type-Options', 'nosniff')
    response.headers.setdefault('X-Frame-Options', 'DENY')
    response.headers.setdefault('Referrer-Policy', 'no-referrer')
    response.headers.setdefault('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    response.headers.setdefault('Cache-Control', 'no-store')
    if settings.cookie_secure:
        response.headers.setdefault('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    if request.url.path.startswith('/api/'):
        # Method and path only; never query strings, bodies, emails or tokens.
        if request.method != 'GET' or response.status_code >= 400:
            log.info('%s %s -> %s (%.0f ms)', request.method, request.url.path, response.status_code,
                     (time.monotonic() - started) * 1000)
    return response


@app.exception_handler(engine_adapter.EngineUserError)
async def engine_error_handler(_request: Request, exc: engine_adapter.EngineUserError):
    return JSONResponse(status_code=400, content={'detail': str(exc)})


@app.exception_handler(MailError)
async def mail_error_handler(_request: Request, exc: MailError):
    return JSONResponse(status_code=400, content={'detail': str(exc)})


@app.exception_handler(OAuthError)
async def oauth_error_handler(_request: Request, exc: OAuthError):
    return JSONResponse(status_code=400, content={'detail': str(exc)})


@app.exception_handler(CryptoError)
async def crypto_error_handler(_request: Request, exc: CryptoError):
    return JSONResponse(status_code=503, content={'detail': str(exc)})


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception):
    # Never echo exception text to clients: it can contain personal data or paths.
    # Log only the class name and route; exception text can include SQL parameters or mail content.
    log.error('Unhandled %s on %s %s', type(exc).__name__, request.method, request.url.path)
    return JSONResponse(status_code=500, content={'detail': 'An internal error occurred. Check the server logs.'})


for router in (
    auth.router,
    meta.router,
    profiles.router,
    carriers.router,
    brokers.router,
    campaigns.router,
    requests.router,
    inbox.router,
    dashboard.router,
    activity.router,
    email_accounts.router,
    settings_router.router,
):
    app.include_router(router)
