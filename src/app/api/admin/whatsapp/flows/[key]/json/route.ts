import { NextResponse } from "next/server";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { findCatalogFlow } from "@/lib/whatsapp/flows/catalog";
import { FlowConfigError } from "@/lib/whatsapp/flows/definition";
import { buildMetaFlowJson } from "@/lib/whatsapp/flows/flow-json";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Admin: the Meta Flow JSON for a built-in service Flow, to paste into the
 * WhatsApp Manager Flow editor (and validate there) before publishing.
 * `?download=1` sends it as a file.
 */
export async function GET(request: Request, context: { params: Promise<{ key: string }> }) {
  const rate = checkRateLimit(`admin-wa-flow-json:${getClientIp(request)}`, 60, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);
  if (!user || !isAdminRole(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { key } = await context.params;
  const flow = findCatalogFlow(key);
  if (!flow) return NextResponse.json({ error: "Unknown flow key" }, { status: 404 });

  try {
    const json = buildMetaFlowJson(flow.config);
    const download = new URL(request.url).searchParams.get("download") === "1";
    return new NextResponse(JSON.stringify(json, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        ...(download ? { "content-disposition": `attachment; filename="${flow.key}.flow.json"` } : {}),
      },
    });
  } catch (error) {
    const reason = error instanceof FlowConfigError ? error.message : "invalid";
    return NextResponse.json({ error: "Flow config invalid", reason }, { status: 500 });
  }
}
