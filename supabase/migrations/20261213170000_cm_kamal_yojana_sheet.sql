-- CM KAMAL Yojana: every application (online and offline) is mirrored to the
-- team's Google Sheet. The sheet must be shared (Editor) with the service
-- account. Already applied in production; kept here so the repo matches.
update public.services
set metadata = coalesce(metadata, '{}'::jsonb)
  || jsonb_build_object(
    'google_sheet_id', '1PtVgDQX-JCS0SHWI4_4bsC1mPdxcWRWLTFAz3U9CZlg',
    'google_sheet_tab', 'CM KAMAL Yojna'
  )
where slug = 'cm-kamal-yojana';
