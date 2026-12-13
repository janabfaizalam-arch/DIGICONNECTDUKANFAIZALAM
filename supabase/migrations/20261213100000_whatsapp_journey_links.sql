-- WhatsApp → website application journey.
--
-- The WhatsApp bot asks a customer which service they want and their name,
-- then sends them a personal link (https://<site>/w/<token>). The token itself
-- is never stored: only its SHA-256 hash. Opening the link signs the customer
-- in (the link was delivered only to that WhatsApp number, so possession
-- proves the number, as a WhatsApp OTP would) and lands them on the existing
-- /apply/<service> page, prefilled. When the application is paid, the journey
-- row is linked to it, the CRM lead is marked won and the team is assigned.
--
-- Service-role only: no RLS policy grants anon/authenticated access.

create table if not exists public.whatsapp_journey_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  conversation_id uuid,
  lead_id uuid,
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  customer_name text not null default '',
  service_slug text not null,
  service_title text not null default '',
  language text not null default 'hinglish' check (language in ('hinglish', 'hi', 'en')),
  status text not null default 'sent'
    check (status in ('sent', 'opened', 'paid', 'expired', 'revoked')),
  expires_at timestamptz not null,
  signin_expires_at timestamptz not null,
  signin_used_at timestamptz,
  signed_in_user_id uuid references auth.users (id) on delete set null,
  opened_at timestamptz,
  open_count integer not null default 0,
  application_ids uuid[] not null default '{}',
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists whatsapp_journey_links_mobile_idx
  on public.whatsapp_journey_links (mobile, created_at desc);
create index if not exists whatsapp_journey_links_user_idx
  on public.whatsapp_journey_links (signed_in_user_id, created_at desc);
create index if not exists whatsapp_journey_links_conversation_idx
  on public.whatsapp_journey_links (conversation_id);

alter table public.whatsapp_journey_links enable row level security;

revoke all on public.whatsapp_journey_links from anon, authenticated;
grant all on public.whatsapp_journey_links to service_role;

comment on table public.whatsapp_journey_links is
  'Personal WhatsApp → /apply links. Stores only the token hash. Service-role only.';
