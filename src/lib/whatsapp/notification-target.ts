/**
 * Where a WhatsApp notification takes the operator.
 *
 * THE BUG THIS EXISTS TO END.
 *
 * A new customer message pushed a notification whose url was
 * "/admin/whatsapp-inbox". That route is now only a redirect to
 * "/admin/whatsapp", and even once it arrived it landed on the chat LIST —
 * never on the chat the notification was about. Production bore it out: over
 * six hours the panel sent a steady stream of WhatsApp notifications and the
 * server logged NOT ONE request for the inbox or its messages, while "/admin"
 * was opened again and again. The operator was being delivered to the
 * dashboard and reasonably reported that the messages were not there.
 *
 * So the address is built here, from the conversation, and read back here by
 * the page. One function for both ends, because the two drifting apart is the
 * whole defect: the sender spelt a path the reader no longer served.
 */

/** The workspace route and the section that holds the chats. */
export const WHATSAPP_WORKSPACE_PATH = "/admin/whatsapp";
export const WHATSAPP_CHATS_SECTION = "chats";

/** The query key naming the conversation to open. */
export const WHATSAPP_CHAT_PARAM = "chat";

/**
 * The url a notification about this conversation should open.
 *
 * Absolute path, no origin: the service worker resolves it against its own
 * origin, and a bare path cannot send anybody to another site.
 */
export function whatsappNotificationUrl(conversationId: string | null | undefined): string {
  const base = `${WHATSAPP_WORKSPACE_PATH}?section=${WHATSAPP_CHATS_SECTION}`;
  const id = String(conversationId ?? "").trim();
  if (!id) return base;
  return `${base}&${WHATSAPP_CHAT_PARAM}=${encodeURIComponent(id)}`;
}

/**
 * The conversation id in a url's query, or null.
 *
 * Takes the raw value Next hands a page, which is a string, a list of them
 * when the key repeats, or nothing at all.
 */
export function readChatParam(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const id = String(raw ?? "").trim();
  return id ? id : null;
}
