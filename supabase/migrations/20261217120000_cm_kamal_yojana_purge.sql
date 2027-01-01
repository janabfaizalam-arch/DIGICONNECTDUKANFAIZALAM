-- CM KAMAL Yojana: removed from the portal completely, at the owner's request.
-- Already applied in production on 17 Dec 2026; kept here so the repo matches.
--
-- The 161 applications were exported to CSV first (the team works from its own
-- Google Sheet). Deleted: applications (and, by cascade, their payments, notes,
-- status logs, notifications, WhatsApp message links, payment links), invoices,
-- DC partner commissions (all still pending, none in a payout), the cashback
-- credited for these applications (reward wallets recompute via trigger), CRM
-- sheet row maps and sync jobs, leads, WhatsApp journey links, click logs, the
-- agent service and the service row (its form fields go by cascade).
--
-- The append-only guards on history tables are paused only inside this
-- transaction and re-enabled before it commits.
begin;

alter table application_assignment_history disable trigger trg_forbid_assignment_history_mutation;
alter table lead_stage_history disable trigger trg_forbid_lead_stage_history_mutation;
alter table lead_assignment_history disable trigger trg_forbid_lead_assignment_history_mutation;
alter table crm_automation_executions disable trigger trg_forbid_crm_automation_executions_delete;

create temp table k_apps on commit drop as
  select id from public.applications
  where service_slug = 'cm-kamal-yojana'
     or service_name ilike '%kamal%'
     or service_id in (select id from public.services where slug = 'cm-kamal-yojana');
create temp table k_svc on commit drop as
  select id from public.services where slug = 'cm-kamal-yojana';
create temp table k_as on commit drop as
  select id from public.agent_services
  where slug = 'cm-kamal-yojana' or service_id in (select id from k_svc);

delete from public.wallet_transactions where application_id in (select id from k_apps);
delete from public.ap_commissions
  where application_id in (select id from k_apps)
     or service_slug = 'cm-kamal-yojana' or service_name ilike '%kamal%';
delete from public.crm_sync_jobs where application_id in (select id from k_apps);
delete from public.crm_sheet_row_map where application_id in (select id from k_apps);
delete from public.leads l
  where l.converted_application_id in (select id from k_apps) or to_jsonb(l)::text ilike '%kamal%';
delete from public.invoices where application_id in (select id from k_apps) or service_name ilike '%kamal%';
delete from public.payments where application_id in (select id from k_apps);
delete from public.applications where id in (select id from k_apps);
delete from public.whatsapp_journey_links where service_slug = 'cm-kamal-yojana';
delete from public.service_clicks_log where service_id in (select id from k_svc);
delete from public.commissions where agent_service_id in (select id from k_as) or service_id in (select id from k_svc);
delete from public.agent_services where id in (select id from k_as);
delete from public.services where id in (select id from k_svc);

alter table application_assignment_history enable trigger trg_forbid_assignment_history_mutation;
alter table lead_stage_history enable trigger trg_forbid_lead_stage_history_mutation;
alter table lead_assignment_history enable trigger trg_forbid_lead_assignment_history_mutation;
alter table crm_automation_executions enable trigger trg_forbid_crm_automation_executions_delete;

commit;
