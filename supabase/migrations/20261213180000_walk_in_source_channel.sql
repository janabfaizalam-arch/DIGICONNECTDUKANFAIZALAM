-- Walk-in applications are written with source_channel = 'walk_in'
-- (create_walk_in_application_core, its fallback, and the daily summary all
-- use that value), but applications_source_channel_check never allowed it.
-- Every walk-in create — admin desk and the Google Sheet intake — was rolled
-- back as walk_in_application_failed. Allow the value.
alter table public.applications drop constraint if exists applications_source_channel_check;
alter table public.applications
  add constraint applications_source_channel_check
  check (source_channel = any (array['direct', 'agency_partner', 'online', 'offline', 'referral', 'walk_in']::text[]));
