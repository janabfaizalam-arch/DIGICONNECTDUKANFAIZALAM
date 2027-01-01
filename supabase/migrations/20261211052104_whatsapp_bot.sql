-- WhatsApp V2 · Phase 3 — chatbot state and audit log (additive)
--
-- 1. whatsapp_conversations gets the bot's state for that customer:
--      bot_state        active | handed_over | paused
--      bot_paused_until when paused, until when
--      handover_reason  why a human took over (reason code, no message text)
--      handover_at      when
--      bot_context      small JSON the bot keeps between turns (e.g. how many
--                       messages in a row it did not understand)
--    Defaults keep every existing conversation exactly as it is: the bot is
--    still off until WHATSAPP_BOT_ENABLED=on.
--
-- 2. whatsapp_bot_interactions: one row per inbound message the bot looked at.
--    Unique on the inbound wamid, so a redelivered webhook can never make the
--    bot answer twice. Holds intent, source (rule / ai / fallback), confidence,
--    guardrail flags, model and latency — reason codes only; the reply text
--    lives in whatsapp_messages like every other outbound message.
--
-- RLS: admins read; writes are service_role only.
--
-- ROLLBACK:
--   drop table if exists public.whatsapp_bot_interactions;
--   alter table public.whatsapp_conversations
--     drop column if exists bot_context, drop column if exists handover_at,
--     drop column if exists handover_reason, drop column if exists bot_paused_until,
--     drop column if exists bot_state;

alter table public.whatsapp_conversations
  add column if not exists bot_state text not null default 'active';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'whatsapp_conversations_bot_state_check'
      and conrelid = 'public.whatsapp_conversations'::regclass
  ) then
    alter table public.whatsapp_conversations
      add constraint whatsapp_conversations_bot_state_check
      check (bot_state in ('active', 'handed_over', 'paused'));
  end if;
end $$;

alter table public.whatsapp_conversations
  add column if not exists bot_paused_until timestamptz;

alter table public.whatsapp_conversations
  add column if not exists handover_reason text;

alter table public.whatsapp_conversations
  add column if not exists handover_at timestamptz;

alter table public.whatsapp_conversations
  add column if not exists bot_context jsonb not null default '{}'::jsonb;

create index if not exists whatsapp_conversations_bot_state_idx
  on public.whatsapp_conversations (bot_state)
  where bot_state <> 'active';

create table if not exists public.whatsapp_bot_interactions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.whatsapp_conversations(id) on delete cascade,
  inbound_meta_message_id text not null,
  status text not null default 'processing'
    check (status in ('processing', 'replied', 'handed_over', 'skipped', 'failed')),
  intent text,
  source text check (source in ('rule', 'ai', 'fallback')),
  confidence numeric(4, 3) check (confidence is null or (confidence >= 0 and confidence <= 1)),
  skip_reason text,
  guardrail_flags text[] not null default '{}'::text[],
  ai_model text,
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  reply_message_id uuid references public.whatsapp_messages(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint whatsapp_bot_interactions_inbound_key unique (inbound_meta_message_id)
);

create index if not exists whatsapp_bot_interactions_conv_idx
  on public.whatsapp_bot_interactions (conversation_id, created_at desc);

create index if not exists whatsapp_bot_interactions_source_day_idx
  on public.whatsapp_bot_interactions (source, created_at desc);

comment on table public.whatsapp_bot_interactions is
  'Audit log of WhatsApp chatbot decisions, one per inbound message. Reason codes only, no message text. service_role writes.';

alter table public.whatsapp_bot_interactions enable row level security;

drop policy if exists "Admins read whatsapp bot interactions" on public.whatsapp_bot_interactions;
create policy "Admins read whatsapp bot interactions" on public.whatsapp_bot_interactions
  for select using (public.is_admin_role());

revoke all on table public.whatsapp_bot_interactions from anon;
revoke insert, update, delete, truncate on table public.whatsapp_bot_interactions from authenticated;
