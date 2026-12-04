import { NextResponse } from "next/server";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { getClientIp } from "@/lib/auth/request-meta";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { fixedParam, type ParamSource } from "@/lib/whatsapp/broadcast-core";
import { runBroadcast } from "@/lib/whatsapp/broadcast-send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Queue a template to a list of numbers.
 *
 * `dryRun` returns the plan without queueing anything, which is what the
 * screen shows before asking for confirmation. The real send is rate limited
 * harder than a normal admin write: a broadcast is billed per recipient and
 * cannot be recalled, so a stuck button must not be able to send it five
 * times.
 */
/**
 * One placeholder's source, as the composer posts it.
 *
 * A plain string is still accepted and means "this value for everybody", so a
 * bookmarked screen or an older client keeps working; `{ column }` is the
 * per-recipient form.
 */
function readParamSource(raw: unknown): ParamSource {
  if (typeof raw === "string") return fixedParam(raw);

  const value = (raw ?? {}) as Record<string, unknown>;
  if (value.mode === "column") {
    return { mode: "column", column: Number(value.column) };
  }
  return fixedParam(String(value.value ?? ""));
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || !isAdminRole(await getCurrentUserRole(user))) {
    return NextResponse.json({ ok: false, error: "Admin access required." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Expected a JSON body." }, { status: 400 });
  }

  const dryRun = body.dryRun === true;

  if (!dryRun) {
    const rate = checkRateLimit(`wa-broadcast:${getClientIp(request)}`, 3, 60_000);
    if (!rate.ok) return rateLimitResponse(rate.retryAfter);
  }

  const result = await runBroadcast({
    templateName: String(body.templateName ?? ""),
    language: String(body.language ?? ""),
    params: Array.isArray(body.params) ? body.params.map(readParamSource) : [],
    recipientsRaw: String(body.recipientsRaw ?? ""),
    dryRun,
    createdBy: user.id,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
