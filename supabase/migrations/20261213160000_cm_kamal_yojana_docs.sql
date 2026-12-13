-- CM KAMAL Yojana: the upload step offers Aadhaar, bank passbook and other,
-- all optional (the apply page reads services.metadata.apply_doc_slots).

update public.services
set
  metadata = coalesce(metadata, '{}'::jsonb)
    || '{"apply_doc_slots": ["aadhaar", "passbook", "other"]}'::jsonb,
  process = '["Naam, mobile, pincode aur mata ka naam bhariye","Aadhaar / passbook upload kijiye (optional)","Sahayata fee pay kijiye","Team form check karke official camp/portal par jama karayegi"]'::jsonb
where slug = 'cm-kamal-yojana';
