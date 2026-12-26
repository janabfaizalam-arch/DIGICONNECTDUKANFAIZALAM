import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { definitionFromRow, FlowConfigError, type FlowAnswers, type FlowDefinition, type FlowOption } from "@/lib/whatsapp/flows/definition";
import type { FlowEngineDeps, FlowSession, FlowSessionPatch } from "@/lib/whatsapp/flows/engine";

/** Supabase-backed storage for Flow definitions and sessions (service role). */

const DEFINITION_COLUMNS =
  "id, key, version, name, service_slug, meta_flow_id, status, cta_text, body_text, config, lead_field_map, session_ttl_minutes";
const SESSION_COLUMNS = "id, flow_token, definition_id, conversation_id, status, current_screen, answers, expires_at, lead_id";

export function sessionFromRow(row: Record<string, unknown>): FlowSession {
  return {
    id: String(row.id),
    flowToken: String(row.flow_token),
    definitionId: String(row.definition_id),
    conversationId: row.conversation_id ? String(row.conversation_id) : null,
    status: row.status as FlowSession["status"],
    currentScreen: row.current_screen ? String(row.current_screen) : null,
    answers: row.answers && typeof row.answers === "object" ? (row.answers as FlowAnswers) : {},
    expiresAt: String(row.expires_at),
  };
}

export async function loadSessionByToken(supabase: SupabaseClient, flowToken: string): Promise<FlowSession | null> {
  const { data, error } = await supabase.from("whatsapp_flow_sessions").select(SESSION_COLUMNS).eq("flow_token", flowToken).maybeSingle();
  if (error || !data) return null;
  return sessionFromRow(data as Record<string, unknown>);
}

export async function loadDefinitionById(supabase: SupabaseClient, id: string): Promise<FlowDefinition | null> {
  const { data, error } = await supabase.from("whatsapp_flow_definitions").select(DEFINITION_COLUMNS).eq("id", id).maybeSingle();
  if (error || !data) return null;
  return safeDefinition(data as Record<string, unknown>);
}

export async function loadPublishedDefinition(supabase: SupabaseClient, key: string): Promise<FlowDefinition | null> {
  const { data, error } = await supabase
    .from("whatsapp_flow_definitions")
    .select(DEFINITION_COLUMNS)
    .eq("key", key)
    .eq("status", "published")
    .maybeSingle();
  if (error || !data) return null;
  return safeDefinition(data as Record<string, unknown>);
}

function safeDefinition(row: Record<string, unknown>): FlowDefinition | null {
  try {
    return definitionFromRow(row);
  } catch (error) {
    if (error instanceof FlowConfigError) {
      console.error("[whatsapp-flows] invalid stored definition", { key: row.key, version: row.version, problem: error.message });
      return null;
    }
    throw error;
  }
}

export async function saveSessionPatch(supabase: SupabaseClient, sessionId: string, patch: FlowSessionPatch): Promise<void> {
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.status) update.status = patch.status;
  if (patch.currentScreen !== undefined) update.current_screen = patch.currentScreen;
  if (patch.answers) update.answers = patch.answers;
  if (patch.completedAt) update.completed_at = patch.completedAt;
  const { error } = await supabase.from("whatsapp_flow_sessions").update(update).eq("id", sessionId);
  if (error) throw new Error("flow_session_update_failed");
}

let servicesCache: { at: number; options: FlowOption[] } | null = null;

async function loadServiceOptions(): Promise<FlowOption[]> {
  if (servicesCache && Date.now() - servicesCache.at < 10 * 60_000) return servicesCache.options;
  const { getPublicServices } = await import("@/lib/services");
  const items = await getPublicServices();
  const options = items
    .filter((s) => s.slug && s.title)
    .slice(0, 100)
    .map((s) => ({ id: String(s.slug).slice(0, 80), title: String(s.title).slice(0, 30) }));
  servicesCache = { at: Date.now(), options };
  return options;
}

/** Test helper. */
export function __resetFlowOptionsCache() {
  servicesCache = null;
}

export function supabaseFlowDeps(supabase: SupabaseClient, overrides: Partial<FlowEngineDeps> = {}): FlowEngineDeps {
  return {
    loadSession: (token) => loadSessionByToken(supabase, token),
    loadDefinition: (id) => loadDefinitionById(supabase, id),
    saveSession: (id, patch) => saveSessionPatch(supabase, id, patch),
    loadOptions: async (source) => (source === "services" ? loadServiceOptions() : []),
    ...overrides,
  };
}
