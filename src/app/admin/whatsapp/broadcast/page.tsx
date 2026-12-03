import { redirect } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/admin-shell";
import { PageContainer } from "@/components/admin/primitives/layout";
import { BroadcastComposer } from "@/components/admin/whatsapp/broadcast-composer";
import { Card } from "@/components/ui/card";
import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { BROADCAST_RECIPIENT_CAP } from "@/lib/whatsapp/broadcast-send";
import { loadMetaConfig } from "@/lib/whatsapp/meta-cloud";
import { listAllTemplates } from "@/lib/whatsapp/template-admin";

export const dynamic = "force-dynamic";

/**
 * Sending one approved template to many numbers.
 *
 * Only approved templates appear: WhatsApp does not allow free text to anybody
 * who has not written in first, so a broadcast is always a template. Each
 * recipient becomes a row in the communications outbox the rest of the system
 * already uses, which is what gives a broadcast retries, delivery status and
 * an audit trail rather than a fire-and-forget loop.
 */

export default async function AdminWhatsAppBroadcastPage() {
  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);

  if (!user) redirect("/login");
  if (!isAdminRole(role)) redirect("/dashboard");

  const loaded = loadMetaConfig();
  const listed = loaded.ok
    ? await listAllTemplates(loaded.config)
    : ({ ok: false, error: loaded.error } as const);

  const approved = listed.ok
    ? listed.templates
        .filter((row) => row.status === "APPROVED")
        .map((row) => ({ name: row.name, language: row.language, category: row.category, body: row.body }))
    : [];

  return (
    <PageContainer width="wide" className="space-y-6">
      <AdminPageHeader
        eyebrow="WhatsApp"
        title="Broadcast"
        description="Send one approved template to a list of numbers. Opt-outs are removed before anything is queued, and nothing is sent until you have seen who it reaches."
      />

      {!listed.ok && (
        <Card className="rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-sm leading-relaxed text-slate-700">
            Templates could not be read from Meta: {listed.error}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            WhatsApp → Health shows whether the account and token are in order.
          </p>
        </Card>
      )}

      <BroadcastComposer templates={approved} />

      <p className="text-xs leading-relaxed text-slate-500">
        Up to {BROADCAST_RECIPIENT_CAP} numbers in one broadcast. Each one is queued separately, so a failure to one
        person does not stop the rest, and pressing send twice does not send twice.
      </p>
    </PageContainer>
  );
}
