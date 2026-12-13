-- admin_removed_partner_cashback_2026_12 is a backup of the partner cashback
-- rows removed in Dec 2026. No app code reads or writes it. It has no grants
-- to anon/authenticated today, but RLS is off, which the security advisor
-- flags and which would expose it if a grant were ever added.
--
-- Turn RLS on and allow admins to read it. The service role and the
-- dashboard bypass RLS, so nothing that works today stops working.

alter table if exists public.admin_removed_partner_cashback_2026_12 enable row level security;

drop policy if exists "Admins read removed partner cashback" on public.admin_removed_partner_cashback_2026_12;
create policy "Admins read removed partner cashback" on public.admin_removed_partner_cashback_2026_12
  for select
  using ((select public.is_admin_role()));
