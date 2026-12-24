"""Request payloads. Responses are plain dictionaries produced by the services."""

from __future__ import annotations

from pydantic import BaseModel, Field


class Credentials(BaseModel):
    email: str
    password: str
    display_name: str = ''


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


class ProfilePayload(BaseModel):
    name: str
    primary_email: str
    jurisdiction: str
    extra_emails: list[str] = Field(default_factory=list)
    aliases: list[str] = Field(default_factory=list)
    phone_numbers: list[str] = Field(default_factory=list)
    country: str = ''
    city: str = ''
    region: str = ''
    address_line1: str = ''
    address_line2: str = ''
    postal_code: str = ''
    other_info: dict[str, str] = Field(default_factory=dict)
    reply_only: bool = False
    alias_domain: str = ''
    email_account_id: int | None = None


class ProfileUpdate(BaseModel):
    name: str | None = None
    primary_email: str | None = None
    jurisdiction: str | None = None
    extra_emails: list[str] | None = None
    aliases: list[str] | None = None
    phone_numbers: list[str] | None = None
    country: str | None = None
    city: str | None = None
    region: str | None = None
    address_line1: str | None = None
    address_line2: str | None = None
    postal_code: str | None = None
    other_info: dict[str, str] | None = None
    reply_only: bool | None = None
    alias_domain: str | None = None
    email_account_id: int | None = None


class ImapAccountCreate(BaseModel):
    email_address: str
    display_name: str = ''
    username: str = ''
    password: str
    smtp_host: str
    smtp_port: int = 587
    smtp_security: str = 'starttls'
    imap_host: str
    imap_port: int = 993
    imap_security: str = 'ssl'


class CampaignCreate(BaseModel):
    profile_id: int
    email_account_id: int
    name: str = ''
    broker_keys: list[str] = Field(default_factory=list)


class CampaignItemUpdate(BaseModel):
    subject: str | None = None
    body: str | None = None


class CampaignSend(BaseModel):
    item_ids: list[int] | None = None


class FormSubmitted(BaseModel):
    item_ids: list[int] = Field(default_factory=list)


class ManualReply(BaseModel):
    text: str
    automatic: bool = False


class VerificationCreate(BaseModel):
    note: str = ''


class FormProblemPayload(BaseModel):
    reason: str


class FormCheckPayload(BaseModel):
    url: str = ''


class CarrierChoice(BaseModel):
    phone: str | None = None
    drop: bool = False


class ImportStatePayload(BaseModel):
    state: dict
    email_account_id: int | None = None


class AutomationPayload(BaseModel):
    inbox_sync_enabled: bool | None = None
    sync_interval_minutes: int | None = None
    followups_enabled: bool | None = None
    auto_send_followups: bool | None = None
    notifications_enabled: bool | None = None


class AccountDelete(BaseModel):
    password: str
    confirm_text: str
