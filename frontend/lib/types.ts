export interface User {
  id: number;
  email: string;
  display_name: string;
  created_at: string;
}

export interface AuthMe {
  user: User;
  csrf_token: string;
  oauth: { gmail_configured: boolean; microsoft_configured: boolean };
  registration_allowed: boolean;
}

export interface AuthStatus {
  needs_setup: boolean;
  authenticated: boolean;
  registration_allowed: boolean;
}

export interface EmailAccount {
  id: number;
  provider: 'gmail' | 'graph' | 'imap_smtp';
  email_address: string;
  display_name: string;
  status: 'connected' | 'error' | 'revoked';
  scopes: string;
  last_sync_at: string | null;
  last_error: string;
  has_credentials: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_security: string;
  imap_host: string;
  imap_port: number;
  imap_security: string;
  username: string;
  created_at: string;
}

export interface Profile {
  id: number;
  name: string;
  primary_email: string;
  extra_emails: string[];
  aliases: string[];
  phone_numbers: string[];
  jurisdiction: string;
  country: string;
  city: string;
  region: string;
  address_line1: string;
  address_line2: string;
  postal_code: string;
  other_info: Record<string, string>;
  reply_only: boolean;
  alias_domain: string;
  email_account_id: number | null;
  email_account: { id: number; email_address: string; provider: string; status: string } | null;
  created_at: string;
  updated_at: string;
}

export interface Jurisdiction {
  key: string;
  label: string;
  law: string;
  law_name: string;
  country: string;
  regional: boolean;
}

export interface Broker {
  key: string;
  name: string;
  alias: string;
  email: string;
  website: string;
  rights_url: string;
  source: string;
  category: string;
  category_label: string;
  countries: string[];
  jurisdictions: string[];
  email_optout: boolean;
  online_form: boolean;
  gdpr_request: boolean;
  ccpa_request: boolean;
  other_mechanisms: string[];
  methods: string[];
  request_subject: string;
  business: boolean;
  platform: boolean;
  carrier: boolean;
  evidence_url: string;
  checked: string;
  status: string;
  request_ref: string;
  eligible: boolean | null;
}

export interface BrokerFacets {
  countries: string[];
  jurisdictions: string[];
  categories: { key: string; label: string }[];
  methods: { key: string; label: string }[];
}

export interface BrokerList {
  total: number;
  page: number;
  pages: number;
  page_size: number;
  items: Broker[];
  facets: BrokerFacets;
}

export interface Meta {
  jurisdictions: Jurisdiction[];
  oauth: { gmail_configured: boolean; microsoft_configured: boolean };
}

export interface CampaignItem {
  id: number;
  campaign_id: number;
  broker_key: string;
  broker_name: string;
  request_ref: string | null;
  channel: 'email' | 'form';
  subject: string;
  body: string;
  state: string;
  reason: string;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
  display_state: string;
  due_at: string | null;
  pending_followups: string[];
  broker_email: string;
  broker_website: string;
  broker_rights_url: string;
  answers: string[];
  log: string[];
  verified: boolean;
  can_edit: boolean;
  can_send: boolean;
  can_mark_submitted: boolean;
}

export interface Campaign {
  id: number;
  name: string;
  status: string;
  profile_id: number;
  profile_name: string;
  email_account_id: number | null;
  email_address: string;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  counts: Record<string, number>;
  item_count: number;
  items: CampaignItem[];
  skipped?: { broker_key: string; broker_name: string; reason: string; ref: string }[];
}

export interface CampaignSummary {
  id: number;
  name: string;
  status: string;
  profile_id: number;
  profile_name: string;
  email_account_id: number | null;
  email_address: string;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  item_count: number;
  counts: Record<string, number>;
}

export interface RequestRow {
  ref: string;
  broker_key: string;
  broker_name: string;
  broker_email: string;
  broker_website: string;
  broker_rights_url: string;
  raw_state: string;
  display_state: string;
  status: string;
  channel: 'email' | 'form';
  subject: string;
  body: string;
  sent_at: string | null;
  due_at: string | null;
  their_ref: string;
  answers: string[];
  log: string[];
  pending_followups: string[];
  form_check?: FormCheck | null;
  profile_id?: number;
  profile_name?: string;
  verified?: boolean;
  campaign?: { campaign_id: number; campaign_name: string } | null;
}

