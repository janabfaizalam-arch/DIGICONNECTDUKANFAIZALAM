import { describe, expect, it, vi } from "vitest";

import { askGemini, buildCatalogueContext } from "@/lib/whatsapp/bot/ai-responder";
import type { BotService } from "@/lib/whatsapp/bot/replies";

const SERVICES: BotService[] = [
  { slug: "pan-card", title: "PAN Card", shortDescription: "Naya PAN", priceLabel: "₹499", amount: 499, documents: ["Aadhaar card"] },
];
const SITE = "https://www.rnos.in";

function answer(body: Record<string, unknown>) {
  return vi.fn().mockResolvedValue(JSON.stringify(body));
}

describe("askGemini", () => {
  it("sends masked customer text and the catalogue, never the raw identity number", async () => {
    const generate = answer({ reply: "Ji, PAN ki fees ₹499 hai.", handover: false, confidence: 0.9, intent: "price_question" });
    const out = await askGemini({ customerText: "PAN fees? mera aadhaar 1234 5678 9012", services: SERVICES, siteUrl: SITE, generate });
    expect(out).toMatchObject({ ok: true, action: "reply", reply: "Ji, PAN ki fees ₹499 hai." });
    const { prompt, system } = generate.mock.calls[0][0];
    expect(prompt).not.toContain("1234 5678 9012");
    expect(prompt).toContain("[id-number]");
    expect(prompt).toContain("slug=pan-card | PAN Card | price: ₹499");
    expect(system).toMatch(/Never ask for OTP/);
  });

  it("hands over when the model says so", async () => {
    const generate = answer({ reply: "Team reply karegi.", handover: true, confidence: 0.9, intent: "refund" });
    expect(await askGemini({ customerText: "refund", services: SERVICES, siteUrl: SITE, generate })).toMatchObject({
      action: "handover",
      reason: "model_handover",
    });
  });

  it("hands over on low confidence", async () => {
    const generate = answer({ reply: "Shayad ₹499.", handover: false, confidence: 0.3, intent: "x" });
    expect(await askGemini({ customerText: "?", services: SERVICES, siteUrl: SITE, generate })).toMatchObject({
      action: "handover",
      reason: "low_confidence",
    });
  });

  it("hands over when the reply invents a price", async () => {
    const generate = answer({ reply: "Fees ₹299 hai.", handover: false, confidence: 0.95, intent: "price" });
    expect(await askGemini({ customerText: "fees?", services: SERVICES, siteUrl: SITE, generate })).toMatchObject({
      action: "handover",
      reason: "guardrail",
      flags: ["unknown_price"],
    });
  });

  it("reports malformed output and errors as failures, not replies", async () => {
    expect(await askGemini({ customerText: "x", services: SERVICES, siteUrl: SITE, generate: vi.fn().mockResolvedValue("not json") }))
      .toMatchObject({ ok: false, failure: "upstream" });
    const rateLimited = vi.fn().mockRejectedValue(Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 }));
    expect(await askGemini({ customerText: "x", services: SERVICES, siteUrl: SITE, generate: rateLimited })).toMatchObject({
      ok: false,
      failure: "rate_limited",
    });
  });

  it("is not_configured without a key", async () => {
    expect(await askGemini({ customerText: "x", services: SERVICES, siteUrl: SITE, env: {} as NodeJS.ProcessEnv })).toMatchObject({
      ok: false,
      failure: "not_configured",
    });
  });
});

describe("buildCatalogueContext", () => {
  it("caps the catalogue at 40 services", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...SERVICES[0], slug: `s${i}` }));
    expect(buildCatalogueContext(many, SITE).split("\n").filter((l) => l.startsWith("- slug=")).length).toBe(40);
  });
});
