"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  Inbox,
  Volume2,
  VolumeX,
} from "lucide-react";

import { createClient } from "@/lib/supabase/browser";
import { useToast } from "@/components/providers/toast-provider";
import { plainWhatsAppText } from "@/lib/whatsapp/rich-text";
import { foldReactions } from "@/lib/whatsapp/reactions";
import type {
  InboxConversationDetail,
  InboxConversationSummary,
  InboxFilter,
  InboxMessageItem,
} from "@/lib/whatsapp/inbox-ops";
import { cn } from "@/lib/utils";
import { InboxConversationList } from "./inbox-conversation-list";
import { InboxChatThread } from "./inbox-chat-thread";
import { InboxCustomerDrawer } from "./inbox-customer-drawer";

import {
  globalInboxDeduplicator,
  isBrowserNotificationSupported,
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
  playNotificationChime,
  isNotificationSoundMuted,
  setNotificationSoundMuted,
  dispatchBrowserNotification,
} from "@/lib/whatsapp/inbox-notifications";

/**
 * Where this inbox is mounted.
 *
 * "page" is the standalone screen, inside the panel's chrome, which sizes
 * itself against the viewport minus that chrome. "workspace" is the full-screen
 * WhatsApp screen, where the pane is already the right size and the live-feed
 * strip would be a second toolbar under the one the workspace draws.
 */
export type InboxVariant = "page" | "workspace";

const PAGE_SIZE = 50;

/**
 * Newest first, and one row per conversation.
 *
 * A refresh re-fetches page 1 only, so a conversation that has just received a
 * message arrives there while a stale copy of it may still be sitting in a
 * page the operator scrolled to earlier. Keyed by id, newest wins, and the
 * result is re-sorted — otherwise the bumped chat would show up twice, once at
 * the top and once where it used to be.
 */
function mergeConversations(
  existing: InboxConversationSummary[],
  incoming: InboxConversationSummary[],
): InboxConversationSummary[] {
  const byId = new Map(existing.map((c) => [c.id, c]));
  for (const conv of incoming) byId.set(conv.id, conv);
  return [...byId.values()].sort((a, b) =>
    String(b.lastMessageAt ?? "").localeCompare(String(a.lastMessageAt ?? "")),
  );
}

