import { redirect } from "next/navigation";

/**
 * The inbox moved into the WhatsApp workspace.
 *
 * It is the workspace's first pane rather than a screen of its own, so that
 * replying to somebody and checking whether a broadcast reached them are not
 * two different places. This redirect keeps every saved link and bookmark
 * working.
 */
export default function AdminWhatsAppInboxPage() {
  redirect("/admin/whatsapp");
}
