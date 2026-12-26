-- WhatsApp V2 · Phase 4 — Flow engine (additive)
--
-- 1. whatsapp_flow_definitions: one row per version of a configurable Flow.
--      key              stable name the code and admin use, e.g. 'pan_card_apply'
--      service_slug     the service it collects a request for (null = general)
--      meta_flow_id     the Flow id in WhatsApp Manager (numeric text)
--      status           draft | published | archived; at most one published
--                       version per key (partial unique index)
--      config           screens, fields, validation and routing (JSON, checked
--                       in code by validateFlowConfig before use)
--      lead_field_map   which answer becomes which CRM lead field
--    Definitions are written by service_role (admin API / seed) only; the
--    Admin Flow Builder (Phase 9) will write through a server route.
--
-- 2. whatsapp_flow_sessions: one row per Flow sent to a customer.
--      flow_token       random, unguessable; Meta echoes it on every endpoint
--                       call and on the final nfm_reply, so it is the only key
--      answers          what the customer entered so far, sensitive fields
--                       already masked by the code
--      status           sent | in_progress | completed | expired | failed
--    No phone number or document is stored here: the conversation row has the
--    number, documents never travel through a Flow.
--
-- RLS: admins read both tables; writes are service_role only.
--
-- ROLLBACK:
--   drop table if exists public.whatsapp_flow_sessions;
--   drop table if exists public.whatsapp_flow_definitions;

create table if not exists public.whatsapp_flow_definitions (
  id uuid primary key default gen_random_uuid(),
  key text not null check (key ~ '^[a-z0-9][a-z0-9_]{1,62}$'),
  version integer not null default 1 check (version >= 1),
  name text not null check (char_length(name) between 2 and 120),
  service_slug text,
  meta_flow_id text not null check (meta_flow_id ~ '^[0-9]{5,32}$'),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  cta_text text not null default 'Form bharein' check (char_length(cta_text) between 1 and 20),
  body_text text not null default 'Neeche button dabakar form bharein.' check (char_length(body_text) between 1 and 1024),
  config jsonb not null,
  lead_field_map jsonb not null default '{}'::jsonb,
  session_ttl_minutes integer not null default 1440 check (session_ttl_minutes between 10 and 10080),
  created_by uuid,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint whatsapp_flow_definitions_key_version unique (key, version)
);

create unique index if not exists whatsapp_flow_definitions_one_published
  on public.whatsapp_flow_definitions (key)
  where status = 'published';

create index if not exists whatsapp_flow_definitions_meta_flow_idx
  on public.whatsapp_flow_definitions (meta_flow_id);

create table if not exists public.whatsapp_flow_sessions (
  id uuid primary key default gen_random_uuid(),
  flow_token text not null check (char_length(flow_token) between 32 and 256),
  definition_id uuid not null references public.whatsapp_flow_definitions(id) on delete restrict,
  conversation_id uuid references public.whatsapp_conversations(id) on delete set null,
  status text not null default 'sent'
    check (status in ('sent', 'in_progress', 'completed', 'expired', 'failed')),
  current_screen text,
  answers jsonb not null default '{}'::jsonb,
  sent_message_id uuid references public.whatsapp_messages(id) on delete set null,
  lead_id uuid,
  expires_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint whatsapp_flow_sessions_token_key unique (flow_token)
);

create index if not exists whatsapp_flow_sessions_conv_idx
  on public.whatsapp_flow_sessions (conversation_id, created_at desc);

create index if not exists whatsapp_flow_sessions_open_idx
  on public.whatsapp_flow_sessions (expires_at)
  where status in ('sent', 'in_progress');

comment on table public.whatsapp_flow_definitions is
  'Configurable WhatsApp Flow definitions (screens, validation, CRM mapping). service_role writes.';
comment on table public.whatsapp_flow_sessions is
  'One row per WhatsApp Flow sent; keyed by the unguessable flow_token. Sensitive answers are masked. service_role writes.';

alter table public.whatsapp_flow_definitions enable row level security;
alter table public.whatsapp_flow_sessions enable row level security;

drop policy if exists "Admins read whatsapp flow definitions" on public.whatsapp_flow_definitions;
create policy "Admins read whatsapp flow definitions" on public.whatsapp_flow_definitions
  for select using (public.is_admin_role());

drop policy if exists "Admins read whatsapp flow sessions" on public.whatsapp_flow_sessions;
create policy "Admins read whatsapp flow sessions" on public.whatsapp_flow_sessions
  for select using (public.is_admin_role());

revoke all on table public.whatsapp_flow_definitions from anon;
revoke all on table public.whatsapp_flow_sessions from anon;
revoke insert, update, delete, truncate on table public.whatsapp_flow_definitions from authenticated;
revoke insert, update, delete, truncate on table public.whatsapp_flow_sessions from authenticated;
