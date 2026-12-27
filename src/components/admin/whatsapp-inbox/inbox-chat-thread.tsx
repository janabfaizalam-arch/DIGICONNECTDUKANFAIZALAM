"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  Info,
  Megaphone,
  Phone,
  Send,
  Sparkles,
  X as XIcon,
} from "lucide-react";

import type { InboxConversationDetail, InboxMessageItem } from "@/lib/whatsapp/inbox-ops";
import { readAdSource } from "@/lib/whatsapp/ad-source";
import { parseWhatsAppText, plainWhatsAppText, type RichToken } from "@/lib/whatsapp/rich-text";
import { formatDialable, toDialable } from "@/lib/whatsapp/dialable";
import { CONVERSATION_STATUS_TONE } from "@/lib/admin/whatsapp-workspace";
import { STATUS_TONE_CLASS, toneFrom } from "@/lib/admin/status-tone";
import { cn } from "@/lib/utils";
import { InboxComposerAttach } from "./inbox-composer-attach";
import { InboxDocumentBubble, InboxImageBubble } from "./inbox-media-bubble";
import { InboxAvatar } from "./inbox-avatar";
import { InboxMessageActions, type MessageAction } from "./inbox-message-actions";
import { InboxTemplatePicker } from "./inbox-template-picker";

/**
 * How many of the newest bubbles rise in.
 *
 * Only the tail, because a thread of two hundred animating on mount is two
 * hundred composited layers for a quarter of a second, and the frame drop is
 * visible on the phones this panel actually runs on. Six covers "a message
 * just arrived" and the bottom of the screen on open, which is all the
 * motion is for.
 */
const ANIMATED_TAIL = 6;

/**
 * How close to the bottom still counts as "at the bottom", in pixels.
 *
 * Not zero: a thread is never scrolled to the exact pixel, and a reply box
 * growing by a line would otherwise count as the operator having scrolled
 * away.
 */
const AT_BOTTOM_SLACK = 120;

/**
 * WhatsApp's own formatting, drawn.
 *
 * The bot writes `*CM KAMAL योजना*` because that is bold to the customer.
 * This panel was printing the asterisks, so the operator read a different
 * message from the one that was sent.
 */
function RichText({ tokens }: { tokens: RichToken[] }) {
  return (
    <>
      {tokens.map((token, index) => {
        switch (token.type) {
          case "text":
            return <span key={index}>{token.value}</span>;
          case "bold":
            return (
              <strong key={index} className="font-bold">
                <RichText tokens={token.children} />
              </strong>
            );
          case "italic":
            return (
              <em key={index} className="italic">
                <RichText tokens={token.children} />
              </em>
            );
          case "strike":
            return (
              <s key={index} className="line-through opacity-80">
                <RichText tokens={token.children} />
              </s>
            );
          case "mono":
            return (
              <code key={index} className="rounded bg-black/5 px-1 font-mono text-[0.95em]">
                {token.value}
              </code>
            );
          case "link":
            return (
              <a
                key={index}
                href={token.href}
                target="_blank"
                rel="noreferrer noopener"
                // `break-all` so a long tracking URL cannot widen the bubble.
                className="break-all font-medium underline underline-offset-2 hover:opacity-80"
                onClick={(event) => event.stopPropagation()}
              >
                {token.value}
              </a>
            );
        }
      })}
    </>
  );
}

