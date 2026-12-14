/**
 * The WhatsApp → website journey against an in-memory database: link
 * creation, the one-time sign-in, and what payment settlement does after.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeSupabase } from "@/test/fake-supabase";

type AuthUser = { id: string; email: string | null };

let db: FakeSupabase & { auth?: unknown };
let authUsers: AuthUser[];
let createdPasswords: string[] = [];

vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => db }));
vi.mock("@/lib/services", () => ({ getPublicServices: async () => [] }));
const ingestLead = vi.fn(async () => ({ ok: true, leadId: "lead-new", deduped: false, duplicates: [] }));
vi.mock("@/lib/crm/leads", () => ({ ingestLead: (...a: unknown[]) => ingestLead(...(a as [])) }));
const upsertCustomerProfile = vi.fn(async (input: { userId: string; mobile: string }) => {
  db.tables.customers.push({ id: input.userId, mobile: input.mobile, created_at: new Date().toISOString() });
  db.tables.profiles.push({ id: input.userId, role: "customer" });
  return { ok: true };
});
vi.mock("@/lib/auth/customer-account", () => ({
  upsertCustomerProfile: (input: { userId: string; mobile: string }) => upsertCustomerProfile(input),
}));
const createAdminNotification = vi.fn(async () => undefined);
vi.mock("@/lib/admin-notifications", () => ({ createAdminNotification: (...a: unknown[]) => createAdminNotification(...(a as [])) }));
const recordAssignment = vi.fn(async () => ({ ok: true }));
vi.mock("@/lib/automation/producers/assignment", () => ({
  recordApplicationAssignmentEvent: (...a: unknown[]) => recordAssignment(...(a as [])),
}));

const sendWhatsAppText = vi.fn(async (input: { destination: string; body: string }) => {
  void input;
  return { ok: true, providerMessageId: "wamid.1" };
});
vi.mock("@/lib/whatsapp/client", () => ({
  sendWhatsAppText: (input: { destination: string; body: string }) => sendWhatsAppText(input),
}));
vi.mock("@/lib/customerMaster", () => ({
  ensureCustomerCode: async () => ({ ok: true, customerCode: "C-9876543210", customerId: null }),
}));

import {
  autoAssignPool,
  createJourneyLink,
  getJourneyForApplyPage,
  onApplicationsPaid,
  openJourneyLink,
  peekJourneyLink,
} from "@/lib/whatsapp/journey";
import { hashJourneyToken } from "@/lib/whatsapp/journey-core";

const MOBILE = "9876543210";

function fakeAuth() {
  return {
    admin: {
      getUserById: async (id: string) => {
        const user = authUsers.find((u) => u.id === id);
        return { data: { user: user ?? null }, error: user ? null : { status: 404 } };
      },
      createUser: async (attrs: { email: string; password?: string }) => {
        createdPasswords.push(attrs.password ?? "");
        const user = { id: db.nextId(), email: attrs.email };
        authUsers.push(user);
        return { data: { user }, error: null };
      },
      updateUserById: async (id: string, attrs: { email: string }) => {
        const user = authUsers.find((u) => u.id === id);
        if (user) user.email = attrs.email;
        return { data: { user }, error: null };
      },
      listUsers: async () => ({ data: { users: authUsers }, error: null }),
    },
  };
}

beforeEach(() => {
  sendWhatsAppText.mockClear();
  createdPasswords = [];
  authUsers = [];
  db = new FakeSupabase({
    whatsapp_journey_links: [],
    whatsapp_conversations: [{ id: "conv-1", customer_name: "WhatsApp customer", metadata: {} }],
    leads: [{ id: "lead-1", name: "WhatsApp customer", mobile_normalized: MOBILE, pipeline_stage: "new", last_activity_at: "2026-12-13" }],
    lead_activities: [],
    lead_stage_history: [],
    customers: [],
    profiles: [],
    whatsapp_messages: [],
    applications: [],
    assignments: [],
    application_assignment_history: [],
  });
  db.auth = fakeAuth();
  vi.clearAllMocks();
});

afterEach(() => {
  delete process.env.APPLICATION_AUTO_ASSIGN;
  delete process.env.APPLICATION_AUTO_ASSIGN_AGENT_IDS;
});

async function mint(name = "Ramesh Kumar") {
  const result = await createJourneyLink({
    conversationId: "conv-1",
    mobile: `91${MOBILE}`,
    name,
    serviceSlug: "passport",
    serviceTitle: "Passport",
    lang: "hinglish",
  });
  if (!result.ok) throw new Error(result.error);
  return { ...result, token: result.url.split("/w/")[1] };
}

describe("createJourneyLink", () => {
  it("stores only the token hash, reuses the open lead and moves it on", async () => {
    const { token, leadId } = await mint();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = db.tables.whatsapp_journey_links[0];
    expect(row.token_hash).toBe(hashJourneyToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.mobile).toBe(MOBILE);
    expect(leadId).toBe("lead-1");
    expect(ingestLead).not.toHaveBeenCalled();
    expect(db.tables.leads[0]).toMatchObject({ pipeline_stage: "service_selected", name: "Ramesh Kumar", service: "Passport" });
    expect(db.tables.whatsapp_conversations[0]).toMatchObject({ customer_name: "Ramesh Kumar" });
    expect((db.tables.whatsapp_conversations[0].metadata as Record<string, unknown>).crm_lead_id).toBe("lead-1");
  });

  it("revokes the previous link for the same service", async () => {
    const first = await mint();
    await mint();
    expect(await peekJourneyLink(first.token)).toBeNull();
  });
});

describe("openJourneyLink", () => {
  it("creates a WhatsApp customer and signs in again when the link is reopened", async () => {
    const { token } = await mint();
    const signIn = vi.fn(async () => true);

    const first = await openJourneyLink({ token, currentUserId: null, signIn });
    expect(first).toMatchObject({ ok: true, kind: "signed_in" });
    if (!first.ok || first.kind !== "signed_in") return;
    expect(first.redirectTo).toMatch(/^\/apply\/passport\?wj=/);
    expect(signIn).toHaveBeenCalledWith(`wa-${MOBILE}@customers.rnos.invalid`);
    expect(db.tables.customers[0].mobile).toBe(MOBILE);

    // Customer ID and login go to the customer's WhatsApp; the inbox keeps
    // only a note that they were sent, never the password.
    const password = createdPasswords.at(-1) ?? "";
    expect(password).toMatch(/^Dc@[2-9]{6}$/);
    expect(sendWhatsAppText).toHaveBeenCalledTimes(1);
    const sent = sendWhatsAppText.mock.calls[0][0];
    expect(sent.destination).toBe(`91${MOBILE}`);
    expect(sent.body).toContain("C-9876543210");
    expect(sent.body).toContain(`Login ID: ${MOBILE}`);
    expect(sent.body).toContain(`Password: ${password}`);
    expect(JSON.stringify(db.tables.whatsapp_messages)).not.toContain(password);

    const again = await openJourneyLink({ token, currentUserId: null, signIn });
    expect(again).toMatchObject({ ok: true, kind: "signed_in" });
    expect(signIn).toHaveBeenCalledTimes(2);
    // The account is made once; the second open only signs in.
    expect(sendWhatsAppText).toHaveBeenCalledTimes(1);

    // The signed-in customer gets the prefill; nobody else does.
    const journeyId = db.tables.whatsapp_journey_links[0].id as string;
    expect((await getJourneyForApplyPage(journeyId, first.userId))?.name).toBe("Ramesh Kumar");
    expect(await getJourneyForApplyPage(journeyId, "someone-else")).toBeNull();
  });

  it("never signs in a privileged account from a link", async () => {
    db.tables.customers.push({ id: "admin-1", mobile: MOBILE, created_at: "2026-01-01" });
    db.tables.profiles.push({ id: "admin-1", role: "admin" });
    const { token } = await mint();
    const signIn = vi.fn(async () => true);
    const result = await openJourneyLink({ token, currentUserId: null, signIn });
    expect(result).toMatchObject({ ok: true, kind: "login_required" });
    expect(signIn).not.toHaveBeenCalled();
  });

  it("signs in the website account that already owns the number", async () => {
    // A profiles row with the mobile and no customers row: made on the website.
    db.tables.profiles.push(
      { id: "partner-1", role: "agency_partner", mobile: MOBILE, created_at: "2026-09-01" },
      { id: "web-1", role: "customer", mobile: MOBILE, created_at: "2026-05-01" },
    );
    authUsers.push({ id: "web-1", email: "web@example.com" });
    const { token } = await mint();
    const signIn = vi.fn(async () => true);
    const result = await openJourneyLink({ token, currentUserId: null, signIn });
    expect(result).toMatchObject({ ok: true, kind: "signed_in" });
    expect(signIn).toHaveBeenCalledWith("web@example.com");
    expect(db.tables.customers).toHaveLength(0);
  });

  it("rejects unknown and expired links", async () => {
    const signIn = vi.fn(async () => true);
    expect(await openJourneyLink({ token: "x".repeat(43), currentUserId: null, signIn })).toEqual({ ok: false, kind: "invalid" });
    const { token } = await mint();
    db.tables.whatsapp_journey_links[0].expires_at = "2020-01-01T00:00:00Z";
    expect(await openJourneyLink({ token, currentUserId: null, signIn })).toEqual({ ok: false, kind: "invalid" });
  });
});

describe("onApplicationsPaid", () => {
  it("closes the journey, wins the lead and notifies the team", async () => {
    await mint();
    db.tables.applications.push({ id: "app-1", user_id: null, customer_mobile: MOBILE, service_slug: "passport", service_name: "Passport", assigned_agent_id: null });
    await onApplicationsPaid(db as never, ["app-1"]);

    expect(db.tables.whatsapp_journey_links[0]).toMatchObject({ status: "paid", application_ids: ["app-1"] });
    expect(db.tables.leads[0]).toMatchObject({ pipeline_stage: "won", status: "converted", converted_application_id: "app-1" });
    expect(createAdminNotification).toHaveBeenCalled();
    // Auto-assignment is off unless configured.
    expect(db.tables.applications[0].assigned_agent_id).toBeNull();
  });

  it("auto-assigns to the least busy configured agent", async () => {
    process.env.APPLICATION_AUTO_ASSIGN = "on";
    db.tables.profiles.push({ id: "agent-a", role: "agent", active: true }, { id: "agent-b", role: "agent", active: true });
    db.tables.applications.push(
      { id: "busy-1", assigned_agent_id: "agent-a", status: "processing" },
      { id: "app-2", user_id: null, customer_mobile: MOBILE, service_slug: "passport", service_name: "Passport", assigned_agent_id: null },
    );
    await onApplicationsPaid(db as never, ["app-2"]);
    expect(db.tables.applications.find((a) => a.id === "app-2")?.assigned_agent_id).toBe("agent-b");
    expect(db.tables.application_assignment_history[0]).toMatchObject({ assigned_user_id: "agent-b", assigned_by_system: true });
    expect(recordAssignment).toHaveBeenCalledWith(expect.objectContaining({ assigneeUserId: "agent-b", actorOrigin: "system" }));
  });

  it("reads the assignment pool from the environment", async () => {
    db.tables.profiles.push({ id: "11111111-1111-4111-8111-111111111111", role: "agent", active: true }, { id: "agent-x", role: "agent", is_active: false });
    expect(await autoAssignPool(db as never, {} as NodeJS.ProcessEnv)).toEqual([]);
    expect(await autoAssignPool(db as never, { APPLICATION_AUTO_ASSIGN: "on" } as unknown as NodeJS.ProcessEnv)).toEqual([
      "11111111-1111-4111-8111-111111111111",
    ]);
    expect(
      await autoAssignPool(db as never, {
        APPLICATION_AUTO_ASSIGN_AGENT_IDS: "11111111-1111-4111-8111-111111111111, junk",
      } as unknown as NodeJS.ProcessEnv),
    ).toEqual(["11111111-1111-4111-8111-111111111111"]);
  });
});
