"use client";

import { useEffect, useState } from "react";
import { Copy, CornerUpLeft, Forward, Smile, X } from "lucide-react";

import type { InboxMessageItem } from "@/lib/whatsapp/inbox-ops";
import { plainWhatsAppText } from "@/lib/whatsapp/rich-text";
import { cn } from "@/lib/utils";

/**
 * What you can do to one message.
 *
 * "Na like, na forward, na copy, na reply." There was nothing: a bubble was
 * a bubble. This is the sheet WhatsApp opens on a long press, with the same
 * two halves — a row of reactions along the top, the actions underneath.
 *
 * WHAT IS REAL AND WHAT IS OURS, because the difference matters to whoever
 * is tapping:
 *
 *   Reply and React go to WhatsApp. The customer sees the quote above the
 *   reply and the emoji under the message, exactly as they would from
 *   another person.
 *
 *   Copy and Forward never leave this panel's idea of the message. Forward
 *   re-sends the words as a new message, because the Cloud API has no
 *   forward: the customer sees an ordinary message, not one marked
 *   "Forwarded". Saying so here is better than letting an operator assume
 *   otherwise.
 */

/** The six WhatsApp puts on the bar, in WhatsApp's order. */
const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

export type MessageAction =
  | { kind: "reply"; message: InboxMessageItem }
  | { kind: "react"; message: InboxMessageItem; emoji: string }
  | { kind: "forward"; message: InboxMessageItem };

export function InboxMessageActions({
  message,
  onClose,
  onAction,
}: {
  message: InboxMessageItem | null;
  onClose: () => void;
  onAction: (action: MessageAction) => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!message) return;
    setCopied(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [message, onClose]);

  if (!message) return null;

  /*
    The markers come off before copying.

    The operator sees `*bold*` drawn as bold; pasting the asterisks into a
    note or another chat would be pasting something they never saw.
  */
  const plain = plainWhatsAppText(message.messageBody ?? "");
  const canReactOrReply = Boolean(message.metaMessageId);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plain);
      setCopied(true);
      window.setTimeout(onClose, 600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ds-text-primary/35 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm duration-150 animate-in fade-in sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Message actions"
    >
      <div className="w-full max-w-sm overflow-hidden rounded-3xl bg-ds-surface-elevated shadow-ds-lg ring-1 ring-ds-border duration-200 animate-in slide-in-from-bottom-4">
        {/* What the actions apply to, so there is no doubt which bubble. */}
        <div className="flex items-start gap-2 border-b border-ds-border bg-ds-surface-sunken px-4 py-3">
          <p className="line-clamp-2 flex-1 text-[11px] leading-relaxed text-ds-text-secondary">
            {plain || "(no text)"}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ds-pressable ds-focusable -mr-1 inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-ds-text-muted hover:bg-ds-surface hover:text-ds-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {canReactOrReply ? (
          <div className="flex items-center justify-between gap-1 border-b border-ds-border px-3 py-2.5">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onAction({ kind: "react", message, emoji })}
                aria-label={`React with ${emoji}`}
                className="ds-pressable ds-focusable inline-flex h-10 w-10 items-center justify-center rounded-full text-xl hover:bg-ds-surface-sunken"
              >
                {emoji}
              </button>
            ))}
          </div>
        ) : (
          <p className="border-b border-ds-border px-4 py-2 text-[11px] text-ds-text-muted">
            This message never reached WhatsApp, so it cannot be replied to or reacted to.
          </p>
        )}

        <div className="p-1.5">
          <ActionRow
            icon={<CornerUpLeft className="h-4 w-4" />}
            label="Reply"
            hint="Quotes this message for the customer"
            disabled={!canReactOrReply}
            onClick={() => onAction({ kind: "reply", message })}
          />
          <ActionRow
            icon={<Copy className="h-4 w-4" />}
            label={copied ? "Copied" : "Copy text"}
            onClick={() => void copy()}
          />
          <ActionRow
            icon={<Forward className="h-4 w-4" />}
            label="Forward"
            hint="Sends the text to another chat as a new message"
            disabled={!plain}
            onClick={() => onAction({ kind: "forward", message })}
          />
          <ActionRow
            icon={<Smile className="h-4 w-4" />}
            label="Remove reaction"
            disabled={!canReactOrReply || !message.rawMetadata?.our_reaction}
            onClick={() => onAction({ kind: "react", message, emoji: "" })}
          />
        </div>
      </div>
    </div>
  );
}

function ActionRow({
  icon,
  label,
  hint,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "ds-pressable ds-pressable-row ds-focusable flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left",
        disabled ? "opacity-40" : "hover:bg-ds-surface-sunken",
      )}
    >
      <span className="text-ds-primary" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ds-text-primary">{label}</span>
        {hint && <span className="block text-[11px] text-ds-text-muted">{hint}</span>}
      </span>
    </button>
  );
}