function formatMessageTime(isoString: string): string {
  if (!isoString) return "";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateSeparator(isoString: string): string {
  if (!isoString) return "";
  const d = new Date(isoString);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

/**
 * The delivery ticks.
 *
 * Read is the only one that gets colour, which is the rule the phone app
 * follows and the reason it works: when every state is tinted, none of them
 * is a signal. Sent, delivered and pending differ by SHAPE — one tick, two
 * ticks, a clock — and a failure is the one thing worth interrupting for, so
 * it is the one thing in danger red.
 */
function StatusIndicator({ status }: { status: InboxMessageItem["messageStatus"] }) {
  switch (status) {
    case "read":
      return <span title="Read"><CheckCheck className="inline-block h-3.5 w-3.5 text-ds-info" /></span>;
    case "delivered":
      return <span title="Delivered"><CheckCheck className="inline-block h-3.5 w-3.5 text-ds-text-muted" /></span>;
    case "sent":
      return <span title="Sent"><Check className="inline-block h-3.5 w-3.5 text-ds-text-muted" /></span>;
    case "failed":
      return <span title="Failed"><AlertCircle className="inline-block h-3.5 w-3.5 text-ds-danger" /></span>;
    default:
      return <span title="Pending"><Clock className="inline-block h-3 w-3 text-ds-text-muted" /></span>;
  }
}

export function InboxChatThread({
  conversation,
  messages,
  loading,
  onBackToList,
  onToggleDrawer,
  drawerOpen,
  onSendText,
  onSendTemplate,
  onSendFile,
  onMessageAction,
  initialText,
  onInitialTextUsed,
  sending,
}: {
  conversation: InboxConversationDetail;
  messages: InboxMessageItem[];
  loading: boolean;
  onBackToList: () => void;
  onToggleDrawer: () => void;
  drawerOpen: boolean;
  onSendText: (body: string, replyToMetaId?: string | null) => Promise<void>;
  onSendTemplate: (templateName: string, templateKey: string, params: string[]) => Promise<void>;
  onSendFile?: (file: File) => Promise<void>;
  onMessageAction?: (action: MessageAction) => Promise<void>;
  /** Text dropped into the composer, e.g. a message being forwarded here. */
  initialText?: string | null;
  onInitialTextUsed?: () => void;
  sending: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [textBody, setTextBody] = useState("");
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [pendingBelow, setPendingBelow] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [actionsFor, setActionsFor] = useState<InboxMessageItem | null>(null);
  // A scroll or a lift cancels the press, or scrolling the thread would open
  // the sheet every time a finger rested on a bubble on the way past.
  const longPressRef = useRef<number | null>(null);
  const cancelLongPress = useCallback(() => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  }, []);
  useEffect(() => cancelLongPress, [cancelLongPress]);

  /*
    A forwarded message arrives as text in the box, not as a send.

    An operator who picked the wrong chat should see that before the
    customer does, so this fills the composer and waits.
  */
  useEffect(() => {
    if (!initialText) return;
    setTextBody(initialText);
    onInitialTextUsed?.();
  }, [initialText, onInitialTextUsed]);
  const [replyTo, setReplyTo] = useState<InboxMessageItem | null>(null);

  /*
    The thread followed the bottom on every change to `messages`, and the
    screen polls every ten seconds — so reading anything above the fold meant
    being thrown back down, over and over. "Jaise ham uper kuchh padh rahe,
    apne aap baar baar neeche aa jata hai."

    WhatsApp's rule, and now this one: follow the bottom only when already at
    it. Scrolled up, the thread stays where it is and a counter appears for
    what arrived underneath.
  */
  const atBottomRef = useRef(true);
  const lastCountRef = useRef(0);
  const conversationRef = useRef(conversation.id);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    atBottomRef.current = true;
    setPendingBelow(0);
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_SLACK;
    atBottomRef.current = atBottom;
    if (atBottom) setPendingBelow(0);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => el.removeEventListener("scroll", handleScroll);
  }, [handleScroll]);

  // Opening a conversation always lands at the newest message.
  useEffect(() => {
    conversationRef.current = conversation.id;
    lastCountRef.current = 0;
    atBottomRef.current = true;
    setPendingBelow(0);
    scrollToBottom();
  }, [conversation.id, scrollToBottom]);

  useEffect(() => {
    const previous = lastCountRef.current;
    lastCountRef.current = messages.length;
    if (messages.length === previous) return;

    if (atBottomRef.current) {
      scrollToBottom();
      return;
    }
    // Something arrived while the operator was reading further up.
    const added = messages.length - previous;
    if (added > 0) setPendingBelow((count) => count + added);
  }, [messages, scrollToBottom]);

  /*
    Null when there is nothing to ring, so the button is hidden rather than
    opening the dialer on a number that cannot connect.
  */
  const dialable = toDialable(conversation.phoneNumber);

  const serviceWindow = conversation.serviceWindow;
  const isWindowOpen = serviceWindow?.isOpen ?? false;

  const handleSend = async () => {
    if (!textBody.trim() || sending) return;
    setErrorBanner(null);

    if (!isWindowOpen) {
      setErrorBanner("The 24-hour customer service window has expired. Please select an approved template.");
      setTemplatePickerOpen(true);
      return;
    }

    try {
      await onSendText(textBody.trim(), replyTo?.metaMessageId ?? null);
      setTextBody("");
      setReplyTo(null);
      scrollToBottom("smooth");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to send message.");
    }
  };

  const handleSendFile = async (file: File) => {
    if (!onSendFile || uploading) return;
    setErrorBanner(null);
    setUploading(true);
    try {
      await onSendFile(file);
      scrollToBottom("smooth");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "The file could not be sent.");
    } finally {
      setUploading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="flex h-full flex-col bg-ds-chat-canvas">
      {/*
        Top bar, floating over the thread.

        Glass here earns itself: messages scroll up and pass behind it, so the
        blur has live content to work on and the bar reads as a layer above
        the conversation rather than a band stuck to the top of it. The
        hairline does the rest — no shadow, because a shadow under a
        translucent bar is two different claims about the same edge.
      */}
      <div className="ds-glass-strong z-20 flex h-14 flex-shrink-0 items-center justify-between gap-2 border-b border-ds-glass-hairline px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onBackToList}
            className="ds-pressable ds-focusable inline-flex h-9 w-9 items-center justify-center rounded-full text-ds-text-secondary hover:bg-ds-surface-sunken hover:text-ds-text-primary lg:hidden"
            aria-label="Back to conversations"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          {/*
            The name gets the room, and everything optional gives way.

            On a phone this header was the back arrow, the avatar, the name,
            an ad chip, a status chip and two buttons in 390px — so a name of
            any length wrapped onto two lines and pushed the number out of the
            bar. The name truncates now, and the chips wait for a wider
            screen; the status is on the row in the list either way.
          */}
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <InboxAvatar
              name={conversation.customerName}
              phoneNumber={conversation.phoneNumber}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <h3 className="truncate text-sm font-bold leading-tight text-ds-text-primary">
                  {conversation.customerName || conversation.phoneNumber}
                </h3>
                {conversation.adSource && (
                  <span
                    className="hidden max-w-[16rem] items-center gap-1 truncate rounded-full bg-ds-accent-soft px-1.5 py-0.5 text-[11px] font-bold text-ds-accent sm:inline-flex"
                    title={`Ad se aaya: ${conversation.adSource.adName}${conversation.adSource.adId ? ` (Ad ID ${conversation.adSource.adId})` : ""}`}
                  >
                    <Megaphone className="h-3 w-3 flex-shrink-0" />
                    <span className="truncate">Ad: {conversation.adSource.adName}</span>
                  </span>
                )}
                <span
                  className={cn(
                    "hidden flex-shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider sm:inline",
                    STATUS_TONE_CLASS[toneFrom(CONVERSATION_STATUS_TONE, conversation.status)],
                  )}
                >
                  {conversation.status}
                </span>
              </div>
              <p className="mt-0.5 truncate font-mono text-[11px] text-ds-text-muted">
                {formatDialable(conversation.phoneNumber)}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-shrink-0 items-center gap-1.5">
          {/*
            Calling the customer.

            A `tel:` link, not Meta's calling API — that is limited, needs
            its own permissions, and would put a call through the business
            number rather than the phone in the operator's hand. Tapping this
            dials from the device they are already holding, which is what
            "customer ko call karna" means in the shop.
          */}
          {dialable && (
            <a
              href={`tel:${dialable}`}
              title={`Call ${formatDialable(conversation.phoneNumber)}`}
              aria-label="Call this customer"
              className="ds-pressable ds-focusable inline-flex h-9 w-9 items-center justify-center rounded-full border border-ds-border bg-ds-surface text-ds-success hover:bg-ds-success-soft"
            >
              <Phone className="h-4 w-4" />
            </a>
          )}

          <button
            type="button"
            onClick={() => setTemplatePickerOpen(true)}
            className="ds-pressable ds-focusable hidden items-center gap-1 rounded-full border border-ds-border bg-ds-surface px-2.5 py-1.5 text-xs font-semibold text-ds-text-secondary hover:bg-ds-surface-sunken hover:text-ds-text-primary sm:flex"
            title="Send WhatsApp Template"
          >
            <Sparkles className="h-3.5 w-3.5 text-ds-primary" />
            <span className="hidden sm:inline">Templates</span>
          </button>

          <button
            type="button"
            onClick={onToggleDrawer}
            aria-pressed={drawerOpen}
            className={cn(
              "ds-pressable ds-focusable flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold",
              drawerOpen
                ? "bg-ds-primary text-ds-on-primary shadow-ds-sm"
                : "border border-ds-border bg-ds-surface text-ds-text-secondary hover:bg-ds-surface-sunken hover:text-ds-text-primary",
            )}
            title="Customer CRM details"
          >
            <Info className="h-4 w-4" />
            <span className="hidden sm:inline">Details</span>
          </button>
        </div>
      </div>

      {/* Service Window Banner */}
      <div
        className={cn(
          "flex flex-shrink-0 items-center justify-between gap-3 px-4 py-1.5 text-[11px] transition-colors duration-ds-base ease-ds",
          // Open or expired is a status, so its colour comes from the one
          // module that decides what a tone looks like. The ring the module
          // carries draws the banner's hairline; a `border-b` on top of it
          // would be two claims about the same edge.
          STATUS_TONE_CLASS[isWindowOpen ? "info" : "warning"],
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Clock className="h-3.5 w-3.5 flex-shrink-0" />
          {isWindowOpen ? (
            <span className="truncate">
              24-hour service window active ({serviceWindow?.hoursRemaining}h remaining)
            </span>
          ) : (
            <span>
              24-hour service window expired. Free-form text is locked by Meta. Use an approved template to message.
            </span>
          )}
        </div>
        {!isWindowOpen && (
          <button
            type="button"
            onClick={() => setTemplatePickerOpen(true)}
            className="ds-pressable ds-focusable flex-shrink-0 rounded-full px-2 py-0.5 font-bold underline underline-offset-2 hover:bg-ds-warning-border"
          >
            Choose Template
          </button>
        )}
      </div>

      {/* Message Stream */}
      <div ref={scrollRef} data-app-scroll className="flex-1 space-y-3 overflow-y-auto p-4">
        {loading && messages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <div className="space-y-2 text-center text-xs text-ds-text-muted">
              <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-ds-border border-t-ds-primary" />
              <p>Loading messages...</p>
            </div>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <div className="rounded-full bg-ds-surface p-3 text-ds-text-muted ring-1 ring-ds-border">
              <Check className="h-6 w-6" />
            </div>
            <p className="mt-2 text-xs font-semibold text-ds-text-primary">No message history yet</p>
            <p className="text-[11px] text-ds-text-muted">Inbound and outbound messages will appear here.</p>
          </div>
        ) : (
          messages.map((msg, index) => {
            const isOutbound = msg.direction === "outbound";
            const prevMsg = messages[index - 1];
            const showDate =
              !prevMsg ||
              formatDateSeparator(msg.timestamp) !== formatDateSeparator(prevMsg.timestamp);
            // Consecutive messages from the same side are one block: only the
            // first of a run keeps its tail corner, which is what turns a
            // column of identical lozenges into a conversation.
            const startsRun = !prevMsg || (prevMsg.direction === "outbound") !== isOutbound || showDate;
            const isTail = index >= messages.length - ANIMATED_TAIL;

            return (
              <div key={msg.id} className="space-y-2">
                {showDate && (
                  <div className="my-2 flex justify-center">
                    <span className="ds-glass-strong rounded-full px-3 py-0.5 text-[10px] font-semibold text-ds-text-secondary ring-1 ring-ds-glass-hairline">
                      {formatDateSeparator(msg.timestamp)}
                    </span>
                  </div>
                )}

                {/*
                  A column, so a reaction stacks under its bubble instead of
                  standing beside it — as a flex row it became a tall pill in
                  the margin, which is not what a reaction is.
                */}
                <div
                  className={cn(
                    "flex w-full flex-col",
                    isOutbound ? "items-end" : "items-start",
                  )}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    /*
                      A long press opens the sheet, as it does in the app; a
                      right-click does on a desktop. A plain tap is left
                      alone, because a tap in a chat is how you follow a link
                      or play a voice note.
                    */
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setActionsFor(msg);
                    }}
                    onTouchStart={() => {
                      longPressRef.current = window.setTimeout(() => setActionsFor(msg), 450);
                    }}
                    onTouchEnd={cancelLongPress}
                    onTouchMove={cancelLongPress}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setActionsFor(msg);
                      }
                    }}
                    className={cn(
                      "relative max-w-[85%] space-y-1.5 rounded-2xl px-3.5 py-2 text-xs shadow-ds-sm sm:max-w-[70%]",
                      isTail && "ds-bubble-in",
                      isOutbound
                        ? "bg-ds-chat-out text-ds-chat-out-ink"
                        : "bg-ds-chat-in text-ds-text-primary ring-1 ring-ds-border",
                      startsRun && (isOutbound ? "rounded-tr-xs" : "rounded-tl-xs"),
                    )}
                  >
                    {msg.senderType === "bot" && (
                      <p className="flex items-center gap-1 text-[10px] font-semibold text-ds-accent">
                        <Bot className="h-3 w-3" aria-hidden="true" />
                        Auto-reply (bot)
                      </p>
                    )}

                    {/* Media Previews */}
                    {msg.mediaId && msg.messageType === "image" && (
                      <InboxImageBubble
                        mediaId={msg.mediaId}
                        caption={msg.messageBody}
                        outbound={isOutbound}
                      />
                    )}

                    {msg.mediaId && msg.messageType === "document" && (
                      <InboxDocumentBubble
                        mediaId={msg.mediaId}
                        filename={msg.rawMetadata?.filename ? String(msg.rawMetadata.filename) : null}
                      />
                    )}

                    {Boolean(msg.mediaId && msg.messageType === "audio") && (
                      <div className="p-1">
                        <audio
                          controls
                          src={`/api/admin/whatsapp-inbox/media/${msg.mediaId}`}
                          className="h-8 w-60 max-w-full"
                        />
                      </div>
                    )}

                    {/*
                      Video, which had no case at all — an inbound clip showed
                      as an empty bubble. `preload="metadata"` so a thread of
                      them does not pull every file down on open.
                    */}
                    {Boolean(msg.mediaId && msg.messageType === "video") && (
                      <div className="overflow-hidden rounded-lg bg-black/5 ring-1 ring-black/5">
                        <video
                          controls
                          preload="metadata"
                          src={`/api/admin/whatsapp-inbox/media/${msg.mediaId}`}
                          className="max-h-64 w-full"
                        />
                      </div>
                    )}

                    {/* Click-to-WhatsApp ad this chat came from */}
                    {(() => {
                      const ad = readAdSource(msg.rawMetadata?.ad_referral);
                      if (!ad) return null;
                      return (
                        <div className="space-y-0.5 rounded-lg bg-ds-accent-soft p-2 text-[11px] ring-1 ring-ds-accent-border">
                          <div className="flex items-center gap-1.5 font-bold text-ds-accent">
                            <Megaphone className="h-3.5 w-3.5 flex-shrink-0 text-ds-accent" />
                            <span>Ad se aaya: {ad.adName}</span>
                          </div>
                          {ad.headline && ad.headline !== ad.adName && (
                            <p className="font-semibold text-ds-text-primary">{ad.headline}</p>
                          )}
                          {ad.body && <p className="line-clamp-3 text-ds-text-secondary">{ad.body}</p>}
                          <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-ds-text-muted">
                            {ad.adId && <span className="font-mono">Ad ID {ad.adId}</span>}
                            {ad.sourceUrl && (
                              <a
                                href={ad.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="ds-focusable inline-flex items-center gap-0.5 rounded text-ds-accent hover:underline"
                              >
                                Ad dekhein <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* WhatsApp Flow / Interactive reply card */}
                    {Boolean(msg.rawMetadata?.flow_name) && (
                      <div className={cn("space-y-1 rounded-lg p-2 text-[11px]", STATUS_TONE_CLASS.info)}>
                        <div className="flex items-center gap-1.5 font-bold">
                          <CheckCheck className="h-3.5 w-3.5" />
                          <span>{String(msg.rawMetadata?.flow_name)}</span>
                        </div>
                        {Boolean(msg.rawMetadata?.flow_data && typeof msg.rawMetadata.flow_data === "object") && (
                          <div className="mt-1 space-y-0.5 border-t border-current/20 pt-1 font-mono text-[10px] text-ds-text-secondary">
                            {Object.entries((msg.rawMetadata?.flow_data ?? {}) as Record<string, unknown>).map(
                              ([key, val]) => (
                                <div key={key} className="flex justify-between gap-2">
                                  <span className="capitalize text-ds-text-muted">{key}:</span>
                                  <span className="truncate font-semibold text-ds-text-primary">{String(val)}</span>
                                </div>
                              ),
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Text Body */}
                    {msg.messageBody && (
                      <p className="whitespace-pre-wrap break-words leading-relaxed">
                        <RichText tokens={parseWhatsAppText(msg.messageBody)} />
                      </p>
                    )}

                    {/* Message Meta (Time & Status Tick) */}
                    <div
                      className={cn(
                        "flex select-none items-center justify-end gap-1 text-[10px] tabular-nums",
                        isOutbound ? "opacity-60" : "text-ds-text-muted",
                      )}
                    >
                      <span>{formatMessageTime(msg.timestamp)}</span>
                      {isOutbound && <StatusIndicator status={msg.messageStatus} />}
                    </div>
                  </div>

                  {/*
                    The emoji on the message, the way WhatsApp draws it: a
                    small chip overlapping the bottom edge of the bubble, on
                    the side the bubble sits.

                    Outside the bubble's padding rather than inside it, so a
                    reaction never reflows the text it is about.
                  */}
                  {msg.reactions.length > 0 && (
                    <div
                      className={cn(
                        "-mt-2 flex gap-0.5",
                        isOutbound ? "justify-end pr-2" : "justify-start pl-2",
                      )}
                    >
                      {msg.reactions.map((reaction) => (
                        <span
                          key={`${reaction.emoji}-${reaction.mine ? "mine" : "theirs"}`}
                          title={reaction.mine ? "You reacted" : "The customer reacted"}
                          className="ds-glass-strong inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] leading-none shadow-ds-sm ring-1 ring-ds-glass-hairline"
                        >
                          {reaction.emoji}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/*
        What arrived while you were reading something else.

        WhatsApp shows the same thing, and for the same reason: the only
        honest alternatives are to move the page under the reader or to say
        nothing and let them miss it.
      */}
      {pendingBelow > 0 && (
        <div className="pointer-events-none relative z-10 flex justify-center">
          <button
            type="button"
            onClick={() => scrollToBottom("smooth")}
            className="ds-pressable ds-focusable pointer-events-auto absolute -top-12 inline-flex items-center gap-1.5 rounded-full bg-ds-success px-3 py-1.5 text-[11px] font-bold text-white shadow-ds-lg"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            {pendingBelow} new message{pendingBelow === 1 ? "" : "s"}
          </button>
        </div>
      )}

      {/*
        Composer, also floating.

        Same reasoning as the top bar: the last bubble scrolls under it. The
        safe-area padding is here and not only on the workspace's tab bar
        because the tab bar HIDES while a conversation is open — without this
        the send button sits under a phone's home indicator.
      */}
      <div className="ds-glass-strong flex-shrink-0 space-y-2 border-t border-ds-glass-hairline p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {errorBanner && (
          <div className={cn("flex items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-xs", STATUS_TONE_CLASS.danger)}>
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="ds-pressable ds-focusable flex-shrink-0 rounded font-bold hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {replyTo && (
          <div className="flex items-start gap-2 rounded-xl border-l-4 border-ds-primary bg-ds-surface-sunken px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ds-primary">
                Replying to {replyTo.direction === "outbound" ? "your message" : "the customer"}
              </p>
              <p className="line-clamp-2 text-[11px] text-ds-text-secondary">
                {plainWhatsAppText(replyTo.messageBody ?? "") || "(no text)"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              aria-label="Cancel reply"
              className="ds-pressable ds-focusable inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-ds-text-muted hover:bg-ds-surface hover:text-ds-text-primary"
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          {onSendFile && (
            <InboxComposerAttach
              disabled={!isWindowOpen || sending}
              busy={uploading}
              onSendFile={handleSendFile}
              onError={setErrorBanner}
            />
          )}

          <button
            type="button"
            onClick={() => setTemplatePickerOpen(true)}
            className="ds-pressable ds-focusable inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-ds-text-muted hover:bg-ds-surface-sunken hover:text-ds-primary"
            title="Choose Approved WhatsApp Template"
            aria-label="Choose Approved WhatsApp Template"
          >
            <Sparkles className="h-5 w-5" />
          </button>

          <input
            type="text"
            value={textBody}
            onChange={(e) => setTextBody(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!isWindowOpen || sending}
            placeholder={
              isWindowOpen
                ? "Type a reply (Enter to send)..."
                // Short, because the banner right above says the whole thing
                // and a 70-character placeholder is clipped at 390px.
                : "Send an approved template instead"
            }
            className="ds-focusable h-10 min-w-0 flex-1 rounded-full border border-ds-border bg-ds-surface px-4 text-xs text-ds-text-primary transition-colors duration-ds-fast ease-ds placeholder:text-ds-text-muted focus:border-ds-primary focus:outline-none disabled:cursor-not-allowed disabled:bg-ds-disabled-surface disabled:text-ds-disabled-text disabled:placeholder:text-ds-disabled-text"
          />

          {/*
            Send is green, not blue.

            The panel's rule is that blue is the interactive colour, and this
            does not break it — on a WhatsApp thread green IS the send
            affordance, learned from the app itself, and the button sits
            beside bubbles that are already that green. A blue circle here
            reads as a different product's control.
          */}
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={!textBody.trim() || !isWindowOpen || sending}
            className="ds-pressable ds-focusable inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-ds-success text-white shadow-ds-sm hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            title="Send WhatsApp Reply"
            aria-label="Send WhatsApp Reply"
          >
            <Send className={cn("h-4 w-4", sending && "animate-pulse")} />
          </button>
        </div>
      </div>

      <InboxMessageActions
        message={actionsFor}
        onClose={() => setActionsFor(null)}
        onAction={(action) => {
          setActionsFor(null);
          if (action.kind === "reply") {
            setReplyTo(action.message);
            return;
          }
          void onMessageAction?.(action);
        }}
      />

      {/* Template Picker Dialog */}
      <InboxTemplatePicker
        customerName={conversation.customerName}
        isOpen={templatePickerOpen}
        onClose={() => setTemplatePickerOpen(false)}
        onSendTemplate={onSendTemplate}
        sending={sending}
      />
    </div>
  );
}
