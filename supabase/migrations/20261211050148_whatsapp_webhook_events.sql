-- WhatsApp V2 · Phase 2 — durable inbound webhook queue (additive)
--
-- Every signature-verified Meta webhook payload is stored before it is
-- processed, so a failure (database hiccup, function timeout, deploy) is
-- retried by /api/cron/whatsapp-webhook-events instead of depending only on
-- Meta's redelivery. Runtime use is gated by WHATSAPP_WEBHOOK_QUEUE=on; with
-- the flag off nothing reads or writes this table.
--
-- Privacy: `payload` holds customer messages and phone numbers (the same data
-- already in whatsapp_messages). RLS: admins read only; writes are
-- service_role only. Processed rows are purged after 30 days by the cron.
-- `last_error` holds reason codes only, never message text.
--
-- ROLLBACK:
--   drop function if exists public.claim_whatsapp_webhook_events(integer, text, integer);
--   drop table if exists public.whatsapp_webhook_events;
-- (No other table references it; dropping loses only the retry log.)

create table if not exists public.whatsapp_webhook_events (
  id uuid primary key default gen_random_uuid(),
  payload_sha256 text not null,
  payload jsonb not null,
  status text not null default 'processing'
    check (status in ('processing', 'processed', 'failed', 'dead')),
  attempts integer not null default 1 check (attempts >= 0),
  max_attempts integer not null default 8 check (max_attempts between 1 and 50),
  next_attempt_at timestamptz,
  processing_owner text,
  processing_lease_until timestamptz,
  last_error text,
  summary jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default timezone('utc', now()),
  processed_at timestamptz,
  updated_at timestamptz not null default timezone('utc', now()),
  constraint whatsapp_webhook_events_payload_sha256_key unique (payload_sha256),
  constraint whatsapp_webhook_events_sha256_format check (payload_sha256 ~ '^[0-9a-f]{64}$')
);

create index if not exists whatsapp_webhook_events_retry_idx
  on public.whatsapp_webhook_events (status, next_attempt_at)
  where status in ('failed', 'processing');

create index if not exists whatsapp_webhook_events_processed_idx
  on public.whatsapp_webhook_events (processed_at)
  where status = 'processed';

comment on table public.whatsapp_webhook_events is
  'Durable log of verified Meta WhatsApp webhook payloads; retried by cron until processed. service_role writes only.';

alter table public.whatsapp_webhook_events enable row level security;

drop policy if exists "Admins read whatsapp webhook events" on public.whatsapp_webhook_events;
create policy "Admins read whatsapp webhook events" on public.whatsapp_webhook_events
  for select using (public.is_admin_role());

revoke all on table public.whatsapp_webhook_events from anon;
revoke insert, update, delete, truncate on table public.whatsapp_webhook_events from authenticated;

-- ---------------------------------------------------------------------------
-- Atomic claim for the retry cron (service_role only).
-- Claims failed rows whose backoff has passed, and processing rows whose lease
-- expired (the function that held them died). Rows out of attempts become dead.
-- ---------------------------------------------------------------------------
create or replace function public.claim_whatsapp_webhook_events(
  p_batch_size integer,
  p_worker_id text,
  p_lease_seconds integer default 120
)
returns setof public.whatsapp_webhook_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_batch_size, 10), 50));
  v_lease interval := make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 120), 600)));
begin
  if p_worker_id is null or length(trim(p_worker_id)) < 4 then
    raise exception 'worker_required' using errcode = 'P0001';
  end if;

  update public.whatsapp_webhook_events e
  set status = 'dead',
      last_error = coalesce(e.last_error, 'max_attempts'),
      processing_owner = null,
      processing_lease_until = null,
      updated_at = timezone('utc', now())
  where e.attempts >= e.max_attempts
    and (
      e.status = 'failed'
      or (e.status = 'processing' and e.processing_lease_until < timezone('utc', now()))
    );

  return query
  with candidates as (
    select e.id
    from public.whatsapp_webhook_events e
    where e.attempts < e.max_attempts
      and (
        (e.status = 'failed' and (e.next_attempt_at is null or e.next_attempt_at <= timezone('utc', now())))
        or (e.status = 'processing' and e.processing_lease_until < timezone('utc', now()))
      )
    order by coalesce(e.next_attempt_at, e.received_at) asc
    limit v_limit
    for update skip locked
  ),
  updated as (
    update public.whatsapp_webhook_events w
    set status = 'processing',
        processing_owner = trim(p_worker_id),
        processing_lease_until = timezone('utc', now()) + v_lease,
        attempts = w.attempts + 1,
        updated_at = timezone('utc', now())
    from candidates c
    where w.id = c.id
    returning w.*
  )
  select * from updated;
end;
$$;

revoke all on function public.claim_whatsapp_webhook_events(integer, text, integer) from public;
revoke all on function public.claim_whatsapp_webhook_events(integer, text, integer) from anon, authenticated;
grant execute on function public.claim_whatsapp_webhook_events(integer, text, integer) to service_role;
