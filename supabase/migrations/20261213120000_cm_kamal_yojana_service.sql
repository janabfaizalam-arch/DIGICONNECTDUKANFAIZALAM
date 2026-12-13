-- CM KAMAL Yojana (Uttar Pradesh) — form-filling assistance service.
--
-- DigiConnect Dukan helps the applicant fill the scheme's form and get the
-- documents ready; it is not a government portal and does not decide
-- eligibility. The scheme's own form is free — the fee is for the help.
-- Questions mirror the scheme's paper application form (parts 1–4); the
-- documents (part 5) are uploaded in the apply flow's own documents step.
--
-- Idempotent: re-running updates the copy and leaves prices an admin changed.

insert into public.services (
  slug, name, category, cta_type, is_active, active, status, is_paid,
  base_price, sale_price, offer_price, is_government, apply_online, tat_hours, sort_order,
  short_description, description, full_description,
  documents, benefits, process, who_should_apply,
  meta_title, meta_description, metadata
) values (
  'cm-kamal-yojana',
  'CM KAMAL Yojana (UP) – Form Sahayata',
  'government-schemes',
  'apply', true, true, 'published', true,
  49, 49, 49, false, true, 72, 1,
  'UP ki CM KAMAL Yojana ka form bharne aur documents taiyaar karne mein madad.',
  'Mukhyamantri KAMAL Yojana (Uttar Pradesh) ka aavedan patra bharne mein sahayata. Hum aapka form sahi-sahi bharte hain, documents check karte hain aur official form/camp khulte hi jama karne mein madad karte hain.',
  'DigiConnect Dukan ek private sahayata seva hai — yeh sarkari portal nahi hai. Yojana ka sarkari form muft hai; ₹49 sirf form bharne, documents check karne aur jama karne mein madad ki fees hai. Paatrata (eligibility) aur bhugtan ka faisla sirf Uttar Pradesh sarkar karti hai. Abhi tak koi official online portal ghoshit nahi hua hai; jaise hi official camp/portal khulega, aapka taiyaar form wahan jama karaya jayega.',
  '["Aadhaar card ki prati","Niwas praman patra","Aay praman patra","Bank passbook ki prati","Ration card ki prati","Do passport size photo","Voter ID"]'::jsonb,
  '["Form ghar baithe sahi-sahi bharwaiye","Documents ki jaanch — galti se form radd hone se bachein","Har update WhatsApp par"]'::jsonb,
  '["Details aur bank jaankari bhariye","Documents upload kijiye","Sahayata fee pay kijiye","Hamari team form check karke official camp/portal par jama karayegi"]'::jsonb,
  '["Uttar Pradesh ki sthayi niwasi mahilayein","Aayu 18 se 60 varsh","UP ki voter list mein naam"]'::jsonb,
  'CM KAMAL Yojana UP Form Sahayata | DigiConnect Dukan',
  'UP CM KAMAL Yojana ka form bharne mein madad. Private sahayata seva — sarkari portal nahi. Sarkari form muft hai.',
  '{"assistance_only": true, "official_portal": null, "disclaimer": "Private assistance service, not a government website."}'::jsonb
)
on conflict (slug) do update set
  name = excluded.name,
  cta_type = 'apply',
  is_active = true,
  active = true,
  status = 'published',
  short_description = excluded.short_description,
  description = excluded.description,
  full_description = excluded.full_description,
  documents = excluded.documents,
  benefits = excluded.benefits,
  process = excluded.process,
  who_should_apply = excluded.who_should_apply,
  meta_title = excluded.meta_title,
  meta_description = excluded.meta_description,
  metadata = excluded.metadata;

-- Price shown to customers (public_price) and the DC Partner rate (customer_fee).
insert into public.agent_services (
  slug, title, category, description, is_active, public_price, customer_fee,
  payout_type, agent_payout, processing_time, visibility_type,
  government_fee_type, government_fee_amount, sort_order, eligibility, important_notes,
  required_documents, required_documents_list, faq, service_id
)
select
  'cm-kamal-yojana', 'CM KAMAL Yojana (UP) – Form Sahayata', 'Government Schemes',
  'UP CM KAMAL Yojana ka form bharne aur documents taiyaar karne mein madad (private sahayata seva).',
  true, 49, 20,
  'fixed', 0, '3 Din', 'all',
  'not_applicable', 0, 1,
  'Uttar Pradesh ki sthayi niwasi mahilayein, aayu 18–60 varsh, UP voter list mein naam.',
  'Yeh sarkari portal nahi hai. Sarkari form muft hai; fee sirf sahayata ki hai. Paatrata ka faisla UP sarkar karti hai.',
  'Aadhaar, Niwas praman patra, Aay praman patra, Bank passbook, Ration card, 2 Passport photo',
  '[{"id":"doc-1","name":"Aadhaar Card","type":"Image","required":true},{"id":"doc-2","name":"Bank Passbook","type":"Image","required":true},{"id":"doc-3","name":"Niwas / Aay praman patra, Ration card","type":"PDF","required":false}]'::jsonb,
  '[{"question":"Kya yeh sarkari website hai?","answer":"Nahi. DigiConnect Dukan ek private sahayata seva hai. Yojana ka sarkari form muft hai; hum sirf form bharne aur jama karne mein madad ki fee lete hain."},{"question":"Kya ₹20,000 milna pakka hai?","answer":"Nahi. Paatrata aur bhugtan ka faisla sirf Uttar Pradesh sarkar karti hai."}]'::jsonb,
  (select id from public.services where slug = 'cm-kamal-yojana')
