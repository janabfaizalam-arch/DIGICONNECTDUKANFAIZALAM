-- Web Push for customers: one row per device that allowed notifications in the
-- customer portal. Written and read only by the server (service role).
create table if not exists public.customer_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_push_subscriptions_user_idx
  on public.customer_push_subscriptions (user_id);

alter table public.customer_push_subscriptions enable row level security;

drop policy if exists "Users read own push subscriptions" on public.customer_push_subscriptions;
create policy "Users read own push subscriptions" on public.customer_push_subscriptions
  for select
  using (user_id = auth.uid());
