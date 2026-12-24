"""Database schema. Personal data lives only in this database and in per-profile engine folders."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    """Naive UTC, stored the same way by SQLite and PostgreSQL."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = 'users'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(120), default='')
    password_hash: Mapped[str] = mapped_column(String(512))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    profiles: Mapped[list['Profile']] = relationship(back_populates='user', cascade='all, delete-orphan')
    email_accounts: Mapped[list['EmailAccount']] = relationship(back_populates='user', cascade='all, delete-orphan')


class SessionToken(Base):
    __tablename__ = 'sessions'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    csrf_token: Mapped[str] = mapped_column(String(128))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class OAuthState(Base):
    __tablename__ = 'oauth_states'

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    provider: Mapped[str] = mapped_column(String(20))
    code_verifier: Mapped[str] = mapped_column(String(256), default='')
    browser_hash: Mapped[str] = mapped_column(String(64), default='', server_default='')
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)


class EmailAccount(Base):
    __tablename__ = 'email_accounts'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    provider: Mapped[str] = mapped_column(String(20))  # gmail | graph | imap_smtp
    email_address: Mapped[str] = mapped_column(String(320), index=True)
    display_name: Mapped[str] = mapped_column(String(120), default='')
    status: Mapped[str] = mapped_column(String(20), default='connected')  # connected | error | revoked
    credentials_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    scopes: Mapped[str] = mapped_column(Text, default='')
    token_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    smtp_host: Mapped[str] = mapped_column(String(255), default='')
    smtp_port: Mapped[int] = mapped_column(Integer, default=587)
    smtp_security: Mapped[str] = mapped_column(String(20), default='starttls')
    imap_host: Mapped[str] = mapped_column(String(255), default='')
    imap_port: Mapped[int] = mapped_column(Integer, default=993)
    imap_security: Mapped[str] = mapped_column(String(20), default='ssl')
    username: Mapped[str] = mapped_column(String(320), default='')
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_error: Mapped[str] = mapped_column(Text, default='')
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    user: Mapped['User'] = relationship(back_populates='email_accounts')

    @property
    def has_credentials(self) -> bool:
        return bool(self.credentials_encrypted)


class Profile(Base):
    __tablename__ = 'profiles'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    name: Mapped[str] = mapped_column(String(200))
    primary_email: Mapped[str] = mapped_column(String(320))
    extra_emails: Mapped[list] = mapped_column(JSON, default=list)
    aliases: Mapped[list] = mapped_column(JSON, default=list)
    phone_numbers: Mapped[list] = mapped_column(JSON, default=list)
    jurisdiction: Mapped[str] = mapped_column(String(60))
    country: Mapped[str] = mapped_column(String(120), default='')
    city: Mapped[str] = mapped_column(String(120), default='')
    region: Mapped[str] = mapped_column(String(120), default='')
    address_line1: Mapped[str] = mapped_column(String(200), default='')
    address_line2: Mapped[str] = mapped_column(String(200), default='')
    postal_code: Mapped[str] = mapped_column(String(30), default='')
    other_info: Mapped[dict] = mapped_column(JSON, default=dict)
    reply_only: Mapped[bool] = mapped_column(Boolean, default=False)
    alias_domain: Mapped[str] = mapped_column(String(255), default='', server_default='')
    email_account_id: Mapped[int | None] = mapped_column(
        ForeignKey('email_accounts.id', ondelete='SET NULL'), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    user: Mapped['User'] = relationship(back_populates='profiles')
    email_account: Mapped['EmailAccount | None'] = relationship()


class Campaign(Base):
    __tablename__ = 'campaigns'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey('profiles.id', ondelete='CASCADE'), index=True)
    email_account_id: Mapped[int | None] = mapped_column(
        ForeignKey('email_accounts.id', ondelete='SET NULL'), nullable=True
    )
    email_address: Mapped[str] = mapped_column(String(320), default='')
    name: Mapped[str] = mapped_column(String(160))
    status: Mapped[str] = mapped_column(String(20), default='draft')  # draft | active | completed | cancelled
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    profile: Mapped['Profile'] = relationship()
    email_account: Mapped['EmailAccount | None'] = relationship()
    items: Mapped[list['CampaignItem']] = relationship(
        back_populates='campaign', cascade='all, delete-orphan', order_by='CampaignItem.broker_name'
    )


