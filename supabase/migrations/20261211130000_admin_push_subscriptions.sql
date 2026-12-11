-- Web Push: one row per admin device/browser that allowed notifications.
-- Written and read only by the server (service role); admins may see their own rows.
create table if not exists public.admin_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists admin_push_subscriptions_user_idx
  on public.admin_push_subscriptions (user_id);

alter table public.admin_push_subscriptions enable row level security;

drop policy if exists "Admins read own push subscriptions" on public.admin_push_subscriptions;
create policy "Admins read own push subscriptions" on public.admin_push_subscriptions
  for select
  using (public.is_admin_role() and user_id = auth.uid());
