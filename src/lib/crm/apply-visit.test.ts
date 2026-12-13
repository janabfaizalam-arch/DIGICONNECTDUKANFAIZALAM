/**
 * Opening the apply page puts the customer in the CRM before payment.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { FakeSupabase } from "@/test/fake-supabase";

let db: FakeSupabase & { auth?: unknown };

vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => db }));
const ingestLead = vi.fn(async (input: Record<string, unknown>) => {
  void input;
  db.tables.leads.push({ id: "lead-new", mobile_normalized: "9876543210", pipeline_stage: "new", last_activity_at: "2026-12-13" });
  return { ok: true, leadId: "lead-new", deduped: false, duplicates: [] };
});
vi.mock("@/lib/crm/leads", () => ({ ingestLead: (input: Record<string, unknown>) => ingestLead(input) }));
const upsertCustomerProfile = vi.fn(async (input: { userId: string; mobile: string; email: string }) => {
  db.tables.customers.push({ id: input.userId, mobile: input.mobile, email: input.email });
  return { ok: true };
});
vi.mock("@/lib/auth/customer-account", () => ({
  upsertCustomerProfile: (input: { userId: string; mobile: string; email: string }) => upsertCustomerProfile(input),
}));
const ensureCustomerCode = vi.fn(async () => ({ ok: true, customerCode: "C-9876543210", customerId: "u1" }));
vi.mock("@/lib/customerMaster", () => ({ ensureCustomerCode: () => ensureCustomerCode() }));

import { recordApplyVisit } from "@/lib/crm/apply-visit";

const VISIT = { userId: "u1", serviceSlug: "cm-kamal-yojana", serviceTitle: "CM KAMAL Yojana" };

beforeEach(() => {
  vi.clearAllMocks();
  db = new FakeSupabase({
    profiles: [{ id: "u1", full_name: "Sita Devi", mobile: "9876543210", role: "customer", city: "Lucknow" }],
    customers: [],
    leads: [],
    lead_stage_history: [],
    lead_activities: [],
  });
  db.auth = {
    admin: { getUserById: async () => ({ data: { user: { id: "u1", email: "wa-9876543210@customers.rnos.invalid" } }, error: null }) },
  };
});

describe("recordApplyVisit", () => {
  it("makes the customer and a service-selected lead", async () => {
    await recordApplyVisit(VISIT);

    expect(upsertCustomerProfile).toHaveBeenCalledTimes(1);
    // The internal WhatsApp login email is never stored as a contact address.
    expect(db.tables.customers[0]).toMatchObject({ id: "u1", mobile: "9876543210", email: "" });
    expect(ensureCustomerCode).toHaveBeenCalled();
    expect(ingestLead).toHaveBeenCalledWith(expect.objectContaining({ source: "website", service: "CM KAMAL Yojana" }));
    expect(db.tables.leads[0].pipeline_stage).toBe("service_selected");
    expect(db.tables.lead_stage_history).toHaveLength(1);
  });

  it("reuses the open lead and leaves an existing customer row alone", async () => {
    db.tables.customers.push({ id: "u1", mobile: "9876543210", address: "Gaon Rampur" });
    db.tables.leads.push({ id: "lead-1", mobile_normalized: "9876543210", pipeline_stage: "documents_awaited", last_activity_at: "2026-12-12" });

    await recordApplyVisit(VISIT);

    expect(upsertCustomerProfile).not.toHaveBeenCalled();
    expect(db.tables.customers[0].address).toBe("Gaon Rampur");
    expect(ingestLead).not.toHaveBeenCalled();
    // A lead further along is not moved back.
    expect(db.tables.leads[0].pipeline_stage).toBe("documents_awaited");
    expect(db.tables.lead_stage_history).toHaveLength(0);
  });

  it("ignores staff accounts", async () => {
    db.tables.profiles[0].role = "admin";
    await recordApplyVisit(VISIT);
    expect(upsertCustomerProfile).not.toHaveBeenCalled();
    expect(ingestLead).not.toHaveBeenCalled();
  });
});
