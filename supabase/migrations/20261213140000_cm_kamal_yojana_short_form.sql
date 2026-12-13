-- CM KAMAL Yojana: a short form and the new fee.
--
-- The customer now gives only name, mobile, address and mother's name; the
-- team fills in the rest of the scheme's paper form on the phone. Fee ₹199 for
-- customers, ₹90 for DC Partners.

update public.services
set
  base_price = 199,
  sale_price = 199,
  offer_price = 199,
  full_description = replace(full_description, '₹49', '₹199'),
  process = '["Naam, mobile, pata aur mata ka naam bhariye","Sahayata fee pay kijiye","Hamari team call karke baaki jaankari legi","Team form check karke official camp/portal par jama karayegi"]'::jsonb,
  metadata = coalesce(metadata, '{}'::jsonb)
    || '{"apply_simple_form": true, "apply_default_state": "Uttar Pradesh"}'::jsonb
where slug = 'cm-kamal-yojana';

update public.agent_services
set
  public_price = 199,
  customer_fee = 90,
  updated_at = now()
where slug = 'cm-kamal-yojana';

-- Only the mother's name stays as an extra question.
delete from public.service_fields
where service_id = (select id from public.services where slug = 'cm-kamal-yojana')
  and field_key <> 'mother_name';

update public.service_fields
set sort_order = 10, label = 'Mata ka naam', validation_chains = '[{"rule":"required"}]'::jsonb
where service_id = (select id from public.services where slug = 'cm-kamal-yojana')
  and field_key = 'mother_name';
