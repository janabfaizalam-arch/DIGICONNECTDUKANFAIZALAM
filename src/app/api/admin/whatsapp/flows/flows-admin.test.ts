import { beforeEach, describe, expect, it, vi } from "vitest";

import { FakeSupabase } from "@/test/fake-supabase";

let db: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => db }));

let mockUser: { id: string } | null = { id: "admin-1" };
let mockRole: string | null = "admin";
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, getCurrentUser: vi.fn(async () => mockUser), getCurrentUserRole: vi.fn(async () => mockRole) };
});

import { GET as getFlowJson } from "@/app/api/admin/whatsapp/flows/[key]/json/route";
import { GET as listFlows, POST as installFlow } from "@/app/api/admin/whatsapp/flows/route";
import { ITR_FILING_FLOW } from "@/lib/whatsapp/flows/catalog";
import { definitionFromRow } from "@/lib/whatsapp/flows/definition";

let ip = 0;
const req = (body: unknown) =>
  new Request("https://www.rnos.in/api/admin/whatsapp/flows", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.9.0.${++ip}` },
    body: JSON.stringify(body),
  });
const jsonReq = (key: string, query = "") =>
  getFlowJson(new Request(`https://www.rnos.in/api/admin/whatsapp/flows/${key}/json${query}`, { headers: { "x-forwarded-for": `10.8.0.${++ip}` } }), {
    params: Promise.resolve({ key }),
  });

beforeEach(() => {
  mockUser = { id: "admin-1" };
  mockRole = "admin";
  db = new FakeSupabase({
    whatsapp_flow_definitions: [],
    services: [{ slug: "itr-filing", name: "ITR Filing", is_active: true }],
  });
});

describe("admin Flow install", () => {
  it("is admin-only", async () => {
    mockRole = "customer";
    expect((await installFlow(req({ key: "itr_filing", metaFlowId: "123456789" }))).status).toBe(403);
    expect((await jsonReq("itr_filing")).status).toBe(403);
    expect((await listFlows(new Request("https://www.rnos.in/api/admin/whatsapp/flows"))).status).toBe(403);
    mockUser = null;
    expect((await installFlow(req({ key: "itr_filing", metaFlowId: "123456789" }))).status).toBe(403);
    expect(db.tables.whatsapp_flow_definitions).toHaveLength(0);
  });

  it("rejects unknown keys and non-numeric Flow ids", async () => {
    expect((await installFlow(req({ key: "evil", metaFlowId: "123456789" }))).status).toBe(404);
    expect((await installFlow(req({ key: "itr_filing", metaFlowId: "abc" }))).status).toBe(400);
    expect(db.tables.whatsapp_flow_definitions).toHaveLength(0);
  });

  it("installs a draft that loads as a valid definition", async () => {
    const res = await installFlow(req({ key: "itr_filing", metaFlowId: "123456789" }));
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, version: 1, status: "draft", serviceActive: true, warning: null });
    const [row] = db.tables.whatsapp_flow_definitions;
    expect(row).toMatchObject({ key: "itr_filing", status: "draft", service_slug: "itr-filing", created_by: "admin-1" });
    expect(definitionFromRow(row).config).toEqual(ITR_FILING_FLOW.config);
  });

  it("publishing archives the previous published version", async () => {
    await installFlow(req({ key: "itr_filing", metaFlowId: "111111111", publish: true }));
    const second = await (await installFlow(req({ key: "itr_filing", metaFlowId: "222222222", publish: true }))).json();
    expect(second).toMatchObject({ version: 2, status: "published" });
    const rows = db.tables.whatsapp_flow_definitions;
    expect(rows.filter((r) => r.status === "published").map((r) => r.version)).toEqual([2]);
    expect(rows.find((r) => r.version === 1)?.status).toBe("archived");
  });

  it("warns when the service is not in the live catalogue (PAN today)", async () => {
    const body = await (await installFlow(req({ key: "pan_card_apply", metaFlowId: "123456789" }))).json();
    expect(body.serviceActive).toBe(false);
    expect(body.warning).toMatch(/pan-card/);
  });

  it("lists installed flows and the catalog", async () => {
    await installFlow(req({ key: "itr_filing", metaFlowId: "123456789" }));
    const body = await (await listFlows(new Request("https://www.rnos.in/api/admin/whatsapp/flows"))).json();
    expect(body.flows[0]).toMatchObject({ key: "itr_filing", valid: true });
    expect(body.catalog.map((c: { key: string }) => c.key)).toEqual(["pan_card_apply", "itr_filing"]);
  });
});

describe("admin Flow JSON", () => {
  it("returns Meta Flow JSON for a catalog key", async () => {
    const res = await jsonReq("pan_card_apply", "?download=1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("pan_card_apply.flow.json");
    const json = await res.json();
    expect(json.version).toBe("7.1");
    expect(json.routing_model).toEqual({ REQUEST: ["CORRECTION", "ADDRESS"], CORRECTION: ["ADDRESS"], ADDRESS: [] });
  });

  it("404s an unknown key", async () => {
    expect((await jsonReq("nope")).status).toBe(404);
  });
});
