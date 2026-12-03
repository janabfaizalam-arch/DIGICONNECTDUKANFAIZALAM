"use client";

import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  AdminButton,
  AdminField,
  AdminInput,
  AdminSelect,
  AdminTextarea,
} from "@/components/admin/primitives/controls-ui";
import { useToast } from "@/components/providers/toast-provider";
import { Card } from "@/components/ui/card";
import { STATUS_TONE_CLASS, type StatusTone } from "@/lib/admin/status-tone";
import {
  extractPlaceholders,
  validateTemplateDraft,
  type TemplateCategory,
  type TemplateDraft,
} from "@/lib/whatsapp/template-draft";

/**
 * Creating and removing WhatsApp templates without leaving the panel.
 *
 * The same validator the server runs is run here as you type, so Meta's rules
 * are visible while the field is still in front of you. A name Meta rejects is
 * blocked for thirty days, which makes "submit and find out" an expensive way
 * to learn that capitals are not allowed.
 */

type TemplateRow = {
  id: string | null;
  name: string;
  language: string;
  status: string;
  category: string;
  body: string | null;
  rejectedReason: string | null;
};

/** What the app itself sends by name, so a template in use is marked as such. */
type RegistryRow = { key: string; name: string; language: string };

const STATUS_TONE: Record<string, StatusTone> = {
  APPROVED: "success",
  PENDING: "warning",
  IN_APPEAL: "warning",
  PENDING_DELETION: "warning",
  REJECTED: "danger",
  DISABLED: "danger",
  PAUSED: "danger",
};

const EMPTY: TemplateDraft = {
  name: "",
  language: "en",
  category: "AUTHENTICATION",
  codeExpirationMinutes: 5,
  body: "",
  bodyExamples: [],
  footer: "",
};

