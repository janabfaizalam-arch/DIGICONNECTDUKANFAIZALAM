"use client";

import { Check, Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { PARTNER_GREETING_TEMPLATE } from "@/lib/whatsapp/partner-greeting-template";
import { cn } from "@/lib/utils";

/**
 * Templates written here and submitted with one press.
 *
 * The form next to this is the right tool for a template somebody is
 * composing. It is the wrong tool for one that has already been written and
 * reviewed: retyping a body into a textarea is where a stray character gets
 * in, and a template cannot be edited once Meta approves it — deleting one
 * blocks its name for thirty days, so the retype is not cheap to undo.
 *
 * So the text lives in the repository, where it was read in a diff, and this
 * sends exactly that. The confirm shows the body in full, because pressing
 * one button should not mean not having seen what it says.
 */

const PRESETS = [
  {
    ...PARTNER_GREETING_TEMPLATE,
    title: "DC Partner greeting",
    why: "The daily 9am message, and the one to send by hand. Opens with each partner's own name.",
  },
] as const;

export function TemplatePresets({ existingNames }: { existingNames: string[] }) {
  const router = useRouter();
  const { success, error: toastError } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const already = new Set(existingNames.map((name) => name.toLowerCase()));

  async function create(preset: (typeof PRESETS)[number]) {
    if (busy) return;

    const confirmed = window.confirm(
      `Submit "${preset.name}" to Meta as a ${preset.category} template?\n\n` +
        `${preset.body}\n\n` +
        "Meta reviews it before it can be sent. A template cannot be edited once approved, and deleting one blocks its name for 30 days.",
    );
    if (!confirmed) return;

    setBusy(preset.name);
    try {
      const response = await fetch("/api/admin/whatsapp/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: preset.name,
          language: preset.language,
          category: preset.category,
          body: preset.body,
          bodyExamples: preset.bodyExamples,
        }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string; status?: string };

      if (!data.ok) {
        toastError(data.error || "Meta refused the template.");
        return;
      }
      success(`Sent to Meta — ${preset.name} is ${data.status ?? "PENDING"}. It can be sent once approved.`);
      router.refresh();
    } catch {
      toastError("Could not reach the server.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-2xl border border-ds-border bg-ds-surface p-4">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-ds-primary" aria-hidden="true" />
        <h3 className="text-sm font-bold text-ds-text-primary">Ready-written templates</h3>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-ds-text-secondary">
        Already written and checked. One press submits it to Meta — nothing to type.
      </p>

      <ul className="mt-3 space-y-2">
        {PRESETS.map((preset) => {
          const exists = already.has(preset.name.toLowerCase());
          return (
            <li
              key={preset.name}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-ds-border bg-ds-surface-sunken p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-ds-text-primary">{preset.title}</p>
                <p className="text-xs text-ds-text-secondary">{preset.why}</p>
                <p className="mt-1 font-mono text-[11px] text-ds-text-muted">
                  {preset.name} · {preset.language} · {preset.category}
                </p>
              </div>

              <button
                type="button"
                disabled={exists || busy !== null}
                onClick={() => void create(preset)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold transition",
                  exists
                    ? "bg-ds-surface text-ds-text-muted"
                    : "bg-ds-primary text-ds-on-primary hover:bg-ds-primary-hover disabled:opacity-50",
                )}
              >
                {busy === preset.name ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : exists ? (
                  <Check className="h-4 w-4" />
                ) : null}
                {exists ? "Already on this account" : "Create it"}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