on conflict (slug) do update set
  title = excluded.title,
  description = excluded.description,
  is_active = true,
  eligibility = excluded.eligibility,
  important_notes = excluded.important_notes,
  required_documents = excluded.required_documents,
  required_documents_list = excluded.required_documents_list,
  faq = excluded.faq,
  service_id = excluded.service_id;

-- The form's questions (parts 1–4). Name, mobile, address, pincode, district
-- and state are the apply flow's own base fields.
insert into public.service_fields (service_id, field_key, label, field_type, sort_order, validation_chains, options, placeholder, help_text)
select s.id, f.field_key, f.label, f.field_type, f.sort_order, f.validation_chains::jsonb, f.options::jsonb, f.placeholder, f.help_text
from public.services s
cross join (values
  ('name_hindi',       'Aavedak ka poora naam (Hindi mein)',          'text',     10, '[{"rule":"required"}]', '[]', 'जैसे: सुनीता देवी', null),
  ('father_husband',   'Pita / Pati ka naam',                         'text',     20, '[{"rule":"required"}]', '[]', null, null),
  ('mother_name',      'Mata ka naam',                                'text',     30, '[{"rule":"required"}]', '[]', null, null),
  ('dob',              'Janm tithi',                                  'date',     40, '[{"rule":"required"}]', '[]', null, 'Aayu 18 se 60 varsh honi chahiye.'),
  ('gender',           'Ling',                                        'dropdown', 50, '[{"rule":"required"}]', '["Mahila","Purush","Anya"]', null, 'Yojana mahilaon ke liye hai.'),
  ('category',         'Jaati / Shreni',                              'dropdown', 60, '[{"rule":"required"}]', '["Samanya (General)","OBC","SC","ST"]', null, null),
  ('aadhaar_number',   'Aadhaar sankhya',                             'aadhaar',  70, '[{"rule":"required"}]', '[]', '12 ank', null),
  ('voter_id',         'Voter ID (EPIC) number',                      'text',     80, '[]', '[]', null, 'UP voter list mein naam zaroori hai.'),
  ('alternate_mobile', 'Vaikalpik mobile number',                     'mobile',   90, '[]', '[]', null, null),
  ('ration_card',      'Ration card sankhya / Parivar ID',            'text',    100, '[]', '[]', null, null),
  ('village_mohalla',  'Gram / Mohalla',                              'text',    110, '[{"rule":"required"}]', '[]', null, null),
  ('ward_number',      'Ward number',                                 'text',    120, '[]', '[]', null, null),
  ('block',            'Vikas khand / Block',                         'text',    130, '[{"rule":"required"}]', '[]', null, null),
  ('tehsil',           'Tehsil',                                      'text',    140, '[{"rule":"required"}]', '[]', null, null),
  ('bank_name',        'Bank ka naam',                                'text',    150, '[{"rule":"required"}]', '[]', null, 'DBT ke liye aavedak ka apna khata.'),
  ('bank_branch',      'Shakha ka naam',                              'text',    160, '[{"rule":"required"}]', '[]', null, null),
  ('ifsc',             'IFSC code',                                   'text',    170, '[{"rule":"required"}]', '[]', 'जैसे: SBIN0001234', null),
  ('account_number',   'Bank khata sankhya',                          'number',  180, '[{"rule":"required"}]', '[]', null, null),
  ('occupation',       'Vyavsay / Pesha',                             'text',    190, '[]', '[]', null, null),
  ('annual_income',    'Varshik parivarik aay (₹)',                   'number',  200, '[{"rule":"required"}]', '[]', null, null),
  ('income_cert_no',   'Aay praman patra sankhya',                    'text',    210, '[]', '[]', null, null),
  ('declaration',      'Main pramanit karti/karta hoon ki di gayi sabhi jaankari satya evam sahi hai', 'checkbox', 220, '[{"rule":"required"}]', '[]', null, null)
) as f(field_key, label, field_type, sort_order, validation_chains, options, placeholder, help_text)
where s.slug = 'cm-kamal-yojana'
on conflict (service_id, field_key) do update set
  label = excluded.label,
  field_type = excluded.field_type,
  sort_order = excluded.sort_order,
  validation_chains = excluded.validation_chains,
  options = excluded.options,
  placeholder = excluded.placeholder,
  help_text = excluded.help_text;
