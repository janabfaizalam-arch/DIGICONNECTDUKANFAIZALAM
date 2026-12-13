import { beforeEach, describe, expect, it, vi } from "vitest";

const openJourneyLink = vi.fn();
vi.mock("@/lib/whatsapp/journey", () => ({ openJourneyLink: (...a: unknown[]) => openJourneyLink(...a) }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => null }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => null }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseRouteHandlerClient: async () => null }));

import { POST } from "@/app/api/whatsapp-journey/open/route";

const TOKEN = "A".repeat(43);

function post(body: string, headers: Record<string, string> = {}) {
  return new Request("https://www.rnos.in/api/whatsapp-journey/open", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250)}`, ...headers },
    body,
  });
}

describe("POST /api/whatsapp-journey/open", () => {
  beforeEach(() => openJourneyLink.mockReset());

  it("refuses a cross-site form post", async () => {
    const res = await POST(post(`token=${TOKEN}`, { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
    expect(openJourneyLink).not.toHaveBeenCalled();
  });

  it("accepts our own form from an in-app browser that sends Origin: null", async () => {
    openJourneyLink.mockResolvedValueOnce({ ok: true, kind: "signed_in", redirectTo: "/apply/passport?wj=y", userId: "u" });
    const res = await POST(post(`token=${TOKEN}`, { origin: "null", "sec-fetch-site": "same-origin" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://www.rnos.in/apply/passport?wj=y");
  });

  it("matches the Origin against the public host, not the internal URL", async () => {
    openJourneyLink.mockResolvedValueOnce({ ok: false, kind: "invalid" });
    const res = await POST(post(`token=${TOKEN}`, { origin: "https://rnos.in", host: "www.rnos.in" }));
    expect(res.status).toBe(303);
  });

  it("refuses a post the browser marks cross-site", async () => {
    const res = await POST(post(`token=${TOKEN}`, { origin: "null", "sec-fetch-site": "cross-site" }));
    expect(res.status).toBe(403);
  });

  it("sends a malformed token to the expired page without a lookup", async () => {
    const res = await POST(post("token=nope"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://www.rnos.in/w/expired");
    expect(openJourneyLink).not.toHaveBeenCalled();
  });

  it("redirects to where the journey says, on this site only", async () => {
    openJourneyLink.mockResolvedValueOnce({ ok: true, kind: "signed_in", redirectTo: "/apply/passport?wj=x", userId: "u" });
    const res = await POST(post(`token=${TOKEN}`, { origin: "https://www.rnos.in" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://www.rnos.in/apply/passport?wj=x");
  });

  it("sends an unknown link to the expired page", async () => {
    openJourneyLink.mockResolvedValueOnce({ ok: false, kind: "invalid" });
    const res = await POST(post(`token=${TOKEN}`));
    expect(res.headers.get("location")).toBe("https://www.rnos.in/w/expired");
  });
});
