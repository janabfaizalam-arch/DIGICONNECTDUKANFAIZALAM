-- Make whatsapp_contact_consents the table the code has always queried.
--
-- The live table was created by hand with `consent_type` / `status` / `source`.
-- Every one of the four places the app touches consents asks for
-- `consent_scope` / `consent_status` / `consent_source` instead — the names in
-- 20261118120000_whatsapp_shared_inbox.sql, which was never applied here and
-- could not have fixed this anyway: its `create table if not exists` is a no-op
-- against a table that already exists under another shape.
--
-- So every consent read and write has been failing with Postgres 42703:
--
--   * a broadcast refuses outright, because runBroadcast will not guess
--     "nobody opted out" from an unreadable consent table — it has never been
--     able to queue a single message;
--   * a "STOP" reply is not recorded, because that upsert's error is not
--     checked, so the opt-out is accepted on screen and lost;
--   * the inbox's marketing opt-out check reads nothing and treats everyone as
--     contactable.
--
-- The table is empty, so this renames rather than migrates. Renaming carries
-- the unique index and the check constraints with it, which is why the checks
-- are redefined rather than recreated.

-- 1. The three names the code uses.
alter table public.whatsapp_contact_consents
  rename column consent_type to consent_scope;

alter table public.whatsapp_contact_consents
  rename column status to consent_status;

alter table public.whatsapp_contact_consents
  rename column source to consent_source;

-- 2. `pending` is a real state in the app's vocabulary: a number we hold with
--    no decision recorded either way, which is not the same as opted in.
alter table public.whatsapp_contact_consents
  drop constraint if exists whatsapp_contact_consents_status_check;

alter table public.whatsapp_contact_consents
  add constraint whatsapp_contact_consents_consent_status_check
  check (consent_status in ('opted_in', 'opted_out', 'pending'));

alter table public.whatsapp_contact_consents
  alter column consent_status set default 'pending';

alter table public.whatsapp_contact_consents
  rename constraint whatsapp_contact_consents_consent_type_check
  to whatsapp_contact_consents_consent_scope_check;

alter table public.whatsapp_contact_consents
  alter column consent_scope set default 'service';

-- 3. The source is written by every path that records a consent, but a row
--    inserted without one should be a row with an unknown source, not a failed
--    write that drops somebody's opt-out.
alter table public.whatsapp_contact_consents
  alter column consent_source drop not null;

-- 4. The columns the opt-out path writes and the table does not have, so the
--    upsert in inbox-storage.ts stops being rejected for the unknown ones.
alter table public.whatsapp_contact_consents
  add column if not exists customer_id uuid references public.customers(id) on delete set null;

alter table public.whatsapp_contact_consents
  add column if not exists consent_timestamp timestamptz not null default timezone('utc', now());

alter table public.whatsapp_contact_consents
  add column if not exists collected_by uuid references auth.users(id) on delete set null;

-- Proof of what was agreed, kept for DPDP: for a STOP reply, the message id.
alter table public.whatsapp_contact_consents
  add column if not exists evidence_reference text;

-- 5. supabase-js resolves `onConflict: "phone_number,consent_scope"` by
--    columns, so the rename already made the upsert work; this only stops the
--    index being named after a column that no longer exists.
alter table public.whatsapp_contact_consents
  rename constraint whatsapp_contact_consents_phone_type_key
  to whatsapp_contact_consents_phone_scope_key;

create index if not exists whatsapp_contact_consents_customer_idx
  on public.whatsapp_contact_consents (customer_id);

comment on table public.whatsapp_contact_consents is
  'DPDP consent store for service and promotional WhatsApp contact permissions. Column names match the application''s queries; see 20261205064500.';
