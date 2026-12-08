import { redirect } from "next/navigation";

/**
 * Templates moved into the WhatsApp workspace, beside the screen that sends
 * them. This redirect keeps saved links working.
 */
export default function AdminWhatsAppTemplatesPage() {
  redirect("/admin/whatsapp?section=templates");
}
