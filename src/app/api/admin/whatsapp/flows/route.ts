import { NextResponse } from "next/server";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { definitionFromRow, FlowConfigError } from "@/lib/whatsapp/flows/definition";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Staff: list Flow definitions (all versions) with a config check, for the
 * inbox "send form" picker and the future Flow Builder. Read-only.
 */
export async function GET(request: Request) {
  const rate = checkRateLimit(`admin-wa-flows:${getClientIp(request)}`, 60, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);
  if (!user || !isAdminRole(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });

  const { data, error } = await supabase
    .from("whatsapp_flow_definitions")
    .select("id, key, version, name, service_slug, meta_flow_id, status, cta_text, body_text, config, lead_field_map, session_ttl_minutes, updated_at")
    .order("key", { ascending: true })
    .order("version", { ascending: false })
    .limit(200);
  if (error) return NextResponse.json({ error: "Could not load flows" }, { status: 500 });

  const flows = (data ?? []).map((row) => {
    let problem: string | null = null;
    try {
      definitionFromRow(row as Record<string, unknown>);
    } catch (e) {
      problem = e instanceof FlowConfigError ? e.message : "invalid";
    }
    return {
      id: row.id,
      key: row.key,
      version: row.version,
      name: row.name,
      serviceSlug: row.service_slug,
      metaFlowId: row.meta_flow_id,
      status: row.status,
      updatedAt: row.updated_at,
      valid: problem === null,
      problem,
    };
  });
  return NextResponse.json({ ok: true, flows });
}
