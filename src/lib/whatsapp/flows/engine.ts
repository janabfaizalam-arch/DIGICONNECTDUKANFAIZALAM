import {
  findScreen,
  nextScreen,
  validateScreenData,
  type FlowAnswers,
  type FlowDefinition,
  type FlowOption,
  type FlowScreenConfig,
} from "@/lib/whatsapp/flows/definition";

/**
 * The Flow endpoint's brain, independent of HTTP, crypto and the database so
 * it can be tested on its own. Given one decrypted request from Meta it
 * decides the response and the session change.
 *
 * Actions (data_api_version 3.0):
 *   ping            health check → { data: { status: "active" } }
 *   data.error      client error notification → { data: { acknowledged: true } }
 *   INIT            open the first screen
 *   BACK            re-open the screen asked for (or the current one)
 *   data_exchange   validate the screen's answers, then the next screen or SUCCESS
 *
 * Only the flow_token goes back in the final response: answers stay in
 * `whatsapp_flow_sessions`, not in the customer's chat or webhook payloads.
 */

export type FlowSession = {
  id: string;
  flowToken: string;
  definitionId: string;
  conversationId: string | null;
  status: "sent" | "in_progress" | "completed" | "expired" | "failed";
  currentScreen: string | null;
  answers: FlowAnswers;
  expiresAt: string;
};

export type FlowSessionPatch = Partial<Pick<FlowSession, "status" | "currentScreen" | "answers">> & {
  completedAt?: string;
};

export type FlowEngineDeps = {
  loadSession: (flowToken: string) => Promise<FlowSession | null>;
  loadDefinition: (definitionId: string) => Promise<FlowDefinition | null>;
  saveSession: (sessionId: string, patch: FlowSessionPatch) => Promise<void>;
  /** Runtime option lists, e.g. the service catalogue. */
  loadOptions?: (source: "services") => Promise<FlowOption[]>;
  now?: () => Date;
};

export type FlowEngineResult =
  /** 200 with this JSON, encrypted. */
  | { kind: "respond"; response: Record<string, unknown>; event: string }
  /** 427: token unknown, expired or already used — Meta disables the CTA. */
  | { kind: "invalid_token"; reason: string }
  /** 400-class problem with the request itself (still answered encrypted where possible). */
  | { kind: "bad_request"; reason: string };

const MAX_ANSWER_KEYS = 200;

export async function handleFlowRequest(body: Record<string, unknown>, deps: FlowEngineDeps): Promise<FlowEngineResult> {
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "ping") return { kind: "respond", response: { data: { status: "active" } }, event: "ping" };

  const data = body.data && typeof body.data === "object" && !Array.isArray(body.data) ? (body.data as Record<string, unknown>) : {};
  if (typeof data.error === "string") {
    // The client reports a problem showing our last response. Acknowledge; the
    // route logs the error key only.
    return { kind: "respond", response: { data: { acknowledged: true } }, event: `client_error:${data.error.slice(0, 60)}` };
  }

  if (action !== "INIT" && action !== "BACK" && action !== "data_exchange") {
    return { kind: "bad_request", reason: "unknown_action" };
  }

  const flowToken = typeof body.flow_token === "string" ? body.flow_token : "";
  if (flowToken.length < 32 || flowToken.length > 256) return { kind: "invalid_token", reason: "malformed" };

  const session = await deps.loadSession(flowToken);
  if (!session) return { kind: "invalid_token", reason: "unknown" };
  const now = deps.now?.() ?? new Date();
  if (session.status === "completed") return { kind: "invalid_token", reason: "completed" };
  if (session.status === "expired" || session.status === "failed") return { kind: "invalid_token", reason: session.status };
  if (Date.parse(session.expiresAt) <= now.getTime()) {
    await deps.saveSession(session.id, { status: "expired" });
    return { kind: "invalid_token", reason: "expired" };
  }

  const definition = await deps.loadDefinition(session.definitionId);
  if (!definition) return { kind: "invalid_token", reason: "definition_missing" };
  const config = definition.config;

  if (action === "INIT") {
    const first = findScreen(config, config.firstScreen)!;
    await deps.saveSession(session.id, { status: "in_progress", currentScreen: first.id });
    return { kind: "respond", response: await screenResponse(first, session.answers, deps), event: "init" };
  }

  if (action === "BACK") {
    const screen = findScreen(config, typeof body.screen === "string" ? body.screen : null) ?? findScreen(config, session.currentScreen) ?? findScreen(config, config.firstScreen)!;
    await deps.saveSession(session.id, { status: "in_progress", currentScreen: screen.id });
    return { kind: "respond", response: await screenResponse(screen, session.answers, deps), event: "back" };
  }

  // data_exchange
  const screen = findScreen(config, typeof body.screen === "string" ? body.screen : null);
  if (!screen) return { kind: "bad_request", reason: "unknown_screen" };

  const options = await optionsFor(screen, deps);
  const checked = validateScreenData(screen, data, options);
  if (!checked.ok) {
    const first = Object.values(checked.errors)[0];
    return {
      kind: "respond",
      response: await screenResponse(screen, session.answers, deps, {
        error_message: first ?? "Kripya jaankari theek karein.",
        error_messages: checked.errors,
      }),
      event: "validation_error",
    };
  }

  const answers: FlowAnswers = { ...session.answers, ...checked.answers };
  if (Object.keys(answers).length > MAX_ANSWER_KEYS) return { kind: "bad_request", reason: "too_many_answers" };

  const nextId = nextScreen(screen, answers);
  if (nextId) {
    const next = findScreen(config, nextId)!;
    await deps.saveSession(session.id, { status: "in_progress", currentScreen: next.id, answers });
    return { kind: "respond", response: await screenResponse(next, answers, deps), event: "next" };
  }

  await deps.saveSession(session.id, {
    status: "completed",
    currentScreen: screen.id,
    answers,
    completedAt: now.toISOString(),
  });
  return {
    kind: "respond",
    response: {
      screen: "SUCCESS",
      data: { extension_message_response: { params: { flow_token: flowToken } } },
    },
    event: "complete",
  };
}

async function optionsFor(screen: FlowScreenConfig, deps: FlowEngineDeps): Promise<Record<string, FlowOption[]>> {
  const out: Record<string, FlowOption[]> = {};
  for (const field of screen.fields) {
    if (field.optionsSource && deps.loadOptions) out[field.name] = await deps.loadOptions(field.optionsSource);
  }
  return out;
}

/** The data a screen needs: static data, `<field>_options` lists, answers if asked, and any error. */
async function screenResponse(
  screen: FlowScreenConfig,
  answers: FlowAnswers,
  deps: FlowEngineDeps,
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const data: Record<string, unknown> = { ...(screen.data ?? {}) };
  const dynamic = await optionsFor(screen, deps);
  for (const field of screen.fields) {
    const options = dynamic[field.name] ?? field.options;
    if (options?.length) data[`${field.name}_options`] = options.map((o) => ({ id: o.id, title: o.title.slice(0, 30) }));
  }
  if (screen.includeAnswers) data.answers = answers;
  // Generated Flow JSON declares error_messages on every screen; always send it.
  return { screen: screen.id, data: { ...data, error_messages: {}, ...extra } };
}
