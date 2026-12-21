-- The Kamal Yojana bot now asks a married applicant for her husband's name,
-- and no longer asks for the Vidhan Sabha (vidhan_sabha stays for old rows).
alter table public.kamal_yojana_leads add column if not exists husband_name text;
