import { randomUUID } from "node:crypto";

import { NextResponse } from "next/server";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { findCatalogFlow, FLOW_CATALOG } from "@/lib/whatsapp/flows/catalog";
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
  const catalog = FLOW_CATALOG.map((f) => ({ key: f.key, name: f.name, serviceSlug: f.serviceSlug }));
  return NextResponse.json({ ok: true, flows, catalog });
}

const META_FLOW_ID = /^[0-9]{5,32}$/;

/**
 * Admin: install a built-in service Flow (catalog.ts) as a new version, linked
 * to the Flow id from WhatsApp Manager. `publish: true` makes it the live
 * version for its key and archives the previous one; customers only ever get
 * the published version. Body: { key, metaFlowId, publish? }.
 */
export async function POST(request: Request) {
  const rate = checkRateLimit(`admin-wa-flows-install:${getClientIp(request)}`, 20, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);
  if (!user || !isAdminRole(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const key = typeof body?.key === "string" ? body.key : "";
  const metaFlowId = typeof body?.metaFlowId === "string" ? body.metaFlowId.trim() : "";
  const publish = body?.publish === true;
  const flow = findCatalogFlow(key);
  if (!flow) return NextResponse.json({ error: "Unknown flow key" }, { status: 404 });
  if (!META_FLOW_ID.test(metaFlowId)) return NextResponse.json({ error: "metaFlowId must be the numeric Flow id" }, { status: 400 });

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });

  const { data: latest, error: latestError } = await supabase
    .from("whatsapp_flow_definitions")
    .select("version")
    .eq("key", flow.key)
    .order("version", { ascending: false })
    .limit(1);
  if (latestError) return NextResponse.json({ error: "Could not load flows" }, { status: 500 });
  const version = Number(latest?.[0]?.version ?? 0) + 1;

  const id = randomUUID();
  const now = new Date().toISOString();
  const { error: insertError } = await supabase.from("whatsapp_flow_definitions").insert({
    id,
    key: flow.key,
    version,
    name: flow.name,
    service_slug: flow.serviceSlug,
    meta_flow_id: metaFlowId,
    status: "draft",
    cta_text: flow.ctaText,
    body_text: flow.bodyText,
    config: flow.config,
    lead_field_map: flow.leadFieldMap,
    session_ttl_minutes: flow.sessionTtlMinutes,
    created_by: user.id,
    created_at: now,
    updated_at: now,
  });
  if (insertError) return NextResponse.json({ error: "Could not save flow" }, { status: 500 });

  if (publish) {
    // Archive first: only one published version per key is allowed (unique index).
    const archived = await supabase
      .from("whatsapp_flow_definitions")
      .update({ status: "archived", updated_at: now })
      .eq("key", flow.key)
      .eq("status", "published");
    const published = archived.error
      ? archived
      : await supabase.from("whatsapp_flow_definitions").update({ status: "published", updated_at: now }).eq("id", id);
    if (published.error) {
      return NextResponse.json({ error: "Saved as draft, could not publish", id, version }, { status: 500 });
    }
  }

  const { data: service } = await supabase
    .from("services")
    .select("slug, is_active")
    .eq("slug", flow.serviceSlug)
    .maybeSingle();
  const serviceActive = Boolean(service && service.is_active !== false);

  console.info("[whatsapp-flows] installed", { key: flow.key, version, publish, by: user.id });
  return NextResponse.json({
    ok: true,
    id,
    key: flow.key,
    version,
    status: publish ? "published" : "draft",
    serviceActive,
    warning: serviceActive ? null : `Service ${flow.serviceSlug} is not active in the services catalogue`,
  });
}
