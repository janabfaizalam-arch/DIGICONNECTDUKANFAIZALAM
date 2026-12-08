/**
 * WhatsApp as one screen, the way WhatsApp itself is one screen.
 *
 * Everything to do with WhatsApp was spread over five places in the panel —
 * the inbox at /admin/whatsapp-inbox, the broadcast composer, the template
 * manager, the health check, and the outbox under Communications — each with
 * the panel's sidebar and breadcrumbs around it. Answering "did that message
 * go out" meant moving between three of them and holding the thread in your
 * head.
 *
 * So the workspace takes the whole viewport and keeps them side by side, with
 * a rail on the left the way the desktop app has one. Pure here so the shell
 * can ask whether to stand aside without importing the screen itself.
 */

export const WHATSAPP_WORKSPACE_PATH = "/admin/whatsapp";

/**
 * Does this path own the whole viewport?
 *
 * The workspace does; its children do not. `/admin/whatsapp/templates` is
 * still an ordinary panel screen reachable from the sidebar, so a deep link
 * somebody saved keeps working and keeps its breadcrumbs.
 */
export function isWhatsAppWorkspacePath(pathname: string): boolean {
  const path = String(pathname ?? "").split("?")[0].replace(/\/+$/, "");
  return path === WHATSAPP_WORKSPACE_PATH;
}

export const WHATSAPP_SECTIONS = [
  {
    id: "chats",
    label: "Chats",
    hint: "Live conversations with customers and partners",
  },
  {
    id: "broadcast",
    label: "Broadcast",
    hint: "Send one approved template to a list",
  },
  {
    id: "outbox",
    label: "Outbox",
    hint: "What is queued, what was sent, what failed",
  },
  {
    id: "templates",
    label: "Templates",
    hint: "The templates Meta has approved",
  },
  {
    id: "health",
    label: "Health",
    hint: "The number, the webhook, and whether sending works",
  },
] as const;

export type WhatsAppSectionId = (typeof WHATSAPP_SECTIONS)[number]["id"];

export const DEFAULT_WHATSAPP_SECTION: WhatsAppSectionId = "chats";

export function isWhatsAppSection(value: unknown): value is WhatsAppSectionId {
  return WHATSAPP_SECTIONS.some((section) => section.id === value);
}

/**
 * The section a URL asks for.
 *
 * Carried in the query string rather than the path so that switching section
 * is a shallow navigation inside one screen — the chat list does not unmount
 * and reload, and the realtime subscription survives.
 */
export function sectionFromParam(value: unknown): WhatsAppSectionId {
  return isWhatsAppSection(value) ? value : DEFAULT_WHATSAPP_SECTION;
}
