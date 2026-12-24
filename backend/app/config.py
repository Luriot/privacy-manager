"""Environment-based configuration. No credential is ever hardcoded here."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=('.env', '../.env'), extra='ignore', case_sensitive=False)

    app_name: str = 'Privacy Manager'
    environment: str = 'development'
    database_url: str = 'sqlite:///./data/privacy_manager.db'
    redis_url: str = 'redis://localhost:6379/0'
    data_dir: str = './data'

    # Public origin the browser uses (Next.js frontend). OAuth callbacks go through it.
    public_base_url: str = 'http://localhost:3000'
    cookie_secure: bool = False
    session_days: int = 30
    allow_registration: bool = False

    # Optional base64 urlsafe 32-byte key. When empty a private key file is created in DATA_DIR.
    encryption_key: str = ''

    # Bring-your-own OAuth applications. Empty means that provider is not configured.
    gmail_client_id: str = ''
    gmail_client_secret: str = ''
    microsoft_client_id: str = ''
    microsoft_client_secret: str = ''
    microsoft_tenant: str = 'common'

    # Celery
    task_always_eager: bool = False
    sync_tick_minutes: int = 5
    followup_tick_minutes: int = 15

    # Security
    login_max_attempts: int = 10
    login_window_minutes: int = 5
    # Comma-separated hostnames allowed to resolve to local/private addresses (e.g. a local mail bridge).
    mail_allowed_hosts: str = ''

    @property
    def data_path(self) -> Path:
        path = Path(self.data_dir).expanduser()
        if not path.is_absolute():
            # Resolve relative to backend/ so uvicorn and the worker agree.
            path = (Path(__file__).resolve().parent.parent / path).resolve()
        return path

    @property
    def profiles_path(self) -> Path:
        return self.data_path / 'profiles'

    @property
    def public_origin(self) -> str:
        return self.public_base_url.rstrip('/')

    @property
    def google_redirect_uri(self) -> str:
        return self.public_origin + '/api/email-accounts/oauth/gmail/callback'

    @property
    def microsoft_redirect_uri(self) -> str:
        return self.public_origin + '/api/email-accounts/oauth/graph/callback'

    @property
    def gmail_configured(self) -> bool:
        return bool(self.gmail_client_id and self.gmail_client_secret)

    @property
    def microsoft_configured(self) -> bool:
        return bool(self.microsoft_client_id and self.microsoft_client_secret)


@lru_cache
def get_settings() -> Settings:
    return Settings()
