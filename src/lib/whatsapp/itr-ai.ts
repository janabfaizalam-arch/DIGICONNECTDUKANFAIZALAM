import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { chatAsJson, type ChatTurn } from "@/lib/ai/gemini";
import {
  applyItrAiTurn,
  ITR_AI_SCHEMA,
  itrAiSystemPrompt,
  readItrAiTurn,
  type ItrDecision,
  type ItrInput,
} from "@/lib/whatsapp/itr-bot-core";

const HISTORY = 14;

/**
 * Ask the AI for this turn of the ITR chat. Null on any failure (no key,
 * timeout, bad JSON), so the caller keeps the rule-based reply.
 */
export async function askItrAi(supabase: SupabaseClient, conversationId: string, input: ItrInput): Promise<ItrDecision | null> {
  try {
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
      if (last && last.role === role) last.text += `\n${body}`;
      else turns.push({ role, text: body.slice(0, 1200) });
    }
    const current = String(input.text ?? "").trim();
    const last = turns[turns.length - 1];
    if (!last || last.role !== "user" || !last.text.includes(current)) turns.push({ role: "user", text: current });
    while (turns.length && turns[0].role !== "user") turns.shift();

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
