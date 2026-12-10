-- ============================================================================
-- Wallet rewards are for customers. Partners do not earn cashback.
-- ============================================================================
--
-- `process_rewards_on_application_completed` credited whoever the application
-- belonged to, with no check on who that was. A DC Partner filing a service
-- for a customer is the applicant on that record, so partners were being paid
-- 100% of the fee back on their first service and 20% on every one after —
-- and the wallet they landed in can be redeemed against future fees.
--
-- By 9 December 2026 that had credited ₹4,056 across 21 awards to partner
-- accounts, the most recent that same day. None of it had been redeemed yet.
--
-- The reward programme is a customer offer: it buys repeat business from the
-- person paying the fee. A partner is already paid for the same work through
-- commission, so cashback on top is the business paying twice.
--
-- The rule here matches the one the schema already uses for customer identity
-- (`profiles_customer_email_unique_idx` and friends): a row counts as a
-- customer when `coalesce(role, 'customer') = 'customer'`, so legacy rows with
-- no role still earn, while partners, agents and admins do not.
--
-- Nothing is deleted and no past credit is reversed. A blocked application is
-- left un-awarded rather than marked as paid, so if this policy changes the
-- same application can be processed later without a manual fix.

create or replace function public.process_rewards_on_application_completed(
  p_application_id uuid,
  p_created_by uuid default null::uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_application public.applications%rowtype;
  v_payment public.payments%rowtype;
  v_fresh_amount numeric(12, 2);
  v_cashback_amount numeric(12, 2);
  v_is_first boolean := false;
  v_cashback_tx public.wallet_transactions;
  v_referrer_tx public.wallet_transactions;
  v_referral public.referral_events%rowtype;
  v_applicant_role text;
begin
  select * into v_application
  from public.applications
  where id = p_application_id
  for update;

  if v_application.id is null or v_application.user_id is null then
    return jsonb_build_object('processed', false, 'reason', 'application_not_found');
  end if;

  -- Rewards are a customer offer. A partner is paid in commission for the
  -- same work; cashback on top would be paying twice for one service.
  select coalesce(role, 'customer') into v_applicant_role
  from public.profiles
  where id = v_application.user_id;

  if coalesce(v_applicant_role, 'customer') <> 'customer' then
    return jsonb_build_object(
      'processed', false,
      'reason', 'applicant_not_a_customer',
      'applicant_role', v_applicant_role
    );
  end if;

  if not coalesce(v_application.rewards_eligible, true) then
    return jsonb_build_object('processed', false, 'reason', 'not_rewards_eligible');
  end if;

  if lower(coalesce(v_application.status, '')) <> 'completed' then
    return jsonb_build_object('processed', false, 'reason', 'not_completed');
  end if;

  select * into v_payment
  from public.payments
  where application_id = p_application_id
    and status = 'verified'
  order by paid_at desc nulls last, created_at desc
  limit 1;

  if v_payment.id is null or coalesce(v_application.payment_status, '') <> 'verified' then
    return jsonb_build_object('processed', false, 'reason', 'verified_payment_missing');
  end if;

  v_fresh_amount := round(coalesce(
    nullif(v_application.cashback_eligible_amount, 0),
    nullif(v_application.fresh_payable_amount, 0),
    nullif(v_application.real_payment_amount, 0),
    nullif(v_payment.real_payment_amount, 0),
    nullif(v_payment.amount, 0),
    0
  ), 2);

  if v_fresh_amount <= 0 then
    return jsonb_build_object('processed', false, 'reason', 'free_or_wallet_only_service');
  end if;

  if v_application.cashback_awarded then
    return jsonb_build_object('processed', true, 'already_processed', true);
  end if;

  v_is_first := not exists (
    select 1
    from public.applications a
    join public.wallet_transactions wt on wt.application_id = a.id
    where a.user_id = v_application.user_id
      and a.status = 'completed'
      and a.payment_status = 'verified'
      and wt.type = 'first_service_cashback'
      and wt.status <> 'reversed'
  );

  if v_is_first then
    v_cashback_amount := v_fresh_amount;
    v_cashback_tx := public.post_reward_wallet_transaction(
      v_application.user_id,
      'first_service_cashback',
      'credit',
      v_cashback_amount,
      'first_service_cashback:' || v_application.user_id::text || ':' || p_application_id::text,
      p_application_id,
      v_payment.id,
      null,
      null,
      '100% first service cashback credited after verified completion',
      jsonb_build_object('fresh_paid_amount', v_fresh_amount, 'cashback_percent', 100, 'closed_loop', true),
      p_created_by
    );

    update public.profiles
    set first_service_cashback_awarded = true,
        first_service_completed_at = coalesce(first_service_completed_at, now()),
        updated_at = now()
    where id = v_application.user_id;

    select * into v_referral
    from public.referral_events
    where referred_user_id = v_application.user_id
    limit 1;

    if v_referral.id is not null and v_referral.referrer_reward_status = 'pending' then
      v_referrer_tx := public.post_reward_wallet_transaction(
        v_referral.referrer_user_id,
        'referrer_first_service_bonus',
        'credit',
        100,
        'referrer_first_service_bonus_100:' || v_referral.referrer_user_id::text || ':' || v_application.user_id::text,
        p_application_id,
        v_payment.id,
        v_application.user_id,
        v_referral.referrer_user_id,
        'Referral first service bonus credited after referred user completed first paid service',
        jsonb_build_object('referral_event_id', v_referral.id, 'closed_loop', true),
        p_created_by
      );

      update public.referral_events
      set referrer_reward_status = 'credited',
          referred_first_application_id = p_application_id,
          referred_first_completed_at = now(),
          updated_at = now()
      where id = v_referral.id;
    end if;
  else
    v_cashback_amount := round(v_fresh_amount * 0.20, 2);

    if v_cashback_amount > 0 then
      v_cashback_tx := public.post_reward_wallet_transaction(
        v_application.user_id,
        'repeat_cashback',
        'credit',
        v_cashback_amount,
        'repeat_cashback_20:' || v_application.user_id::text || ':' || p_application_id::text,
        p_application_id,
        v_payment.id,
        null,
        null,
        '20% repeat service cashback credited after verified completion',
        jsonb_build_object('fresh_paid_amount', v_fresh_amount, 'cashback_percent', 20, 'closed_loop', true),
        p_created_by
      );
    end if;
  end if;

  update public.applications
  set cashback_awarded = true,
      cashback_awarded_at = coalesce(cashback_awarded_at, now()),
      cashback_credited_at = coalesce(cashback_credited_at, now()),
      cashback_amount = v_cashback_amount,
      referral_reward_processed = true,
      updated_at = now()
  where id = p_application_id;

  return jsonb_build_object(
    'processed', true,
    'first_service', v_is_first,
    'cashback_amount', v_cashback_amount,
    'cashback_transaction_id', v_cashback_tx.id,
    'referrer_transaction_id', v_referrer_tx.id
  );
end;
$function$;

comment on function public.process_rewards_on_application_completed(uuid, uuid) is
  'Credits wallet rewards for a completed, verified application. Customers only: a partner is paid in commission for the same work.';
