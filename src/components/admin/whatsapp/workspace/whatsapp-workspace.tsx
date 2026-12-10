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
import { useState } from "react";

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
}: {
  currentUserId: string;
  approvedTemplates: ApprovedTemplate[];
  allTemplates: Parameters<typeof WhatsAppTemplateManager>[0]["initialTemplates"];
  templatesError: string | null;
  registry: Parameters<typeof WhatsAppTemplateManager>[0]["registry"];
  health: React.ReactNode;
  initialSection?: WhatsAppSectionId;
}) {
  const [section, setSection] = useState<WhatsAppSectionId>(initialSection);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-ds-surface-sunken">
      {/* The rail. Icons with labels under them: the desktop app's shape, and
          wide enough that nobody has to learn what a glyph means. */}
      <nav
        aria-label="WhatsApp sections"
        className="flex w-[72px] shrink-0 flex-col items-center gap-1 border-r border-ds-border bg-ds-surface py-3"
      >
        <Link
          href="/admin"
          title="Back to the admin panel"
          className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl text-ds-text-muted transition hover:bg-ds-surface-sunken hover:text-ds-text-primary"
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
                "flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-[10px] font-bold transition",
                active
                  ? "bg-ds-primary-soft text-ds-primary"
                  : "text-ds-text-muted hover:bg-ds-surface-sunken hover:text-ds-text-primary",
              )}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        {/*
          Chats stays mounted whatever section is showing. Unmounting it would
          drop the realtime channel and the unread counts, and an inbox that
          reloads every time you glance at the outbox is an inbox that misses
          a message while it is reloading.
        */}
        <div className={cn("min-h-0 flex-1", section === "chats" ? "flex flex-col" : "hidden")}>
          <AdminWhatsAppInboxClient currentUserId={currentUserId} variant="workspace" />
        </div>

        {section === "broadcast" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <BroadcastPanel templates={approvedTemplates} />
          </div>
        ) : null}

        {section === "outbox" ? <OutboxPanel /> : null}

        {section === "templates" ? (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            <TemplatePresets existingNames={allTemplates.map((row) => row.name)} />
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
