-- Walk-in applications are written with source_channel = 'walk_in'
-- (create_walk_in_application_core, its fallback, and the daily summary all
-- use that value), but applications_source_channel_check never allowed it.
-- Every walk-in create — admin desk and the Google Sheet intake — was rolled
-- back as walk_in_application_failed. Allow the value.
alter table public.applications drop constraint if exists applications_source_channel_check;
alter table public.applications
  add constraint applications_source_channel_check
  check (source_channel = any (array['direct', 'agency_partner', 'online', 'offline', 'referral', 'walk_in']::text[]));

-- The same RPC wrote agent_services.service_id into applications.service_id,
-- whose foreign key points at service_catalog, which those ids never match
-- (23503, also rolled back as walk_in_application_failed). Store it only when
-- it really is a service_catalog row; agent_service_id and service_slug
-- already identify the service.
do $$
declare
  v_def text;
  v_old text := E'    v_service.service_id,\n    v_service.id,\n    v_service.slug,';
  v_new text := E'    (select c.id from public.service_catalog c where c.id = v_service.service_id),\n    v_service.id,\n    v_service.slug,';
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'create_walk_in_application_core';
  if v_def is null or position(v_old in v_def) = 0 then
    raise notice 'create_walk_in_application_core: nothing to patch';
    return;
  end if;
  execute replace(v_def, v_old, v_new);
end
$$;
