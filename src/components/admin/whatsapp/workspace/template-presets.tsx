"use client";

import { Check, Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { PARTNER_GREETING_TEMPLATE } from "@/lib/whatsapp/partner-greeting-template";
import { WHATSAPP_TEMPLATES, type WhatsAppTemplateKey } from "@/lib/whatsapp/template-registry";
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
 *
 * The sign-in codes are here for a different reason. `login_otp` did not
 * exist on the account for a month: every DC Partner who asked for a code got
 * nothing, 41 attempts and not one sign-in, and the panel's only answer was a
 * name and a red dot. These are now listed from the registry itself — the
 * same list the sender reads when it asks Meta for a template by name — so
 * what the button creates cannot drift from what the code will ask for, which
 * is the exact gap that bug lived in.
 */

/**
 * How long a code stays valid, in minutes.
 *
 * Meta writes the whole message for an authentication template and puts this
 * in the footer. Five is Meta's own default and matches what the app expires
 * its codes at, so the message cannot promise longer than the code lasts.
 */
const CODE_EXPIRY_MINUTES = 5;

type Preset = {
  name: string;
  language: string;
  category: "AUTHENTICATION" | "UTILITY" | "MARKETING";
  title: string;
  why: string;
  /** Empty for an authentication template: Meta writes that text itself. */
  body?: string;
  bodyExamples?: readonly string[];
  codeExpirationMinutes?: number;
};

const GREETING_PRESET: Preset = {
  ...PARTNER_GREETING_TEMPLATE,
  title: "DC Partner greeting",
  why: "The daily 9am message, and the one to send by hand. Opens with each partner's own name.",
};

const TITLES: Record<WhatsAppTemplateKey, string> = {
  application_update: "Application update",
  login_otp: "Partner sign-in code",
  signup_otp: "Customer sign-up code",
  password_reset: "PIN reset code",
};

/**
 * One preset per authentication template the app sends.
 *
 * Names come from the resolved registry where the screen passes it, not from
 * the defaults, because an environment variable can point a key at a template
 * approved under another name — and creating the default name then would make
 * a template nothing sends.
 */
function authPresets(registry: { key: string; name: string; language: string }[]): Preset[] {
  return (Object.keys(WHATSAPP_TEMPLATES) as WhatsAppTemplateKey[])
    .filter((key) => WHATSAPP_TEMPLATES[key].category === "AUTHENTICATION")
    .map((key) => {
      const definition = WHATSAPP_TEMPLATES[key];
      const resolved = registry.find((row) => row.key === key);
      return {
        name: resolved?.name || definition.defaultName,
        language: resolved?.language || definition.defaultLanguage || "en",
        category: "AUTHENTICATION" as const,
        title: TITLES[key],
        why: definition.usedFor,
        codeExpirationMinutes: CODE_EXPIRY_MINUTES,
      };
    });
}

export function TemplatePresets({
  existingNames,
  registry = [],
}: {
  existingNames: string[];
  registry?: { key: string; name: string; language: string }[];
}) {
  const presets: Preset[] = [GREETING_PRESET, ...authPresets(registry)];
  const router = useRouter();
  const { success, error: toastError } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const already = new Set(existingNames.map((name) => name.toLowerCase()));

  async function create(preset: Preset) {
    if (busy) return;

    /*
      An authentication template has no text to show, because Meta composes
      it. Showing an empty line where the message goes would read as a bug,
      so the confirm says what Meta will write instead of pretending there is
      a body to check.
    */
    const whatItSays =
      preset.category === "AUTHENTICATION"
        ? `Meta writes the message itself: the code, a "do not share" line, and a copy button. It expires after ${preset.codeExpirationMinutes ?? CODE_EXPIRY_MINUTES} minutes.`
        : preset.body ?? "";

    const confirmed = window.confirm(
      `Submit "${preset.name}" to Meta as a ${preset.category} template?\n\n` +
        `${whatItSays}\n\n` +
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
          // Meta rejects an authentication template that carries a body, so
          // these two go only with the ones that have one.
          body: preset.category === "AUTHENTICATION" ? undefined : preset.body,
          bodyExamples: preset.category === "AUTHENTICATION" ? undefined : preset.bodyExamples,
          codeExpirationMinutes: preset.codeExpirationMinutes,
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
        {presets.map((preset) => {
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
