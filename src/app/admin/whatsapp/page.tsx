import { redirect } from "next/navigation";

import { WhatsAppWorkspace } from "@/components/admin/whatsapp/workspace/whatsapp-workspace";
import { WhatsAppHealthReport } from "@/components/admin/whatsapp/whatsapp-health-report";
import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { sectionFromParam } from "@/lib/admin/whatsapp-workspace";
import { readChatParam } from "@/lib/whatsapp/notification-target";
import { loadMetaConfig } from "@/lib/whatsapp/meta-cloud";
import { listAllTemplates } from "@/lib/whatsapp/template-admin";
import { loadTemplateStatusReport } from "@/lib/whatsapp/template-status";

export const dynamic = "force-dynamic";

/**
 * WhatsApp, as one screen that owns the viewport.
 *
 * This route used to be the health report alone, with the inbox, the
 * broadcast composer, the template manager and the outbox each somewhere else
 * in the panel. They are all here now, behind a rail, the way the desktop app
 * keeps its own sections side by side.
 *
 * Templates are read once here and handed to both the broadcast panel and the
 * template manager, so the two cannot disagree about what Meta has approved.
 */
export default async function AdminWhatsAppPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string; chat?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);

  if (!user) redirect("/login");
  if (!isAdminRole(role)) redirect("/dashboard");

  const { section, chat } = await searchParams;

  const loaded = loadMetaConfig();
  const [listed, registry] = await Promise.all([
    loaded.ok ? listAllTemplates(loaded.config) : Promise.resolve({ ok: false as const, error: loaded.error }),
    loadTemplateStatusReport(),
  ]);

  const approved = listed.ok
    ? listed.templates
        .filter((row) => row.status === "APPROVED")
        .map((row) => ({ name: row.name, language: row.language, category: row.category, body: row.body }))
    : [];

  return (
    <WhatsAppWorkspace
      currentUserId={user.id}
      initialSection={sectionFromParam(section)}
      initialConversationId={readChatParam(chat)}
      approvedTemplates={approved}
      allTemplates={listed.ok ? listed.templates : []}
      templatesError={listed.ok ? null : listed.error}
      registry={
        registry.ok
          ? registry.templates.map((row) => ({ key: row.key, name: row.name, language: row.language }))
          : []
      }
      health={<WhatsAppHealthReport />}
    />
  );
}
