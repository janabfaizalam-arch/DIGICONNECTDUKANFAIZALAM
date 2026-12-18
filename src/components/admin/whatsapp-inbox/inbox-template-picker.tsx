"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FileText, Send, Sparkles, X } from "lucide-react";

import { STATUS_TONE_CLASS } from "@/lib/admin/status-tone";
import { cn } from "@/lib/utils";

type TemplateItem = {
  key: string;
  name: string;
  category: string;
  language: string;
  bodyParams: string[];
  suggestedBody?: string;
};

// Known registry templates
const REGISTRY_TEMPLATES: TemplateItem[] = [
  {
    key: "application_update",
    name: "application_status",
    category: "UTILITY",
    language: "hi",
    bodyParams: ["Customer Name", "Service Name", "Application Reference", "Status Detail"],
    suggestedBody:
      "Hello {{1}}, DigiConnect Dukan mein aapki {{2}} application ke sambandh mein important update hai. Aapki application reference number {{3}} ka current status: {{4}}.",
  },
];

export function InboxTemplatePicker({
  customerName,
  isOpen,
  onClose,
  onSendTemplate,
  sending,
}: {
  customerName?: string;
  isOpen: boolean;
  onClose: () => void;
  onSendTemplate: (templateName: string, templateKey: string, params: string[]) => Promise<void>;
  sending: boolean;
}) {
  const [selectedKey, setSelectedKey] = useState<string>("application_update");
  const [params, setParams] = useState<string[]>([]);
  const [error, setError] = useState<string>("");
  const firstFieldRef = useRef<HTMLInputElement>(null);

  const currentTemplate = REGISTRY_TEMPLATES.find((t) => t.key === selectedKey) || REGISTRY_TEMPLATES[0];

  useEffect(() => {
    if (isOpen && currentTemplate) {
      // Initialize params with customer name as param 0 if available
      const initial = currentTemplate.bodyParams.map((p, idx) => {
        if (idx === 0 && customerName && customerName !== "WhatsApp Customer") {
          return customerName;
        }
        return "";
      });
      setParams(initial);
      setError("");
    }
  }, [isOpen, selectedKey, customerName, currentTemplate]);

  /*
    Escape closes it, and opening it moves the cursor into the first field.

    Neither was handled: the only way out was the × in the corner, which on a
    phone is the far top corner from the thumb, and every open started with a
    tap into a field you were always going to type in. A dialog that traps you
    is not a small thing — this one is in front of the composer, so it blocks
    the screen's whole purpose.
  */
  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sending) {
        event.stopPropagation();
        onClose();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, sending, onClose]);

  /*
    Focus is its own effect, and it depends on `isOpen` alone.

    Sharing the Escape effect above looked tidier and did not work: `onClose`
    is an inline arrow in the caller, so it is a new function on every render
    of the thread, the effect re-ran on each one, and the cleanup cancelled
    the pending focus before it could land. Measured in a headless browser —
    `document.activeElement` was still `body` with the dialog open.

    A frame rather than a timeout, so the focus happens after the open
    animation's first paint instead of racing it.
  */
  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => firstFieldRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleParamChange = (index: number, val: string) => {
    setParams((prev) => {
      const copy = [...prev];
      copy[index] = val;
      return copy;
    });
  };

  const handleSend = async () => {
    setError("");
    const missingIdx = params.findIndex((p) => !p.trim());
    if (missingIdx !== -1) {
      setError(`Please enter a value for ${currentTemplate.bodyParams[missingIdx]}`);
      return;
    }

    try {
      await onSendTemplate(currentTemplate.name, currentTemplate.key, params);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send template");
    }
  };

  // Preview body with parameters replaced
  let previewText = currentTemplate.suggestedBody || "";
  params.forEach((val, idx) => {
    const placeholder = `{{${idx + 1}}}`;
    previewText = previewText.replace(placeholder, val || `[${currentTemplate.bodyParams[idx]}]`);
  });

  return (
    /*
      The scrim blurs as well as darkens.

      A flat 40% black is a curtain; blurring what is behind it keeps the
      conversation legible as context while putting it plainly out of reach.
      That is the one place a blur over a mostly-static backdrop still earns
      itself — the point is depth, not texture.
    */
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ds-text-primary/35 p-4 backdrop-blur-sm duration-150 animate-in fade-in"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !sending) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="template-picker-title"
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-ds-surface-elevated shadow-ds-lg ring-1 ring-ds-border duration-200 animate-in zoom-in-95"
      >
        <div className="ds-glass-strong flex items-center justify-between gap-3 border-b border-ds-glass-hairline px-5 py-3.5">
          <div className="flex items-center gap-2">
            <div className="rounded-full bg-ds-primary-soft p-1.5 text-ds-primary">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 id="template-picker-title" className="text-sm font-bold text-ds-text-primary">
                Send WhatsApp Template
              </h3>
              <p className="text-[11px] text-ds-text-muted">
                Pre-approved Meta templates for service notifications &amp; updates
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ds-pressable ds-focusable inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-ds-text-muted hover:bg-ds-surface-sunken hover:text-ds-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-ds-text-secondary">
              Select Approved Template
            </label>
            <div className="grid gap-2">
              {REGISTRY_TEMPLATES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setSelectedKey(t.key)}
                  aria-pressed={selectedKey === t.key}
                  className={cn(
                    "ds-pressable ds-pressable-row ds-focusable flex items-start justify-between gap-3 rounded-xl p-3 text-left",
                    selectedKey === t.key
                      ? "bg-ds-primary-soft ring-2 ring-ds-primary"
                      : "ring-1 ring-ds-border hover:bg-ds-surface-sunken",
                  )}
                >
                  <div className="space-y-0.5">
                    <span className="flex items-center gap-1.5 font-bold text-ds-text-primary">
                      <FileText className="h-3.5 w-3.5 text-ds-primary" />
                      {t.name}
                    </span>
                    <span className="block text-[11px] text-ds-text-muted">
                      Language: {t.language.toUpperCase()} • Category: {t.category}
                    </span>
                  </div>
                  <span className={cn("inline-flex flex-shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold", STATUS_TONE_CLASS.success)}>
                    <CheckCircle2 className="h-3 w-3" /> Meta Approved
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl bg-ds-surface-sunken p-3.5 ring-1 ring-ds-border">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-ds-text-secondary">
              Fill Template Variables
            </span>
            <div className="space-y-2">
              {currentTemplate.bodyParams.map((label, idx) => (
                <div key={idx} className="space-y-1">
                  <label htmlFor={`template-param-${idx}`} className="text-[11px] font-medium text-ds-text-secondary">
                    {"{{" + (idx + 1) + "}}"} {label}
                  </label>
                  <input
                    id={`template-param-${idx}`}
                    ref={idx === 0 ? firstFieldRef : undefined}
                    type="text"
                    value={params[idx] || ""}
                    onChange={(e) => handleParamChange(idx, e.target.value)}
                    placeholder={`Enter ${label.toLowerCase()}...`}
                    className="ds-focusable h-9 w-full rounded-lg border border-ds-border bg-ds-surface px-2.5 text-xs text-ds-text-primary transition-colors duration-ds-fast ease-ds placeholder:text-ds-text-muted focus:border-ds-primary focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-ds-text-secondary">
              Customer Message Preview
            </span>
            {/* Shown as the bubble it will become, in the same green. */}
            <div className="whitespace-pre-wrap rounded-2xl rounded-tr-xs bg-ds-chat-out p-3 text-xs leading-relaxed text-ds-chat-out-ink shadow-ds-sm">
              {previewText}
            </div>
          </div>

          {error && (
            <div className={cn("rounded-lg p-2 text-xs font-medium", STATUS_TONE_CLASS.danger)}>
              {error}
            </div>
          )}
        </div>

        <div className="ds-glass-strong flex items-center justify-end gap-2 border-t border-ds-glass-hairline px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            className="ds-pressable ds-focusable rounded-full border border-ds-border bg-ds-surface px-3.5 py-1.5 text-xs font-semibold text-ds-text-secondary hover:bg-ds-surface-sunken hover:text-ds-text-primary disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={sending}
            className="ds-pressable ds-focusable inline-flex items-center gap-1.5 rounded-full bg-ds-primary px-4 py-1.5 text-xs font-bold text-ds-on-primary shadow-ds-sm hover:bg-ds-primary-hover disabled:opacity-50"
          >
            <Send className={cn("h-3.5 w-3.5", sending && "animate-pulse")} />
            {sending ? "Sending Template..." : "Send Template"}
          </button>
        </div>
      </div>
    </div>
  );
}
