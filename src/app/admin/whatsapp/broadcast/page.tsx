import { redirect } from "next/navigation";

/**
 * Broadcast moved into the WhatsApp workspace.
 *
 * There is one composer now, not two: the panel inside the workspace. Keeping
 * this page as a second one would have left two screens that send to the same
 * list and disagree about how.
 */
export default function AdminWhatsAppBroadcastPage() {
  redirect("/admin/whatsapp?section=broadcast");
}
