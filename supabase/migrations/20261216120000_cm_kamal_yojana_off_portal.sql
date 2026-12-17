-- CM KAMAL Yojana is no longer offered on the portal; the team works from its
-- own Google Sheet only. Hide the service everywhere and drop the sheet link,
-- which stops the every-minute sheet import and the push of portal
-- applications to the sheet. Existing rows (applications, payments) are kept.
-- Already applied in production on 16 Dec 2026; kept here so the repo matches.
update public.services
set is_active = false,
    active = false,
    status = 'draft',
    metadata = coalesce(metadata, '{}'::jsonb) - 'google_sheet_id' - 'google_sheet_tab'
where slug = 'cm-kamal-yojana';

update public.agent_services
set is_active = false,
    updated_at = now()
where slug = 'cm-kamal-yojana';
