"use client";

import {
  ArrowLeft,
  Activity,
  FileText,
  MessageCircle,
  Megaphone,
  Send,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { AdminWhatsAppInboxClient } from "@/components/admin/whatsapp-inbox/admin-whatsapp-inbox-client";
import { BroadcastPanel } from "@/components/admin/whatsapp/workspace/broadcast-panel";
import { OutboxPanel } from "@/components/admin/whatsapp/workspace/outbox-panel";
import { TemplatePresets } from "@/components/admin/whatsapp/workspace/template-presets";
import { WhatsAppTemplateManager } from "@/components/admin/whatsapp/template-manager";
import {
  DEFAULT_WHATSAPP_SECTION,
  WHATSAPP_SECTIONS,
  type WhatsAppSectionId,
} from "@/lib/admin/whatsapp-workspace";
import { cn } from "@/lib/utils";

/**
 * Everything WhatsApp, in one screen that owns the viewport.
 *
 * It was five screens in four corners of the panel: the inbox, the broadcast
 * composer, the template manager, the health check, and the outbox filed
 * under Communications. Each had the panel's sidebar, breadcrumbs and search
 * wrapped around it, and none of them could see the others — so "did that
 * message actually go" meant leaving the screen that sent it.
 *
 * The rail on the left is the desktop app's rail, for the same reason it has
 * one: the sections are places you move between constantly, not pages you
 * navigate to. Switching section keeps the chat list mounted, so the realtime
 * subscription and the unread counts survive the move.
 */

const ICONS: Record<WhatsAppSectionId, typeof MessageCircle> = {
  chats: MessageCircle,
  broadcast: Megaphone,
  outbox: Send,
  templates: FileText,
  health: Activity,
};

type ApprovedTemplate = { name: string; language: string; category: string; body: string | null };

export function WhatsAppWorkspace({
  currentUserId,
  approvedTemplates,
  allTemplates,
  templatesError,
  registry,
  health,
  initialSection = DEFAULT_WHATSAPP_SECTION,
  initialConversationId = null,
}: {
  currentUserId: string;
  approvedTemplates: ApprovedTemplate[];
  allTemplates: Parameters<typeof WhatsAppTemplateManager>[0]["initialTemplates"];
  templatesError: string | null;
  registry: Parameters<typeof WhatsAppTemplateManager>[0]["registry"];
  health: React.ReactNode;
  initialSection?: WhatsAppSectionId;
  /**
   * The chat a notification was about, opened on arrival.
   *
   * Without it a tapped notification landed on the list and the operator had
   * to find the customer again — which, with the old url, they often never
   * reached at all.
   */
  initialConversationId?: string | null;
}) {
  const [section, setSection] = useState<WhatsAppSectionId>(initialSection);
  const [chatOpen, setChatOpen] = useState(false);
  // Stable, or the inbox's effect would fire on every render of this screen.
  const handleChatOpenChange = useCallback((open: boolean) => setChatOpen(open), []);

  return (
    /*
      Column on a phone, row on a desktop.

      The sections sit at the bottom on a phone and down the left on a desktop,
      which is what WhatsApp itself does and, more to the point, where a thumb
      reaches. A 72px rail pinned to the left edge of a phone would spend a
      fifth of the width on navigation and put every target at the far side
      from the hand holding it.

      `h-dvh`, not `h-screen`: on a phone `vh` counts the area behind the
      browser's own toolbars, so the last row of the list and the message box
      sit underneath them until the page is scrolled.
    */
    <div className="ds-app-surface flex h-dvh w-full flex-col overflow-hidden bg-ds-surface-sunken lg:flex-row">
      <nav
        aria-label="WhatsApp sections"
        className={cn(
          // Glass, because this bar sits over a list that scrolls beneath it
          // — the same reason the app's own tab bar is translucent. On a
          // surface with nothing moving behind it this would be a grey band
          // and a wasted repaint, which is why it is not on the panels.
          "ds-glass-strong order-2 flex shrink-0 items-stretch border-ds-glass-hairline",
          // A conversation is the whole screen on a phone, as it is in the app.
          chatOpen && section === "chats" ? "hidden lg:flex" : "",
          // Phone: a bottom bar, with room below it for the home indicator.
          "border-t pb-[env(safe-area-inset-bottom)]",
          // Desktop: the rail, back where it was.
          "lg:order-1 lg:w-[72px] lg:flex-col lg:items-center lg:gap-1 lg:border-r lg:border-t-0 lg:py-3 lg:pb-3",
        )}
      >
        <Link
          href="/admin"
          title="Back to the admin panel"
          className="ds-pressable ds-focusable hidden h-10 w-10 items-center justify-center rounded-full text-ds-text-muted hover:bg-ds-surface-sunken hover:text-ds-text-primary lg:mb-2 lg:flex"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          <span className="sr-only">Back to the admin panel</span>
        </Link>

        {WHATSAPP_SECTIONS.map((item) => {
          const Icon = ICONS[item.id];
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              title={item.hint}
              aria-current={active ? "page" : undefined}
              className={cn(
                "ds-pressable ds-focusable group flex flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] font-bold lg:w-full lg:flex-none",
                active ? "text-ds-primary" : "text-ds-text-muted hover:text-ds-text-primary",
              )}
            >
              {/*
                The active pill is behind the icon, not around the whole
                button. A filled rectangle under icon AND label is a block of
                colour the size of a thumb; the app marks the glyph and lets
                the label simply turn on.
              */}
              <span
                className={cn(
                  "flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-ds-fast ease-ds",
                  active ? "bg-ds-primary-soft" : "group-hover:bg-ds-surface-sunken",
                )}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="order-1 flex min-h-0 min-w-0 flex-1 flex-col lg:order-2">
        {/*
          Chats stays mounted whatever section is showing. Unmounting it would
          drop the realtime channel and the unread counts, and an inbox that
          reloads every time you glance at the outbox is an inbox that misses
          a message while it is reloading.
        */}
        <div className={cn("min-h-0 flex-1", section === "chats" ? "flex flex-col" : "hidden")}>
          <AdminWhatsAppInboxClient
            currentUserId={currentUserId}
            variant="workspace"
            initialConversationId={initialConversationId}
            onConversationOpenChange={handleChatOpenChange}
          />
        </div>

        {section === "broadcast" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <BroadcastPanel templates={approvedTemplates} />
          </div>
        ) : null}

        {section === "outbox" ? <OutboxPanel /> : null}

        {section === "templates" ? (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            <TemplatePresets existingNames={allTemplates.map((row) => row.name)} registry={registry} />
            <WhatsAppTemplateManager
              initialTemplates={allTemplates}
              initialError={templatesError}
              registry={registry}
            />
          </div>
        ) : null}

        {section === "health" ? <div className="min-h-0 flex-1 overflow-y-auto p-4">{health}</div> : null}
      </div>
    </div>
  );
}
