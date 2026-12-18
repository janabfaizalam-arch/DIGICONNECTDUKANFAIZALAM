-- WhatsApp V2 · Phase 2 — reconcile the repository with production (additive)
--
-- Production's whatsapp_conversations was created before
-- 20261118120000_whatsapp_shared_inbox.sql (that migration is not in the live
-- migration history; its `create table if not exists` never ran there). The
-- live table has columns the repository never declared:
--   last_message_preview text, lead_id uuid → leads, tags text[] not null
-- and no `last_message`. Application code now writes `last_message_preview`
-- (src/lib/whatsapp/conversation-columns.ts).
--
-- On production every statement below is a no-op. On a database built from
-- this repository it adds the production columns, so both behave the same.
--
-- ROLLBACK (only on a database where this migration added them — never on
-- production, where they hold live data):
--   alter table public.whatsapp_conversations drop column if exists tags;
--   alter table public.whatsapp_conversations drop column if exists lead_id;
--   alter table public.whatsapp_conversations drop column if exists last_message_preview;

alter table public.whatsapp_conversations
  add column if not exists last_message_preview text;

alter table public.whatsapp_conversations
  add column if not exists lead_id uuid references public.leads(id) on delete set null;

alter table public.whatsapp_conversations
  add column if not exists tags text[] not null default '{}'::text[];

create index if not exists whatsapp_conversations_lead_idx
  on public.whatsapp_conversations (lead_id)
  where lead_id is not null;

comment on column public.whatsapp_conversations.last_message_preview is
  'Last message text shown in the Shared Inbox list (production name; see conversation-columns.ts).';
