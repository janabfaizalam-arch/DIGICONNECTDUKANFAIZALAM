import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { chatAsJson } from "@/lib/ai/gemini";
import { loadChatTurns, loadServiceFacts } from "@/lib/whatsapp/assistant";
import {
  applyBrainTurn,
  BRAIN_SCHEMA,
  brainSystemPrompt,
  readBrainState,
  readBrainTurn,
  type BrainDecision,
} from "@/lib/whatsapp/brain-core";
import type { CatalogService } from "@/lib/whatsapp/journey-core";

/**
 * Ask the one WhatsApp AI for this turn (see brain-core.ts). Null on any
 * failure (no key, every model busy, unusable JSON): the caller then falls
 * back to the rule-based bots, so the customer still gets an answer.
 */
export async function askBrain(input: {
  supabase: SupabaseClient;
  conversationId: string;
  metadata: Record<string, unknown>;
  text: string;
  profileName: string | null;
  catalog: CatalogService[];
}): Promise<BrainDecision | null> {
  try {
    const state = readBrainState(input.metadata);
    const now = new Date();
    const [turns, services] = await Promise.all([
      loadChatTurns(input.supabase, input.conversationId, input.text),
      loadServiceFacts(),
    ]);
    const raw = await chatAsJson({
      system: brainSystemPrompt({ services, profileName: input.profileName, state, catalog: input.catalog, now }),
      turns,
      responseSchema: BRAIN_SCHEMA,
    });
    const ai = readBrainTurn(raw, input.catalog);
    if (!ai) {
      console.warn("[wa-brain] unusable reply");
      return null;
    }
    const decision = applyBrainTurn({ ai, state, catalog: input.catalog, text: input.text, now });
    console.info("[wa-brain] replied", { intent: decision.intent, team: Boolean(decision.notifyTeam) });
    return decision;
  } catch (caught) {
    console.warn("[wa-brain] failed", { error: caught instanceof Error ? caught.message.slice(0, 160) : "unknown" });
    return null;
  }
}
