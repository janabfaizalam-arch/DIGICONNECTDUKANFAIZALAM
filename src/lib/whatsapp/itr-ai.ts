import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { chatAsJson } from "@/lib/ai/gemini";
import { loadChatTurns } from "@/lib/whatsapp/assistant";
import {
  applyItrAiTurn,
  ITR_AI_SCHEMA,
  itrAiSystemPrompt,
  readItrAiTurn,
  type ItrDecision,
  type ItrInput,
} from "@/lib/whatsapp/itr-bot-core";

/**
 * Ask the AI for this turn of the ITR chat. Null on any failure (no key,
 * timeout, bad JSON), so the caller keeps the rule-based reply.
 */
export async function askItrAi(supabase: SupabaseClient, conversationId: string, input: ItrInput): Promise<ItrDecision | null> {
  try {
    const turns = await loadChatTurns(supabase, conversationId, String(input.text ?? ""));
    const raw = await chatAsJson({ system: itrAiSystemPrompt(input.state, input.now), turns, responseSchema: ITR_AI_SCHEMA });
    const ai = readItrAiTurn(raw);
    if (!ai) {
      console.warn("[itr-ai] unusable reply");
      return null;
    }
    return applyItrAiTurn(input, ai);
  } catch (caught) {
    console.warn("[itr-ai] failed", { error: caught instanceof Error ? caught.message.slice(0, 160) : "unknown" });
    return null;
  }
}
