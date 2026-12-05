import { redirect } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/admin-shell";
import { PageContainer } from "@/components/admin/primitives/layout";
import { WhatsAppTemplateManager } from "@/components/admin/whatsapp/template-manager";
import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { loadMetaConfig } from "@/lib/whatsapp/meta-cloud";
import { listAllTemplates } from "@/lib/whatsapp/template-admin";
import { loadTemplateStatusReport } from "@/lib/whatsapp/template-status";

export const dynamic = "force-dynamic";

/**
 * WhatsApp templates, managed from here instead of from WhatsApp Manager.
 *
 * Every message this business sends to someone who has not written in first
 * has to be a template Meta approved in advance. Until this screen existed,
 * making one meant leaving the panel for Meta's own tool — and `login_otp`
 * went missing for two weeks because nobody here could see or fix it.
 */

export default async function AdminWhatsAppTemplatesPage() {
  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);

  if (!user) redirect("/login");
  if (!isAdminRole(role)) redirect("/dashboard");

  const loaded = loadMetaConfig();
  const [listed, registry] = await Promise.all([
    loaded.ok ? listAllTemplates(loaded.config) : Promise.resolve({ ok: false as const, error: loaded.error }),
    loadTemplateStatusReport(),
  ]);

  return (
    <PageContainer width="wide" className="space-y-6">
      <AdminPageHeader
        eyebrow="WhatsApp"
        title="Templates"
        description="The messages Meta has approved you to send. Anything sent to a customer who has not written in first has to be one of these."
      />

      <WhatsAppTemplateManager
        initialTemplates={listed.ok ? listed.templates : []}
        initialError={listed.ok ? null : listed.error}
        registry={
          registry.ok
            ? registry.templates.map((row) => ({ key: row.key, name: row.name, language: row.language }))
            : []
        }
      />
    </PageContainer>
  );
}
