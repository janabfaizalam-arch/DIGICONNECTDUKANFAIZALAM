-- CM KAMAL Yojana forms collected by the WhatsApp bot. The team fills the
-- official form from these rows (also copied to the "WhatsApp Bot" tab of the
-- team's Google Sheet). Holds Aadhaar numbers: service role only, no policies,
-- so no browser or partner session can read it.
create table if not exists public.kamal_yojana_leads (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.whatsapp_conversations(id) on delete set null,
  whatsapp_number text,
  applicant_name text,
  mobile text,
  aadhaar_number text,
  epic_number text,
  pincode text,
  state text,
  district text,
  block text,
  post_office text,
  vidhan_sabha text,
  address text,
  marital_status text,
  category text,
  epic_verify text not null default 'skipped' check (epic_verify in ('skipped', 'offered', 'unpaid', 'paid')),
  dbt_check text not null default 'skipped' check (dbt_check in ('skipped', 'offered', 'unpaid', 'paid')),
  payment_links jsonb not null default '{}'::jsonb,
  ad_referral jsonb,
  status text not null default 'new',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_kamal_yojana_leads_created_at on public.kamal_yojana_leads (created_at desc);
create index if not exists idx_kamal_yojana_leads_mobile on public.kamal_yojana_leads (mobile);

alter table public.kamal_yojana_leads enable row level security;
revoke all on public.kamal_yojana_leads from anon, authenticated;
