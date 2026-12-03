import { NextResponse } from "next/server";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { createTemplate, deleteTemplate, listAllTemplates } from "@/lib/whatsapp/template-admin";
import { loadMetaConfig } from "@/lib/whatsapp/meta-cloud";
import { TEMPLATE_CATEGORIES, type TemplateCategory, type TemplateDraft } from "@/lib/whatsapp/template-draft";
import { loadTemplateStatusReport } from "@/lib/whatsapp/template-status";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * WhatsApp templates, from the panel rather than from WhatsApp Manager.
 *
 * GET  — the registry comparison (unchanged), or `?all=1` for every template
 *        on the account.
 * POST — submit a new template to Meta.
 * DELETE — remove one by name.
 *
 * Every method is admin-only. Creating and deleting change the Meta account,
 * not just this app, so they are also written to the server log with who did
 * it: a template deleted by mistake cannot be recreated under the same name
 * for thirty days.
 */

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user || !isAdminRole(await getCurrentUserRole(user))) return null;
  return user;
}

const forbidden = () => NextResponse.json({ ok: false, error: "Admin access required." }, { status: 403 });

export async function GET(request: Request) {
  const user = await requireAdmin();
  if (!user) return forbidden();

  const all = new URL(request.url).searchParams.get("all");
  if (all === "1" || all === "true") {
    const loaded = loadMetaConfig();
    if (!loaded.ok) return NextResponse.json({ ok: false, error: loaded.error }, { status: 503 });
    const result = await listAllTemplates(loaded.config);
    return NextResponse.json(result, { status: result.ok ? 200 : 503 });
  }

  const report = await loadTemplateStatusReport();
  return NextResponse.json(report, { status: report.ok ? 200 : 503 });
}

export async function POST(request: Request) {
  const user = await requireAdmin();
  if (!user) return forbidden();

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Expected a JSON body." }, { status: 400 });
  }

  const category = String(body.category ?? "").toUpperCase();
  if (!TEMPLATE_CATEGORIES.includes(category as TemplateCategory)) {
    return NextResponse.json(
      { ok: false, error: "Category must be AUTHENTICATION, UTILITY or MARKETING." },
      { status: 400 },
    );
  }

  const draft: TemplateDraft = {
    name: String(body.name ?? "").trim().toLowerCase(),
    language: String(body.language ?? "").trim(),
    category: category as TemplateCategory,
    body: body.body === undefined ? undefined : String(body.body ?? ""),
    footer: body.footer === undefined ? undefined : String(body.footer ?? ""),
    bodyExamples: Array.isArray(body.bodyExamples) ? body.bodyExamples.map((value) => String(value ?? "")) : undefined,
    codeExpirationMinutes:
      body.codeExpirationMinutes === undefined ? undefined : Number(body.codeExpirationMinutes),
  };

  const result = await createTemplate(draft);

  if (!result.ok) {
    console.warn("[whatsapp-templates] create_refused", {
      by: user.id,
      name: draft.name,
      reason: result.error,
    });
    return NextResponse.json(result, { status: result.problems?.length ? 422 : 502 });
  }

  console.info("[whatsapp-templates] created", {
    by: user.id,
    name: draft.name,
    language: draft.language,
    category: result.category,
    status: result.status,
  });

  return NextResponse.json({
    ok: true,
    id: result.id,
    status: result.status,
    category: result.category,
    message:
      result.status === "APPROVED"
        ? `"${draft.name}" is approved and can be sent now.`
        : `"${draft.name}" was submitted to Meta and is ${result.status.toLowerCase()}. Authentication templates are usually approved within minutes.`,
  });
}

export async function DELETE(request: Request) {
  const user = await requireAdmin();
  if (!user) return forbidden();

  const name = new URL(request.url).searchParams.get("name") ?? "";
  const result = await deleteTemplate(name);

  if (!result.ok) {
    return NextResponse.json(result, { status: 502 });
  }

  console.info("[whatsapp-templates] deleted", { by: user.id, name: name.trim() });

  return NextResponse.json({
    ok: true,
    message: `"${name.trim()}" was deleted. Meta blocks that name for 30 days, so it cannot be recreated today.`,
  });
}
