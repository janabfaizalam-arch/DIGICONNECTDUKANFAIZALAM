import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { chatAsJson, type ChatTurn } from "@/lib/ai/gemini";
import { getPublicServices } from "@/lib/services";
import {
  applyAssistantTurn,
  ASSISTANT_SCHEMA,
  assistantSystemPrompt,
  readAssistantTurn,
  serviceFacts,
} from "@/lib/whatsapp/assistant-core";
import type { CatalogService } from "@/lib/whatsapp/journey-core";
import type { BotDecision, BotInput } from "@/lib/whatsapp/vle-bot-core";

const HISTORY = 16;
const FACTS_TTL_MS = 10 * 60 * 1000;
let factsCache: { at: number; text: string } | null = null;

/** The chat so far, as alternating turns ending with the customer's message. */
export async function loadChatTurns(supabase: SupabaseClient, conversationId: string, current: string): Promise<ChatTurn[]> {
  const { data: rows } = await supabase
    .from("whatsapp_messages")
    .select("direction, message_body, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(HISTORY);

  const turns: ChatTurn[] = [];
  for (const row of [...(rows ?? [])].reverse()) {
    const body = String(row.message_body ?? "").trim();
    if (!body) continue;
    const role = row.direction === "inbound" ? "user" : "model";
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.text += `\n${body.slice(0, 1200)}`;
    else turns.push({ role, text: body.slice(0, 1200) });
  }
  const text = current.trim();
  const last = turns[turns.length - 1];
  if (text && (!last || last.role !== "user" || !last.text.includes(text))) turns.push({ role: "user", text });
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

export async function loadServiceFacts(): Promise<string> {
  if (factsCache && Date.now() - factsCache.at < FACTS_TTL_MS) return factsCache.text;
  try {
    const services = await getPublicServices();
    const text = serviceFacts(
      services.map((s) => ({
        slug: s.slug,
        title: s.title,
        price: s.amount ? s.offerPrice || s.priceLabel : s.priceLabel,
        documents: s.documents,
        about: s.shortDescription,
      })),
    );
    factsCache = { at: Date.now(), text };
    return text;
  } catch (error) {
    console.warn("[wa-assistant] facts_failed", { error: error instanceof Error ? error.message : "unknown" });
    return factsCache?.text ?? "";
  }
}

/**
 * Ask the AI for this turn. Null on any failure (no key, all models busy,
 * bad JSON), so the caller keeps the rule-based reply.
 */
export async function askAssistant(input: {
  supabase: SupabaseClient;
  conversationId: string;
  bot: BotInput;
  decision: BotDecision;
  catalog: CatalogService[];
}): Promise<BotDecision | null> {
  try {
    const [turns, services] = await Promise.all([
      loadChatTurns(input.supabase, input.conversationId, String(input.bot.text ?? "")),
      loadServiceFacts(),
    ]);
    const raw = await chatAsJson({
      system: assistantSystemPrompt({
        services,
        profileName: input.bot.profileName,
        handedOff: input.bot.state?.step === "handoff",
        now: input.bot.now,
      }),
      turns,
      responseSchema: ASSISTANT_SCHEMA,
    });
    const ai = readAssistantTurn(raw, input.catalog);
    if (!ai) {
      console.warn("[wa-assistant] unusable reply");
      return null;
    }
    console.info("[wa-assistant] replied", { apply: ai.applySlug, status: ai.wantsStatus, team: ai.wantsTeam });
    return applyAssistantTurn(input.bot, input.decision, ai, input.catalog);
  } catch (caught) {
    console.warn("[wa-assistant] failed", { error: caught instanceof Error ? caught.message.slice(0, 160) : "unknown" });
    return null;
  }
}