export function AdminWhatsAppInboxClient({
  currentUserId,
  variant = "page",
  initialConversationId = null,
  onConversationOpenChange,
}: {
  currentUserId: string;
  variant?: InboxVariant;
  /**
   * A chat to open straight away, named in the url by the notification that
   * brought the operator here. Opened once, on arrival — reopening it on every
   * render would fight anybody who then tapped a different chat.
   */
  initialConversationId?: string | null;
  /**
   * Told when a conversation is open, so the workspace can take its bottom
   * bar away on a phone — a conversation is the whole screen in the real app,
   * and a tab bar under the message box is a row of targets beside the one
   * the thumb is aiming for.
   */
  onConversationOpenChange?: (open: boolean) => void;
}) {
  const embedded = variant === "workspace";
  const [conversations, setConversations] = useState<InboxConversationSummary[]>([]);
  const [activeConversation, setActiveConversation] = useState<InboxConversationDetail | null>(null);
  const [messages, setMessages] = useState<InboxMessageItem[]>([]);
  const [activeCustomer, setActiveCustomer] = useState<{
    id: string;
    fullName: string;
    mobile: string;
    email?: string | null;
    city?: string | null;
    address?: string | null;
    notes?: string;
  } | null>(null);

  const [filter, setFilter] = useState<InboxFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [totalUnread, setTotalUnread] = useState(0);
  const [totalConversations, setTotalConversations] = useState(0);
  const [loadedPages, setLoadedPages] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  // Words waiting to be forwarded into whichever chat is opened next.
  const [forwardDraft, setForwardDraft] = useState<string | null>(null);
  const { success: toastSuccess, error: toastError } = useToast();
  const [online, setOnline] = useState(true);

  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);

  const [isMuted, setIsMuted] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>("default");

  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeConversation?.id ?? null;

  // How many pages are on screen, for the refresh that must not shrink them.
  const loadedPagesRef = useRef(1);
  loadedPagesRef.current = loadedPages;
  const conversationCountRef = useRef(0);
  conversationCountRef.current = conversations.length;

  /*
    Offline is worth saying out loud.

    A reply typed with no connection fails with a network error that reads
    like a server fault. The dot in the toolbar turns amber instead, so the
    cause is on screen before the send is attempted.
  */
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // Sound & notification preferences
  useEffect(() => {
    setIsMuted(isNotificationSoundMuted());
    setNotificationPermission(getBrowserNotificationPermission());
  }, []);

  const toggleSound = () => {
    const next = !isMuted;
    setIsMuted(next);
    setNotificationSoundMuted(next);
  };

  const requestNotificationAccess = async () => {
    const perm = await requestBrowserNotificationPermission();
    setNotificationPermission(perm);
  };

  // Fetch Conversations list
  const fetchConversationPage = useCallback(
    async (page: number) => {
      const params = new URLSearchParams({
        filter,
        q: searchQuery,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      const res = await fetch(`/api/admin/whatsapp-inbox/conversations?${params}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        conversations?: InboxConversationSummary[];
        totalUnread?: number;
        total?: number;
      };
      if (!res.ok || !data.conversations) return null;
      return data;
    },
    [filter, searchQuery],
  );

  const loadConversations = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingConversations(true);
      try {
        const data = await fetchConversationPage(1);
        if (!data?.conversations) return;

        /*
          A silent refresh keeps whatever the operator has already scrolled
          to. Replacing the list with page 1 would snap a 150-row list back
          to 50 every time a message arrived — the same disappearing act
          this change is fixing, just faster.
        */
        setConversations((prev) =>
          silent && prev.length > PAGE_SIZE
            ? mergeConversations(prev, data.conversations ?? [])
            : (data.conversations ?? []),
        );
        if (!silent) setLoadedPages(1);
        setTotalUnread(data.totalUnread ?? 0);
        setTotalConversations(data.total ?? data.conversations.length);

        // Update active conversation in state if present
        if (activeIdRef.current) {
          const updatedActive = data.conversations.find((c) => c.id === activeIdRef.current);
          if (updatedActive) {
            setActiveConversation((prev) => (prev ? { ...prev, ...updatedActive } : null));
          }
        }
      } catch (err) {
        console.error("[inbox-client] loadConversations error", err);
      } finally {
        if (!silent) setLoadingConversations(false);
      }
    },
    [fetchConversationPage],
  );

  const loadMoreConversations = useCallback(async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const next = loadedPagesRef.current + 1;
      const data = await fetchConversationPage(next);
      if (!data?.conversations?.length) {
        // Nothing came back: stop asking, and let the footer say so.
        setTotalConversations((t) => Math.min(t, conversationCountRef.current));
        return;
      }
      setConversations((prev) => mergeConversations(prev, data.conversations ?? []));
      setLoadedPages(next);
      setTotalConversations(data.total ?? 0);
    } catch (err) {
      console.error("[inbox-client] loadMoreConversations error", err);
    } finally {
      setLoadingMore(false);
    }
  }, [fetchConversationPage, loadingMore]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  // Fetch Chat Messages when activeConversation changes
  const loadMessages = useCallback(async (conversationId: string, markRead = true) => {
    setLoadingMessages(true);
    try {
      const res = await fetch(
        `/api/admin/whatsapp-inbox/conversations/${conversationId}/messages?limit=60&markRead=${markRead}`,
        { cache: "no-store" },
      );
      const data = (await res.json()) as {
        ok?: boolean;
        messages?: InboxMessageItem[];
      };
      if (res.ok && data.messages) {
        setMessages(data.messages);
      }

      // Fetch full details and customer linkage
      const detailRes = await fetch(`/api/admin/whatsapp-inbox/conversations/${conversationId}`, {
        cache: "no-store",
      });
      const detailData = (await detailRes.json()) as {
        ok?: boolean;
        conversation?: InboxConversationDetail;
      };
      if (detailRes.ok && detailData.conversation) {
        setActiveConversation(detailData.conversation);
        setActiveCustomer(detailData.conversation.customer ?? null);
      }
    } catch (err) {
      console.error("[inbox-client] loadMessages error", err);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const handleCustomerLinked = (customer: {
    id: string;
    fullName: string;
    mobile: string;
    email?: string | null;
    city?: string | null;
    address?: string | null;
  }) => {
    setActiveCustomer(customer);
    setActiveConversation((prev) =>
      prev ? { ...prev, customerId: customer.id, customerName: customer.fullName } : null,
    );
    void loadConversations(true);
  };

  const handleSelectConversation = (conv: InboxConversationSummary) => {
    setActiveConversation({
      ...conv,
      metadata: {},
    });
    void loadMessages(conv.id, true);
  };

  const handleBackToList = () => {
    setActiveConversation(null);
    setDrawerOpen(false);
  };

  // Status and assignment mutations
  const handleUpdateStatus = async (status: "open" | "pending" | "resolved" | "archived") => {
    if (!activeConversation) return;
    setBusyAction(true);
    try {
      const res = await fetch(`/api/admin/whatsapp-inbox/conversations/${activeConversation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        setActiveConversation((prev) => (prev ? { ...prev, status } : null));
        void loadConversations(true);
      }
    } finally {
      setBusyAction(false);
    }
  };


  const handleAddNote = async (internalNote: string) => {
    if (!activeConversation) return;
    setBusyAction(true);
    try {
      const res = await fetch(`/api/admin/whatsapp-inbox/conversations/${activeConversation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ internalNote }),
      });
      if (res.ok) {
        void loadMessages(activeConversation.id, false);
      }
    } finally {
      setBusyAction(false);
    }
  };

  /**
   * A photo, a PDF or a voice note on its way to the customer.
   *
   * Multipart, not JSON: a 10MB file is 13MB once base64'd, and it would be
   * held in memory as a string the whole way. The route uploads to Meta and
   * sends in one request, so there is no half-state to clean up here.
   */
  const handleSendFile = useCallback(async (file: File) => {
    const conversationId = activeIdRef.current;
    if (!conversationId) return;

    const form = new FormData();
    form.append("file", file);
    form.append("requestId", crypto.randomUUID());

    const res = await fetch(`/api/admin/whatsapp-inbox/conversations/${conversationId}/media`, {
      method: "POST",
      body: form,
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };

    if (!res.ok || !data.ok) {
      throw new Error(data.error || "WhatsApp refused the file.");
    }

    void loadMessages(conversationId, false);
    void loadConversations(true);
  }, [loadConversations, loadMessages]);

  const handleSendText = async (body: string, replyToMetaId?: string | null) => {
    if (!activeConversation) return;
    const requestId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `req_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    setSendingMessage(true);
    try {
      const res = await fetch(`/api/admin/whatsapp-inbox/conversations/${activeConversation.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "text", textBody: body, requestId, replyToMetaId: replyToMetaId || undefined }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to send message.");
      }
      void loadMessages(activeConversation.id, false);
      void loadConversations(true);
    } finally {
      setSendingMessage(false);
    }
  };

  /**
   * React to a message, or forward its words to another chat.
   *
   * Reply is not here: it only sets what the next send quotes, which the
   * thread holds on its own until the operator actually sends something.
   */
  const handleMessageAction = useCallback(
    async (action: { kind: string; message: InboxMessageItem; emoji?: string }) => {
      const conversationId = activeIdRef.current;
      if (!conversationId) return;

      if (action.kind === "react") {
        const res = await fetch(`/api/admin/whatsapp-inbox/conversations/${conversationId}/reactions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ metaMessageId: action.message.metaMessageId, emoji: action.emoji ?? "" }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          toastError(data.error || "WhatsApp refused the reaction.");
          return;
        }
        void loadMessages(conversationId, false);
        return;
      }

      if (action.kind === "forward") {
        /*
          The Cloud API has no forward, so this is a new message carrying the
          same words. `forwardDraft` puts them in the composer of whichever
          chat is opened next rather than sending anything by itself — an
          operator picking the wrong chat should be able to see that before
          the customer does.
        */
        setForwardDraft(plainWhatsAppText(action.message.messageBody ?? ""));
        setActiveConversation(null);
        toastSuccess("Pick a chat, then press send — the text is ready in the box.");
      }
    },
    [loadMessages, toastError, toastSuccess],
  );

  const handleSendTemplate = async (templateName: string, templateKey: string, params: string[]) => {
    if (!activeConversation) return;
    const requestId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `req_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    setSendingMessage(true);
    try {
      const res = await fetch(`/api/admin/whatsapp-inbox/conversations/${activeConversation.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "template",
          templateName,
          templateKey,
          templateParams: params,
          requestId,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to send template.");
      }
      void loadMessages(activeConversation.id, false);
      void loadConversations(true);
    } finally {
      setSendingMessage(false);
    }
  };

  // Real-time Subscriptions & Polling Fallback
  useEffect(() => {
    const supabase = createClient();

    let channel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
    if (supabase) {
      channel = supabase
        .channel("admin-whatsapp-inbox-live")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "whatsapp_conversations" },
          (payload) => {
            void loadConversations(true);
            if (payload.eventType === "UPDATE" && activeIdRef.current === payload.new?.id) {
              setActiveConversation((prev) => (prev ? { ...prev, ...(payload.new as object) } : null));
            }
          },
        )
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "whatsapp_messages" },
          (payload) => {
            const newMsg = payload.new as Record<string, unknown>;
            if (newMsg && String(newMsg.conversation_id) === activeIdRef.current) {
              // Append to active message thread
              setMessages((prev) => {
                const exists = prev.some((m) => m.id === newMsg.id || (m.metaMessageId && m.metaMessageId === newMsg.meta_message_id));
                if (exists) return prev;
                const formatted: InboxMessageItem = {
                  id: String(newMsg.id),
                  conversationId: String(newMsg.conversation_id),
                  metaMessageId: newMsg.meta_message_id ? String(newMsg.meta_message_id) : null,
                  direction: (newMsg.direction as InboxMessageItem["direction"]) || "inbound",
                  messageType: (newMsg.message_type as InboxMessageItem["messageType"]) || "text",
                  messageBody: String(newMsg.message_body ?? ""),
                  mediaId: newMsg.media_id ? String(newMsg.media_id) : null,
                  mediaMimeType: newMsg.media_mime_type ? String(newMsg.media_mime_type) : null,
                  mediaStoragePath: newMsg.media_storage_path ? String(newMsg.media_storage_path) : null,
                  messageStatus: (newMsg.message_status as InboxMessageItem["messageStatus"]) || "received",
                  errorDetails: newMsg.error_details ? String(newMsg.error_details) : null,
                  senderType: (newMsg.sender_type as InboxMessageItem["senderType"]) || "customer",
                  senderId: newMsg.sender_id ? String(newMsg.sender_id) : null,
                  timestamp: String(newMsg.timestamp ?? newMsg.created_at),
                  rawMetadata: (newMsg.raw_metadata || null) as Record<string, unknown> | null,
                  reactions: [],
                };
                /*
                  Fold the whole list again rather than just appending. A
                  reaction arrives as its own insert, and appending it would put
                  a loose emoji at the bottom of the thread instead of a mark on
                  the message it belongs to.
                */
                return foldReactions([...prev, formatted]);
              });
            }

            // Audio & Browser notification for inbound message (deduplicated)
            if (newMsg?.direction === "inbound") {
              const msgId = String(newMsg.meta_message_id || newMsg.id || "");
              if (globalInboxDeduplicator.shouldNotify(msgId)) {
                if (!isMuted) {
                  playNotificationChime();
                }
                if (
                  isBrowserNotificationSupported() &&
                  getBrowserNotificationPermission() === "granted" &&
                  document.hidden
                ) {
                  dispatchBrowserNotification({
                    title: "New WhatsApp message",
                    body: String(newMsg.message_body || "New customer message received"),
                    tag: `wa-conv-${newMsg.conversation_id}`,
                    onClick: () => {
                      if (typeof window !== "undefined") {
                        window.focus();
                      }
                    },
                  });
                }
              }
            }

            void loadConversations(true);
          },
        )
        .subscribe();
    }

    // Polling interval fallback every 10 seconds
    const interval = setInterval(() => {
      void loadConversations(true);
      if (activeIdRef.current) {
        void loadMessages(activeIdRef.current, false);
      }
    }, 10_000);

    /*
      Coming back to the screen.

      "Ek time ke baad na mera message ja raha, na uska aa raha." A phone
      that locks, or an operator who switches to WhatsApp itself to check
      something, suspends this tab: the realtime socket is dropped and the
      ten-second timer is frozen. Nothing here noticed, because the effect's
      dependencies had not changed — so the screen came back looking live
      and was not, until somebody reloaded it.

      So: on waking, pull the thread and the list straight away, and ask the
      channel to reconnect. `subscribe()` on a socket that is already fine is
      a no-op, which is why this can be unconditional rather than guessing at
      the socket's state.
    */
    const resync = () => {
      if (document.hidden) return;
      void loadConversations(true);
      if (activeIdRef.current) void loadMessages(activeIdRef.current, false);
    };

    const onVisibility = () => {
      if (!document.hidden) {
        try {
          channel?.subscribe();
        } catch {
          /* already joined */
        }
        resync();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", resync);
    window.addEventListener("focus", resync);

    return () => {
      if (supabase && channel) {
        void supabase.removeChannel(channel);
      }
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", resync);
      window.removeEventListener("focus", resync);
    };
  }, [loadConversations, loadMessages, isMuted]);

  useEffect(() => {
    onConversationOpenChange?.(Boolean(activeConversation));
  }, [activeConversation, onConversationOpenChange]);

  /*
    The chat the notification was about.

    Opened from the id alone rather than by waiting for it to turn up in the
    list: the list is one page deep, and the whole point of arriving here is a
    message from somebody who may be further down it. `loadMessages` fetches
    the conversation's own details, so the header fills in by itself.

    The ref makes this once-only. A second run would drag the operator back to
    this chat after they had moved to another one.
  */
  const openedFromUrlRef = useRef(false);
  useEffect(() => {
    if (openedFromUrlRef.current) return;
    const id = String(initialConversationId ?? "").trim();
    if (!id) return;
    openedFromUrlRef.current = true;
    void loadMessages(id, true);
  }, [initialConversationId, loadMessages]);

  return (
    <div className={cn(embedded ? "flex h-full min-h-0 flex-col" : "space-y-2.5")}>
      {/* Top Toolbar: Audio Mute & Notification controls */}
      <div
        className={cn(
          "flex items-center justify-between gap-2 text-xs text-ds-text-muted",
          embedded
            ? "ds-glass-strong z-10 shrink-0 border-b border-ds-glass-hairline px-3.5 py-2"
            : "rounded-xl border border-ds-border bg-ds-surface px-3.5 py-2 shadow-ds-sm",
        )}
      >
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "flex h-2 w-2 rounded-full",
              online ? "animate-pulse bg-ds-success" : "bg-ds-warning",
            )}
          />
          <span className="font-semibold text-ds-text-secondary">
            {online ? "Live Inbox Feed" : "Offline — reconnecting"}
          </span>
          <span aria-hidden="true" className="text-ds-border-strong">|</span>
          <span className="text-ds-text-muted">
            {conversations.length} conversation{conversations.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isBrowserNotificationSupported() && notificationPermission === "default" && (
            <button
              type="button"
              onClick={requestNotificationAccess}
              className="ds-pressable ds-focusable inline-flex items-center gap-1 rounded-full px-2 py-1 text-ds-text-secondary hover:bg-ds-surface-sunken hover:text-ds-text-primary"
              title="Enable desktop/browser notifications"
            >
              <Bell className="h-3.5 w-3.5 text-ds-primary" />
              <span className="hidden sm:inline">Enable Alerts</span>
            </button>
          )}

          {isBrowserNotificationSupported() && notificationPermission === "granted" && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-ds-success-soft px-2 py-1 text-[11px] font-semibold text-ds-success"
              title="Browser notifications active"
            >
              <Bell className="h-3 w-3" />
              <span className="hidden sm:inline">Alerts Active</span>
            </span>
          )}

          {isBrowserNotificationSupported() && notificationPermission === "denied" && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-ds-text-muted"
              title="Notifications are blocked in browser site permissions"
            >
              <BellOff className="h-3 w-3" />
              <span className="hidden sm:inline">Alerts Blocked</span>
            </span>
          )}

          <button
            type="button"
            onClick={toggleSound}
            className={cn(
              "ds-pressable ds-focusable inline-flex items-center gap-1 rounded-full px-2 py-1",
              isMuted
                ? "text-ds-text-muted hover:bg-ds-surface-sunken hover:text-ds-text-secondary"
                : "bg-ds-success-soft text-ds-success hover:ring-1 hover:ring-ds-success-border",
            )}
            title={isMuted ? "Unmute sound chime" : "Mute sound chime"}
          >
            {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{isMuted ? "Muted" : "Chime On"}</span>
          </button>
        </div>
      </div>

      {/* Main Inbox Responsive Shell */}
      <div
        className={cn(
          "relative flex w-full overflow-hidden bg-ds-surface",
          embedded
            ? // The workspace pane is already the right size; measuring against
              // the viewport here would subtract chrome that is not there.
              "min-h-0 flex-1"
            : "h-[calc(100vh-210px)] min-h-[580px] rounded-2xl border border-ds-border shadow-ds-md",
        )}
      >
        {/* Left Column: Conversation List */}
        <div
          className={cn(
            "h-full w-full lg:w-[380px] flex-shrink-0 transition-all duration-200",
            activeConversation ? "hidden lg:block" : "block",
          )}
        >
          <InboxConversationList
            conversations={conversations}
            activeId={activeConversation?.id ?? null}
            onSelect={handleSelectConversation}
            filter={filter}
            onFilterChange={setFilter}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            totalUnread={totalUnread}
            loading={loadingConversations}
            onRefresh={() => loadConversations(false)}
            total={totalConversations}
            hasMore={conversations.length < totalConversations}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMoreConversations()}
          />
        </div>

        {/* Center Column: Active Chat Stream */}
        <div
          className={cn(
            "h-full flex-1 flex-col transition-all duration-200",
            activeConversation ? "flex" : "hidden lg:flex",
          )}
        >
          {activeConversation ? (
            <InboxChatThread
              conversation={activeConversation}
              messages={messages}
              loading={loadingMessages}
              onBackToList={handleBackToList}
              onToggleDrawer={() => setDrawerOpen((prev) => !prev)}
              drawerOpen={drawerOpen}
              onSendText={handleSendText}
              onSendTemplate={handleSendTemplate}
              onSendFile={handleSendFile}
              onMessageAction={handleMessageAction}
              initialText={forwardDraft}
              onInitialTextUsed={() => setForwardDraft(null)}
              sending={sendingMessage}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center bg-ds-chat-canvas p-8 text-center">
              <div className="rounded-2xl bg-ds-surface p-4 text-ds-primary shadow-ds-md ring-1 ring-ds-border">
                <Inbox className="h-8 w-8" />
              </div>
              <h3 className="mt-3 text-sm font-bold text-ds-text-primary">Select a conversation</h3>
              <p className="mt-1 max-w-sm text-xs text-ds-text-muted">
                Choose a customer from the left list to review chat history, view customer documents, and reply.
              </p>
            </div>
          )}
        </div>

        {/* Right Column: Customer Details Drawer */}
        {activeConversation && drawerOpen && (
          <>
            {/* Mobile backdrop */}
            <div
              className="fixed inset-0 z-40 bg-black/30 lg:hidden"
              onClick={() => setDrawerOpen(false)}
            />

            {/* Slide-over panel */}
            <div
              className={cn(
                "fixed inset-y-0 right-0 z-50 w-full sm:w-[360px] lg:static lg:w-[320px] lg:z-auto h-full flex-shrink-0 shadow-lg lg:shadow-none animate-in slide-in-from-right duration-200",
              )}
            >
              <InboxCustomerDrawer
                conversation={activeConversation}
                customerData={activeCustomer}
                onClose={() => setDrawerOpen(false)}
                onUpdateStatus={handleUpdateStatus}
                onAddNote={handleAddNote}
                onCustomerLinked={handleCustomerLinked}
                busy={busyAction}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
