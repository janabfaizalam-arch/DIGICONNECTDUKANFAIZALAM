/**
 * Wallet rewards are a customer offer. Partners do not earn cashback.
 *
 * `process_rewards_on_application_completed` credited whoever the application
 * belonged to, with no check on who that was. A DC Partner filing a service is
 * the applicant on that record, so partners were earning 100% of the fee back
 * on their first service and 20% on every one after — on top of the commission
 * they are already paid for the same work.
 *
 * By 9 December 2026 that had credited ₹4,056 across 21 awards to partner
 * accounts, the most recent that same day, with two more applications sitting
 * completed and verified waiting to pay out. None of it had been redeemed.
 *
 * The rule is in SQL because that function is the only thing that writes these
 * credits, so a guard anywhere else could be walked around by a second caller.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const migration = readCode("supabase/migrations/20261210060000_no_partner_cashback.sql");

describe("the rewards function", () => {
  it("reads the applicant's role", () => {
    expect(migration).toMatch(/select coalesce\(role, 'customer'\) into v_applicant_role/);
    expect(migration).toMatch(/from public\.profiles[\s\S]{0,80}where id = v_application\.user_id/);
  });

  it("pays only a customer", () => {
    expect(migration).toMatch(
      /if coalesce\(v_applicant_role, 'customer'\) <> 'customer' then[\s\S]{0,260}'applicant_not_a_customer'/,
    );
  });

  it("treats a row with no role as a customer, as the schema's own indexes do", () => {
    // profiles_customer_email_unique_idx uses COALESCE(role,'customer'), so a
    // legacy customer with a null role must keep earning.
    expect(migration).toContain("coalesce(role, 'customer')");
    expect(migration).toContain("coalesce(v_applicant_role, 'customer')");
  });

  it("checks before it credits anything", () => {
    // Order is the whole point: a guard after the first credit is no guard.
    const guardAt = migration.indexOf("applicant_not_a_customer");
    const firstCreditAt = migration.indexOf("post_reward_wallet_transaction");
    expect(guardAt).toBeGreaterThan(-1);
    expect(firstCreditAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(firstCreditAt);
  });

  it("leaves a blocked application un-awarded, so the policy can be changed later", () => {
    // Returning early means `cashback_awarded` is never set, and the same
    // application can be processed if partners are ever made eligible again.
    const guardAt = migration.indexOf("'applicant_not_a_customer'");
    const stampAt = migration.indexOf("set cashback_awarded = true");
    expect(guardAt).toBeLessThan(stampAt);
  });

  it("still pays customers — the programme is not switched off", () => {
    expect(migration).toContain("'first_service_cashback'");
    expect(migration).toContain("'repeat_cashback'");
  });
});
