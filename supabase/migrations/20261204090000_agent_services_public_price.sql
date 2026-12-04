-- Customers were being shown, and charged, the DC Partner rate.
--
-- agent_services.customer_fee is the rate a DC Partner pays (the partner panel
-- and wallet settlement read it), but the customer apply flow, the header
-- search and the featured-services list read the same column. A customer saw
-- Aadhaar address change at ₹90 instead of ₹199.
--
-- public_price is the customer (website) price. NULL means the service is not
-- offered to customers online; it stays available to partners as before.

alter table public.agent_services
  add column if not exists public_price numeric(10, 2)
    check (public_price is null or public_price > 0);

comment on column public.agent_services.customer_fee is
  'DC Partner price: what a partner pays for this service.';
comment on column public.agent_services.public_price is
  'Customer (website) price. NULL = not offered to customers online.';
