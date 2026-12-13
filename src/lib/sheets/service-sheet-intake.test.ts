/**
 * Rows typed in the service sheet become applications; Status picked in the
 * sheet is applied and messaged.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { FakeSupabase } from "@/test/fake-supabase";
import { SERVICE_SHEET_HEADERS } from "@/lib/sheets/service-sheet-core";

let db: FakeSupabase;
let sheetRows: string[][];
const writes: Array<{ range: string; values: unknown[][] }> = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => db }));
vi.mock("@/lib/sheets/service-sheet", () => ({
  a1: (tab: string, range: string) => `'${tab}'!${range}`,
  prepareServiceSheet: async () => ({ ok: true, filled: false }),
  sheets: async (path: string, init?: { body?: string }) => {
    if (init?.body) {
      const body = JSON.parse(init.body) as { data?: Array<{ range: string; values: unknown[][] }> };
      writes.push(...(body.data ?? []));
      return { ok: true, body: {} };
    }
    return { ok: true, body: { values: sheetRows } };
  },
  writeRows: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/pincode", () => ({
  lookupIndianPincode: async () => ({ ok: true, location: { city: "Orai", district: "Jalaun", state: "Uttar Pradesh" } }),
}));
vi.mock("@/lib/agent-services", () => ({
  getAgentServiceBySlug: async () => ({ slug: "cm-kamal-yojana", public_price: 199, customer_fee: 90, is_active: true }),
}));
const createWalkInApplication = vi.fn(async (input: Record<string, unknown>) => {
  void input;
  db.tables.applications.push({ id: "app-new", status: "payment_pending", payment_status: "pending", form_data: {}, customer_details: {} });
  return { ok: true, applicationId: "app-new" };
});
vi.mock("@/lib/crm/walk-in-application", () => ({
  createWalkInApplication: (input: Record<string, unknown>) => createWalkInApplication(input),
}));
const emitStatus = vi.fn(async (input: Record<string, unknown>) => {
  void input;
  return { ok: true };
});
vi.mock("@/lib/automation/producers/status-changed", () => ({
  emitApplicationStatusChangedFromHistory: (input: Record<string, unknown>) => emitStatus(input),
}));
const trigger = vi.fn(async (event: string, id: string) => {
  void event;
  void id;
  return { success: true };
});
vi.mock("@/lib/whatsapp-automation", () => ({
  triggerWhatsAppNotification: (event: string, id: string) => trigger(event, id),
}));
vi.mock("@/lib/whatsapp/application-notify", () => ({ sendApplicationWhatsApp: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/ap-commission-settlement", () => ({ settleCommissionForCompletedApplication: async () => ({ ok: true }) }));
vi.mock("@/lib/automation/delivery-mode", () => ({ resolveCrmNotificationDeliveryMode: () => "direct" }));

import { processServiceSheet } from "@/lib/sheets/service-sheet-intake";

const CONFIG = { spreadsheetId: "1PtVgDQX-JCS0SHWI4_4bsC1mPdxcWRWLTFAz3U9CZlg", tab: "CM KAMAL Yojna" };

function row(values: Record<string, string>): string[] {
  return SERVICE_SHEET_HEADERS.map((header) => values[header] ?? "");
}

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  db = new FakeSupabase({
    profiles: [{ id: "admin-1", role: "admin", created_at: "2026-01-01" }],
    applications: [],
    status_logs: [],
    application_status_logs: [],
    notifications: [],
  });
});

describe("processServiceSheet", () => {
  it("turns a typed row into an office application and fills the place from the pincode", async () => {
    sheetRows = [row({ Naam: "Rani Sahu", Mobile: "7881107281", Pincode: "285001", "Mata ka naam": "Kamla" })];

    const summary = await processServiceSheet("cm-kamal-yojana", CONFIG);

    expect(summary).toMatchObject({ created: 1, filled: 1, errors: [] });
    expect(createWalkInApplication).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "admin-1",
        serviceSlug: "cm-kamal-yojana",
        priceOverride: 199,
        newCustomer: expect.objectContaining({ fullName: "Rani Sahu", mobile: "7881107281", city: "Orai", state: "Uttar Pradesh" }),
      }),
    );
    // The row is claimed with its application id at once.
    expect(writes.some((w) => w.range.endsWith("R2") && w.values[0][0] === "app-new")).toBe(true);
    expect((db.tables.applications[0].form_data as Record<string, unknown>).mother_name).toBe("Kamla");
  });

  it("waits while the row is incomplete", async () => {
    sheetRows = [row({ Naam: "Rani Sahu" })];
    const summary = await processServiceSheet("cm-kamal-yojana", CONFIG);
    expect(summary.created).toBe(0);
    expect(createWalkInApplication).not.toHaveBeenCalled();
  });

  it("applies a Status a person picked and messages the customer", async () => {
    db.tables.applications.push({
      id: "app-1",
      status: "submitted",
      payment_status: "paid",
      service_name: "CM KAMAL Yojana",
      customer_mobile: "7881107281",
      customer_details: { name: "Rani Sahu", address: "Rampur" },
      form_data: { mother_name: "Kamla" },
    });
    sheetRows = [
      row({
        Naam: "Rani Sahu",
        "Mata ka naam": "Kamla",
        "Gaon / Mohalla": "Rampur",
        Payment: "Paid",
        Status: "Documents required",
        "System ID": "app-1",
        Sync: "Paid|Submitted",
      }),
    ];

    const summary = await processServiceSheet("cm-kamal-yojana", CONFIG);

    expect(summary.updated).toBe(1);
    expect(db.tables.applications[0].status).toBe("documents_required");
    expect(db.tables.application_status_logs).toHaveLength(1);
    expect(emitStatus).toHaveBeenCalledWith(expect.objectContaining({ newStatus: "documents_required", recipientMobile: "7881107281" }));
  });

  it("leaves a row alone when only the admin panel changed it", async () => {
    db.tables.applications.push({ id: "app-1", status: "in_progress", payment_status: "paid", customer_details: {}, form_data: {} });
    sheetRows = [row({ Payment: "Paid", Status: "Submitted", "System ID": "app-1", Sync: "Paid|Submitted" })];

    const summary = await processServiceSheet("cm-kamal-yojana", CONFIG);

    expect(summary.updated).toBe(0);
    expect(db.tables.applications[0].status).toBe("in_progress");
  });
});
