"use client";

import { useState } from "react";
import { AlertTriangle, Download, FileText, Loader2, X, ZoomIn } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * A photo in a chat, and what you can do with it.
 *
 * It was an `<img>` with no tap target, no download and no error handling.
 * So a photo the customer sent could not be opened at full size, could not
 * be saved, and — if Meta refused the fetch, which it does once a media id
 * is over 30 days old — rendered as an empty bubble with nothing to explain
 * it. "Images khul nahin rahin na downlod horahin."
 *
 * Three states, all of them visible: loading, loaded, and failed with the
 * reason and a way to try again.
 */

function mediaUrl(mediaId: string): string {
  return `/api/admin/whatsapp-inbox/media/${mediaId}`;
}

export function InboxImageBubble({
  mediaId,
  caption,
  outbound,
}: {
  mediaId: string;
  caption?: string | null;
  outbound: boolean;
}) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const src = `${mediaUrl(mediaId)}${attempt ? `?retry=${attempt}` : ""}`;

  if (state === "failed") {
    return (
      <div className="flex items-start gap-2 rounded-lg bg-ds-warning-soft p-2.5 text-[11px] text-ds-warning ring-1 ring-ds-warning-border">
        <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">This photo could not be loaded.</p>
          {/*
            Named, because it is almost always this: WhatsApp keeps media for
            30 days and then stops serving it. An operator who knows that
            asks the customer to send it again instead of reloading forever.
          */}
          <p className="mt-0.5 opacity-90">
            WhatsApp keeps a photo for 30 days. After that only the customer still has it.
          </p>
          <button
            type="button"
            onClick={() => {
              setAttempt((n) => n + 1);
              setState("loading");
            }}
            className="ds-pressable ds-focusable mt-1.5 rounded-full bg-ds-warning-border/50 px-2.5 py-1 font-bold"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="relative overflow-hidden rounded-lg bg-black/5 ring-1 ring-black/5">
        {state === "loading" && (
          <div className="flex h-32 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-ds-text-muted" aria-hidden="true" />
          </div>
        )}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open this photo"
          className={cn("ds-focusable block w-full", state === "loading" && "hidden")}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={caption || "Photo from this chat"}
            className="max-h-64 w-full object-cover"
            loading="lazy"
            onLoad={() => setState("ready")}
            onError={() => setState("failed")}
          />
          <span className="pointer-events-none absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white">
            <ZoomIn className="h-3 w-3" aria-hidden="true" />
            Open
          </span>
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-black/95 duration-150 animate-in fade-in"
          role="dialog"
          aria-modal="true"
          aria-label="Photo"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex flex-shrink-0 items-center justify-between gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]"
            onClick={(event) => event.stopPropagation()}
          >
            {/*
              A real download, not a new tab. `download` on a same-origin
              link is what puts the file in the phone's gallery or downloads
              folder; opening it in a tab leaves the operator to long-press
              and guess.
            */}
            <a
              href={src}
              download={`whatsapp-${mediaId}.jpg`}
              className="ds-pressable ds-focusable inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download
            </a>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close photo"
              className="ds-pressable ds-focusable inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex min-h-0 flex-1 items-center justify-center p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={caption || "Photo from this chat"}
              className="max-h-full max-w-full object-contain"
              onClick={(event) => event.stopPropagation()}
            />
          </div>

          {caption && (
            <p className="flex-shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-xs text-white/85">
              {caption}
            </p>
          )}
        </div>
      )}

      <p className="sr-only">{outbound ? "Photo you sent" : "Photo the customer sent"}</p>
    </>
  );
}

/**
 * A document, which has always been a link — but never said what it was
 * when the fetch failed, and offered no size or type to decide by.
 */
export function InboxDocumentBubble({
  mediaId,
  filename,
}: {
  mediaId: string;
  filename?: string | null;
}) {
  const name = filename || "Attached document";
  return (
    <a
      href={mediaUrl(mediaId)}
      download={name}
      className="ds-pressable ds-focusable flex items-center gap-2 rounded-lg bg-black/5 p-2 text-xs font-medium hover:bg-black/10"
    >
      <FileText className="h-5 w-5 flex-shrink-0 text-ds-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <Download className="h-4 w-4 flex-shrink-0 opacity-60" aria-hidden="true" />
    </a>
  );
}