export function WhatsAppTemplateManager({
  initialTemplates,
  initialError,
  registry,
}: {
  initialTemplates: TemplateRow[];
  initialError: string | null;
  registry: RegistryRow[];
}) {
  const { success, error: toastError } = useToast();

  const [templates, setTemplates] = useState(initialTemplates);
  const [loadError, setLoadError] = useState(initialError);
  const [refreshing, setRefreshing] = useState(false);
  const [composing, setComposing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [draft, setDraft] = useState<TemplateDraft>(EMPTY);

  const problems = useMemo(() => validateTemplateDraft(draft), [draft]);
  const problemFor = (field: string) => problems.find((problem) => problem.field === field)?.message;
  const placeholders = useMemo(() => extractPlaceholders(draft.body ?? ""), [draft.body]);

  /** Which registry key, if any, each live template serves. */
  const usedBy = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const row of registry) {
      const id = `${row.name}|${row.language}`;
      map.set(id, [...(map.get(id) ?? []), row.key]);
    }
    return map;
  }, [registry]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch("/api/admin/whatsapp/templates?all=1", { cache: "no-store" });
      const data = (await response.json()) as
        | { ok: true; templates: TemplateRow[] }
        | { ok: false; error: string };
      if (data.ok) {
        setTemplates(data.templates);
        setLoadError(null);
      } else {
        setLoadError(data.error);
      }
    } catch {
      setLoadError("Could not reach the server.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  /* A template submitted as PENDING becomes APPROVED a minute or two later,
     so the list refreshes itself while something is still waiting. */
  const hasPending = templates.some((row) => row.status === "PENDING");
  useEffect(() => {
    if (!hasPending) return;
    const timer = window.setTimeout(() => void refresh(), 30_000);
    return () => window.clearTimeout(timer);
  }, [hasPending, templates, refresh]);

  async function submit() {
    if (submitting || problems.length) return;
    setSubmitting(true);
    try {
      const response = await fetch("/api/admin/whatsapp/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string; message?: string };

      if (!response.ok || !data.ok) {
        toastError(data.error || "Meta refused this template.");
        return;
      }

      success(data.message ?? "Template submitted.");
      setDraft(EMPTY);
      setComposing(false);
      await refresh();
    } catch {
      toastError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function remove(name: string) {
    const confirmed = window.confirm(
      `Delete the template "${name}"?\n\nThis removes every language of it, and Meta blocks the name for 30 days — it cannot be recreated today. Any flow that sends it will stop working immediately.`,
    );
    if (!confirmed) return;

    try {
      const response = await fetch(`/api/admin/whatsapp/templates?name=${encodeURIComponent(name)}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { ok?: boolean; error?: string; message?: string };
      if (!response.ok || !data.ok) {
        toastError(data.error || "Meta refused the delete.");
        return;
      }
      success(data.message ?? "Template deleted.");
      await refresh();
    } catch {
      toastError("Could not reach the server.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            {templates.length} {templates.length === 1 ? "template" : "templates"} on this account
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Read live from Meta. A template must be approved before the app can send it.
          </p>
        </div>
        <div className="flex gap-2">
          <AdminButton onClick={() => void refresh()} loading={refreshing} size="sm">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </AdminButton>
          <AdminButton variant="primary" size="sm" onClick={() => setComposing((open) => !open)}>
            <Plus className="h-4 w-4" />
            New template
          </AdminButton>
        </div>
      </div>

      {loadError && (
        <Card className="rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-sm leading-relaxed text-slate-700">{loadError}</p>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            Templates are read and written with META_WHATSAPP_WABA_ID and a token carrying
            whatsapp_business_management. WhatsApp Health shows whether both are in order.
          </p>
        </Card>
      )}

      {/* ── Compose ──────────────────────────────────────────────────── */}

      {composing && (
        <Card className="rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900">New template</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Meta reviews every template. Authentication templates are usually approved within minutes; utility and
            marketing can take longer.
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <AdminField
              label="Name"
              htmlFor="tpl-name"
              required
              help="Lowercase, numbers and underscores."
              error={problemFor("name")}
            >
              <AdminInput
                id="tpl-name"
                value={draft.name}
                invalid={Boolean(problemFor("name"))}
                placeholder="login_otp"
                onChange={(event) =>
                  setDraft((current) => ({ ...current, name: event.target.value.toLowerCase().trim() }))
                }
              />
            </AdminField>

            <AdminField label="Language" htmlFor="tpl-lang" required help="en and en_US are different templates.">
              <AdminInput
                id="tpl-lang"
                value={draft.language}
                placeholder="en"
                onChange={(event) => setDraft((current) => ({ ...current, language: event.target.value.trim() }))}
              />
            </AdminField>

            <AdminField label="Category" htmlFor="tpl-cat" required>
              <AdminSelect
                id="tpl-cat"
                value={draft.category}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, category: event.target.value as TemplateCategory }))
                }
              >
                <option value="AUTHENTICATION">Authentication — OTP codes</option>
                <option value="UTILITY">Utility — order and account updates</option>
                <option value="MARKETING">Marketing — offers and promotions</option>
              </AdminSelect>
            </AdminField>
          </div>

          {draft.category === "AUTHENTICATION" ? (
            <div className="mt-4 space-y-4">
              <AdminField
                label="Code expires after"
                htmlFor="tpl-expiry"
                help="Shown in the message footer. 1 to 90 minutes."
                error={problemFor("codeExpirationMinutes")}
              >
                <AdminInput
                  id="tpl-expiry"
                  type="number"
                  min={1}
                  max={90}
                  value={draft.codeExpirationMinutes ?? 5}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, codeExpirationMinutes: Number(event.target.value) }))
                  }
                />
              </AdminField>

              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                  What the customer will see
                </p>
                <p className="mt-2 text-sm leading-relaxed text-slate-800">
                  <span className="font-bold">123456</span> is your verification code. For your security, do not share
                  this code.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  This code expires in {draft.codeExpirationMinutes ?? 5} minutes.
                </p>
                <p className="mt-2 inline-flex rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700">
                  Copy code
                </p>
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  Meta writes this text itself and it cannot be changed — which is also why it always matches what the
                  app sends: one code, one copy button.
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <AdminField
                label="Message"
                htmlFor="tpl-body"
                required
                help="Use {{1}}, {{2}} for the parts that change."
                error={problemFor("body")}
              >
                <AdminTextarea
                  id="tpl-body"
                  rows={4}
                  value={draft.body ?? ""}
                  invalid={Boolean(problemFor("body"))}
                  placeholder="Hello {{1}}, your {{2}} application is now complete."
                  onChange={(event) => setDraft((current) => ({ ...current, body: event.target.value }))}
                />
              </AdminField>

              {placeholders.length > 0 && (
                <div className="space-y-3 rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Sample values — Meta rejects a variable without one
                  </p>
                  {placeholders.map((_, index) => (
                    <AdminField key={index} label={`Example for {{${index + 1}}}`} htmlFor={`tpl-ex-${index}`}>
                      <AdminInput
                        id={`tpl-ex-${index}`}
                        value={draft.bodyExamples?.[index] ?? ""}
                        onChange={(event) =>
                          setDraft((current) => {
                            const next = [...(current.bodyExamples ?? [])];
                            next[index] = event.target.value;
                            return { ...current, bodyExamples: next };
                          })
                        }
                      />
                    </AdminField>
                  ))}
                  {problemFor("bodyExamples") && (
                    <p className="text-xs font-semibold text-ds-danger">{problemFor("bodyExamples")}</p>
                  )}
                </div>
              )}

              <AdminField
                label="Footer"
                htmlFor="tpl-footer"
                help="Optional, up to 60 characters."
                error={problemFor("footer")}
              >
                <AdminInput
                  id="tpl-footer"
                  value={draft.footer ?? ""}
                  placeholder="DigiConnect Dukan"
                  onChange={(event) => setDraft((current) => ({ ...current, footer: event.target.value }))}
                />
              </AdminField>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <AdminButton
              variant="primary"
              loading={submitting}
              disabled={problems.length > 0}
              onClick={() => void submit()}
            >
              Submit to Meta
            </AdminButton>
            <AdminButton
              variant="ghost"
              onClick={() => {
                setDraft(EMPTY);
                setComposing(false);
              }}
            >
              Cancel
            </AdminButton>
            {problems.length > 0 && (
              <p className="text-xs font-semibold text-slate-500">
                {problems.length} {problems.length === 1 ? "thing" : "things"} to fix first
              </p>
            )}
          </div>
        </Card>
      )}

      {/* ── The list ─────────────────────────────────────────────────── */}

      <Card className="overflow-hidden rounded-2xl border border-slate-200 shadow-sm">
        {templates.length ? (
          <ul className="divide-y divide-slate-100">
            {templates.map((row) => {
              const keys = usedBy.get(`${row.name}|${row.language}`) ?? [];
              return (
                <li key={`${row.name}-${row.language}`} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-bold text-slate-900">
                        {row.name} <span className="text-slate-500">({row.language})</span>
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {row.category}
                        {keys.length ? ` · used by ${keys.join(", ")}` : " · not used by the app"}
                      </p>
                      {row.body && (
                        <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-600">{row.body}</p>
                      )}
                      {row.rejectedReason && (
                        <p className="mt-1 text-xs font-semibold text-ds-danger">
                          Meta&apos;s reason: {row.rejectedReason}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          STATUS_TONE_CLASS[STATUS_TONE[row.status] ?? "neutral"]
                        }`}
                      >
                        {row.status}
                      </span>
                      <AdminButton
                        variant="ghost"
                        size="sm"
                        iconOnly
                        aria-label={`Delete ${row.name}`}
                        onClick={() => void remove(row.name)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </AdminButton>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="bg-slate-50 p-8 text-center">
            <p className="text-sm font-semibold text-slate-500">
              {loadError ? "Templates could not be read." : "This account has no templates yet."}
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
