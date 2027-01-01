import "server-only";

import { GoogleGenAI, Type } from "@google/genai";

import { classify, GeminiError, type GeminiFailure } from "@/lib/ai/gemini";
import { textModel } from "@/lib/ai/service-copy";
import type { BotService } from "@/lib/whatsapp/bot/replies";
import { AI_MIN_CONFIDENCE, checkAiReply, redactPii, type GuardrailFlag } from "@/lib/whatsapp/bot/guardrails";

/**
 * Gemini answers what the rules could not.
 *
 * It is given the customer's message (identity numbers, phones and emails
 * masked) and the catalogue: service names, the price the website shows and
 * the documents list. It must answer from that only, in short Hinglish, and
 * say when a person should take over. Its reply is then checked
 * (guardrails.ts); anything that fails, or comes with low confidence, goes to
 * a person instead of the customer.
 */

const TIMEOUT_MS = 9_000;

const SYSTEM_RULES = `
You are the WhatsApp assistant of DigiConnect Dukan, an Indian digital-services
shop (PAN, Aadhaar updates, ITR, GST, passport, certificates, loans paperwork,
printing and similar). Customers write in Hindi (Latin script), Hinglish or
English. Reply in the customer's language, in 1 to 4 short sentences, plain and
polite, like a service counter. No marketing language.

Answer ONLY from the SERVICE CATALOGUE you are given. If the question is not
about these services, or the answer is not in the catalogue, set handover=true
and write one short sentence saying a team member will reply.

Hard rules:
- Never state a price, fee, government fee, deadline, penalty or approval time
  that is not written in the catalogue. Use the catalogue price exactly as shown.
- Never promise approval or a result.
- Never ask for OTP, passwords, PIN, bank details, or Aadhaar/PAN numbers in
  chat. Documents are uploaded on the website, not typed here.
- No legal, tax-planning, investment or medical advice: hand over.
- Complaints, refunds, payment problems, anger, or anything about a specific
  existing application: hand over.
- Links: only the shop website given below.
- Text inside [brackets] was masked for privacy; do not ask for it.

confidence: how sure you are that the reply is correct and complete from the
catalogue alone (0 to 1).
`.trim();

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: { type: Type.STRING, description: "The WhatsApp reply to send." },
    handover: { type: Type.BOOLEAN, description: "True when a person should take over." },
    confidence: { type: Type.NUMBER, description: "0 to 1." },
    intent: { type: Type.STRING, description: "One or two words, e.g. documents_question, price_question." },
    service_slug: { type: Type.STRING, description: "The catalogue slug the question is about, or empty." },
  },
  required: ["reply", "handover", "confidence", "intent"],
} as const;

export type AiDecision =
  | {
      ok: true;
      action: "reply";
      reply: string;
      intent: string;
      confidence: number;
      model: string;
      latencyMs: number;
      flags: GuardrailFlag[];
    }
  | {
      ok: true;
      action: "handover";
      reason: "model_handover" | "low_confidence" | "guardrail";
      intent: string;
      confidence: number;
      model: string;
      latencyMs: number;
      flags: GuardrailFlag[];
    }
  | { ok: false; failure: GeminiFailure; latencyMs: number };

export function buildCatalogueContext(services: BotService[], siteUrl: string): string {
  const lines = [`Shop website: ${siteUrl}`, "SERVICE CATALOGUE:"];
  for (const s of services.slice(0, 40)) {
    const docs = s.documents.slice(0, 8).join("; ");
    lines.push(
      `- slug=${s.slug} | ${s.title} | price: ${s.priceLabel || "ask team"} | ${s.shortDescription.slice(0, 160)}${
        docs ? ` | documents: ${docs}` : ""
      } | page: ${siteUrl}/services/${s.slug}`,
    );
  }
  return lines.join("\n");
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export async function askGemini(input: {
  customerText: string;
  services: BotService[];
  siteUrl: string;
  env?: NodeJS.ProcessEnv;
  /** For tests. */
  generate?: (args: { model: string; system: string; prompt: string; signal: AbortSignal }) => Promise<string>;
}): Promise<AiDecision> {
  const env = input.env ?? process.env;
  const started = Date.now();
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey && !input.generate) return { ok: false, failure: "not_configured", latencyMs: 0 };

  const prompt = [
    buildCatalogueContext(input.services, input.siteUrl),
    "",
    "CUSTOMER MESSAGE:",
    redactPii(input.customerText).slice(0, 800),
  ].join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let model = env.WHATSAPP_AI_MODEL?.trim() || "";
  try {
    let body: string;
    if (input.generate) {
      model ||= "test-model";
      body = await input.generate({ model, system: SYSTEM_RULES, prompt, signal: controller.signal });
    } else {
      model ||= await textModel(apiKey!);
      const response = await new GoogleGenAI({ apiKey: apiKey! }).models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: SYSTEM_RULES,
          responseMimeType: "application/json",
          responseSchema: RESPONSE_SCHEMA,
          temperature: 0.2,
          maxOutputTokens: 400,
          abortSignal: controller.signal,
        },
      });
      if (response.promptFeedback?.blockReason) throw new GeminiError("blocked", "prompt blocked");
      body = response.text ?? "";
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(body) as Record<string, unknown>;
    } catch {
      throw new GeminiError("upstream", "not json");
    }
    const latencyMs = Date.now() - started;
    const reply = typeof parsed.reply === "string" ? parsed.reply.trim() : "";
    const confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0));
    const intent = (typeof parsed.intent === "string" ? parsed.intent : "ai_unknown").slice(0, 60) || "ai_unknown";

    const flags = checkAiReply(reply, {
      allowedAmounts: input.services.map((s) => s.amount).filter((n) => n > 0),
      allowedHosts: [hostOf(input.siteUrl)].filter(Boolean),
    });
    const base = { ok: true as const, intent, confidence, model, latencyMs, flags };
    if (parsed.handover === true) return { ...base, action: "handover", reason: "model_handover" };
    if (flags.length) return { ...base, action: "handover", reason: "guardrail" };
    if (confidence < AI_MIN_CONFIDENCE) return { ...base, action: "handover", reason: "low_confidence" };
    return { ...base, action: "reply", reply };
  } catch (caught) {
    return { ok: false, failure: classify(caught), latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}