export interface FormCheck {
  url: string;
  made_with: string;
  needs: string[];
  may_need: string[];
  optional: string[];
  requirements_verified: boolean;
  checked: string;
  meaning: string;
  email_check?: boolean;
  phone_check?: boolean;
  fields?: { label: string; type?: string; required?: string; asks?: string }[];
}

export interface CarrierStep {
  do: string;
  where: string;
}

export interface CarrierRow {
  key: string;
  name: string;
  yours: boolean;
  phone: string;
  covers: string[];
  letter_to: string;
  form: string;
  form_needs: string;
  download_your_data: string;
  steps: CarrierStep[];
}

export interface CarrierListing {
  carriers: CarrierRow[];
  not_on_the_list_yet: { name: string; why: string }[];
}

export interface CarrierChoiceResult {
  carrier: string;
  yours: boolean;
  request: RequestRow | null;
  listing: CarrierListing;
}

export interface QueuedMail {
  ref: string;
  label: string;
  subject: string;
  body: string;
  to: string;
  broker_name: string;
}

export interface RequestsResponse {
  profile_id: number;
  profile_name: string;
  requests: RequestRow[];
  queued_mail: QueuedMail[];
  to_read: string[];
  verified: string[];
  counts: Record<string, number>;
}

export interface Message {
  id: number;
  profile_id: number | null;
  campaign_id: number | null;
  account_id: number | null;
  request_ref: string | null;
  broker_key: string | null;
  broker_name: string;
  direction: 'inbound' | 'outbound';
  source: string;
  message_id: string;
  sender: string;
  recipients: string[];
  subject: string;
  body_text: string;
  received_at: string | null;
  classification: string;
  engine_action: string;
  needs_attention: boolean;
  handled_at: string | null;
  created_at: string;
}

export interface Dashboard {
  totals: {
    brokers_identified: number;
    requests_generated: number;
    requests_sent: number;
    requests_pending: number;
    confirmed_removals: number;
    independently_verified: number;
    failed_requests: number;
    responses_requiring_attention: number;
    opt_out_unconfirmed: number;
    refused_requests: number;
    queued_followups: number;
  };
  pipeline: Record<string, number>;
  upcoming_followups: {
    ref: string;
    profile_id: number;
    profile_name: string;
    broker_name: string;
    status: string;
    due_at: string;
    overdue: boolean;
  }[];
  attention_items: {
    id: number;
    broker_name: string;
    subject: string;
    classification: string;
    engine_action: string;
    received_at: string | null;
    request_ref: string | null;
    profile_id: number | null;
  }[];
  recent_requests: {
    ref: string;
    profile_id: number;
    profile_name: string;
    broker_name: string;
    status: string;
    display_state: string;
    sent_at: string | null;
    due_at: string | null;
  }[];
  recent_activity: {
    id: number;
    action: string;
    summary: string;
    profile_id: number | null;
    created_at: string;
  }[];
  campaigns_active: number;
  email_accounts: { total: number; connected: number };
  unread_notifications: number;
  has_profiles: boolean;
  has_email_accounts: boolean;
}

export interface AuditLog {
  id: number;
  action: string;
  profile_id: number | null;
  entity_type: string;
  entity_id: string;
  summary: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ActivityResponse {
  total: number;
  page: number;
  pages: number;
  page_size: number;
  items: AuditLog[];
}

export interface Notification {
  id: number;
  kind: string;
  title: string;
  body: string;
  link: string;
  profile_id: number | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationsResponse {
  unread: number;
  items: Notification[];
}

export interface Automation {
  inbox_sync_enabled: boolean;
  sync_interval_minutes: number;
  followups_enabled: boolean;
  auto_send_followups: boolean;
  notifications_enabled: boolean;
  updated_at: string;
}
