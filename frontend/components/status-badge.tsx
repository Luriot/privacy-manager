import { Badge, type BadgeProps } from '@/components/ui/badge';

type Variant = BadgeProps['variant'];

const REQUEST_STATUS: Record<string, { label: string; variant: Variant }> = {
  generated: { label: 'Generated · not sent', variant: 'secondary' },
  draft: { label: 'Generated · not sent', variant: 'secondary' },
  form_ready: { label: 'Form sheet ready', variant: 'warning' },
  awaiting_response: { label: 'Sent · awaiting reply', variant: 'info' },
  response_received: { label: 'Response received', variant: 'info' },
  followup_ready: { label: 'Follow-up ready', variant: 'warning' },
  accepted: { label: 'Broker says removed', variant: 'success' },
  confirmed: { label: 'Independently verified', variant: 'success' },
  opt_out: { label: 'Opted out · deletion unconfirmed', variant: 'warning' },
  refused: { label: 'Refused', variant: 'danger' },
  failed: { label: 'Bounced · not delivered', variant: 'danger' },
  needs_attention: { label: 'Needs attention', variant: 'danger' },
  cancelled: { label: 'Cancelled', variant: 'muted' },
  closed: { label: 'Closed', variant: 'muted' },
  not_contacted: { label: 'Not contacted', variant: 'muted' },
  unknown: { label: 'Unknown', variant: 'muted' },
};

const CAMPAIGN_STATUS: Record<string, { label: string; variant: Variant }> = {
  draft: { label: 'Draft · not sent', variant: 'secondary' },
  active: { label: 'Active', variant: 'info' },
  completed: { label: 'Completed', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'muted' },
};

const CLASSIFICATION: Record<string, { label: string; variant: Variant }> = {
  received: { label: 'Receipt', variant: 'info' },
  done: { label: 'Says deleted', variant: 'success' },
  no_record: { label: 'No record', variant: 'success' },
  suppressed: { label: 'Opted out', variant: 'warning' },
  wants_id: { label: 'Asks for ID', variant: 'danger' },
  wants_details: { label: 'Asks for details', variant: 'danger' },
  use_form: { label: 'Wants a form', variant: 'warning' },
  click_link: { label: 'Link confirmation', variant: 'warning' },
  refused: { label: 'Refused', variant: 'danger' },
  bounced: { label: 'Bounced', variant: 'danger' },
  moved: { label: 'New address', variant: 'warning' },
  unclear: { label: 'Unclear', variant: 'warning' },
  unconfirmed: { label: 'Needs review', variant: 'warning' },
  stranger: { label: 'Unknown sender', variant: 'warning' },
  unreadable: { label: 'Unreadable', variant: 'warning' },
  partial: { label: 'Partial answer', variant: 'warning' },
  sent: { label: 'Sent', variant: 'secondary' },
  followup_sent: { label: 'Follow-up sent', variant: 'secondary' },
  form_submitted: { label: 'Form submitted', variant: 'secondary' },
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const info = REQUEST_STATUS[status] || { label: status.replace(/_/g, ' '), variant: 'muted' as Variant };
  return (
    <Badge variant={info.variant} className={className}>
      {info.label}
    </Badge>
  );
}

export function CampaignBadge({ status }: { status: string }) {
  const info = CAMPAIGN_STATUS[status] || { label: status.replace(/_/g, ' '), variant: 'muted' as Variant };
  return <Badge variant={info.variant}>{info.label}</Badge>;
}

export function ClassificationBadge({ kind }: { kind: string }) {
  const info = CLASSIFICATION[kind] || { label: kind ? kind.replace(/_/g, ' ') : 'Unclassified', variant: 'muted' as Variant };
  return <Badge variant={info.variant}>{info.label}</Badge>;
}