class CampaignItem(Base):
    __tablename__ = 'campaign_items'
    __table_args__ = (UniqueConstraint('campaign_id', 'broker_key', name='uq_campaign_broker'),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    campaign_id: Mapped[int] = mapped_column(ForeignKey('campaigns.id', ondelete='CASCADE'), index=True)
    broker_key: Mapped[str] = mapped_column(String(160))
    broker_name: Mapped[str] = mapped_column(String(200))
    request_ref: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    channel: Mapped[str] = mapped_column(String(20), default='email')  # email | form
    subject: Mapped[str] = mapped_column(Text, default='')
    body: Mapped[str] = mapped_column(Text, default='')
    state: Mapped[str] = mapped_column(String(30), default='generated')
    reason: Mapped[str] = mapped_column(Text, default='')
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    campaign: Mapped['Campaign'] = relationship(back_populates='items')


class EmailMessage(Base):
    __tablename__ = 'email_messages'
    __table_args__ = (UniqueConstraint('account_id', 'message_id', name='uq_account_message'),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    profile_id: Mapped[int | None] = mapped_column(
        ForeignKey('profiles.id', ondelete='CASCADE'), nullable=True, index=True
    )
    campaign_id: Mapped[int | None] = mapped_column(
        ForeignKey('campaigns.id', ondelete='SET NULL'), nullable=True
    )
    account_id: Mapped[int | None] = mapped_column(
        ForeignKey('email_accounts.id', ondelete='SET NULL'), nullable=True
    )
    request_ref: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    broker_key: Mapped[str | None] = mapped_column(String(160), nullable=True)
    broker_name: Mapped[str] = mapped_column(String(200), default='')
    direction: Mapped[str] = mapped_column(String(12), default='inbound')  # inbound | outbound
    source: Mapped[str] = mapped_column(String(20), default='mailbox')  # mailbox | manual | campaign
    message_id: Mapped[str] = mapped_column(String(512))
    thread_id: Mapped[str] = mapped_column(String(512), default='')
    sender: Mapped[str] = mapped_column(String(320), default='')
    recipients: Mapped[list] = mapped_column(JSON, default=list)
    subject: Mapped[str] = mapped_column(Text, default='')
    body_text: Mapped[str] = mapped_column(Text, default='')
    received_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    classification: Mapped[str] = mapped_column(String(40), default='')
    engine_action: Mapped[str] = mapped_column(Text, default='')
    needs_attention: Mapped[bool] = mapped_column(Boolean, default=False)
    handled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class RemovalVerification(Base):
    __tablename__ = 'removal_verifications'
    __table_args__ = (UniqueConstraint('profile_id', 'request_ref', name='uq_verified_request'),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey('profiles.id', ondelete='CASCADE'), index=True)
    request_ref: Mapped[str] = mapped_column(String(40))
    note: Mapped[str] = mapped_column(Text, default='')
    verified_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuditLog(Base):
    __tablename__ = 'audit_logs'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    profile_id: Mapped[int | None] = mapped_column(
        ForeignKey('profiles.id', ondelete='CASCADE'), nullable=True, index=True
    )
    action: Mapped[str] = mapped_column(String(80), index=True)
    entity_type: Mapped[str] = mapped_column(String(40), default='')
    entity_id: Mapped[str] = mapped_column(String(80), default='')
    summary: Mapped[str] = mapped_column(Text, default='')
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class Notification(Base):
    __tablename__ = 'notifications'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    profile_id: Mapped[int | None] = mapped_column(
        ForeignKey('profiles.id', ondelete='CASCADE'), nullable=True
    )
    kind: Mapped[str] = mapped_column(String(40), default='info')
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default='')
    link: Mapped[str] = mapped_column(String(255), default='')
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class AutomationSetting(Base):
    __tablename__ = 'automation_settings'

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), unique=True, index=True)
    inbox_sync_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    sync_interval_minutes: Mapped[int] = mapped_column(Integer, default=60)
    followups_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    auto_send_followups: Mapped[bool] = mapped_column(Boolean, default=False)
    notifications_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
