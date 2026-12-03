"use client";

import { Megaphone, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";

import {
  AdminButton,
  AdminField,
  AdminInput,
  AdminSelect,
  AdminTextarea,
} from "@/components/admin/primitives/controls-ui";
import { useToast } from "@/components/providers/toast-provider";
import { Card } from "@/components/ui/card";
import { STATUS_TONE_CLASS } from "@/lib/admin/status-tone";
import { parseRecipients } from "@/lib/whatsapp/broadcast-core";
import { extractPlaceholders } from "@/lib/whatsapp/template-draft";

/**
 * Sending an approved template to a list.
 *
 * The plan comes back from the server before anything is queued — who will
 * receive it, who is opted out, what was not a number — because a broadcast is
 * billed per recipient and cannot be recalled. Nothing is sent until that plan
 * has been shown and confirmed.
 */

type ApprovedTemplate = {
  name: string;
  language: string;
  category: string;
  body: string | null;
};

type Plan = {
  recipients: string[];
  skippedOptedOut: string[];
  invalid: string[];
  duplicates: number;
  total: number;
};

export function BroadcastComposer({ templates }: { templates: ApprovedTemplate[] }) {
  const { success, error: toastError } = useToast();

  const [selected, setSelected] = useState(templates[0] ? `${templates[0].name}|${templates[0].language}` : "");
  const [params, setParams] = useState<string[]>([]);
  const [recipientsRaw, setRecipientsRaw] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentSummary, setSentSummary] = useState<string | null>(null);

  const template = useMemo(
    () => templates.find((row) => `${row.name}|${row.language}` === selected) ?? null,
    [templates, selected],
  );
  const placeholders = useMemo(() => extractPlaceholders(template?.body ?? ""), [template]);
  const localCount = useMemo(() => parseRecipients(recipientsRaw).valid.length, [recipientsRaw]);

  const isMarketing = (template?.category ?? "").toUpperCase() === "MARKETING";
  const paramsReady = placeholders.every((_, index) => (params[index] ?? "").trim().length > 0);
  const canCheck = Boolean(template) && localCount > 0 && paramsReady;

  /** The message as the recipient will read it. */
  const preview = useMemo(() => {
    let text = template?.body ?? "";
    placeholders.forEach((_, index) => {
      text = text.replace(new RegExp(`\\{\\{\\s*${index + 1}\\s*\\}\\}`, "g"), params[index]?.trim() || `{{${index + 1}}}`);
    });
    return text;
  }, [template, placeholders, params]);

  async function post(dryRun: boolean) {
    if (!template) return null;
    const response = await fetch("/api/admin/whatsapp/broadcast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateName: template.name,
        language: template.language,
        params: placeholders.map((_, index) => params[index] ?? ""),
        recipientsRaw,
        dryRun,
      }),
    });
    return (await response.json()) as {
      ok?: boolean;
      error?: string;
      plan?: Plan;
      queued?: number;
      suppressed?: number;
      failed?: number;
    };
  }

  async function check() {
    if (checking || !canCheck) return;
    setChecking(true);
    setSentSummary(null);
    try {
      const data = await post(true);
      if (!data?.ok || !data.plan) {
        toastError(data?.error || "Could not work out who this would reach.");
        setPlan(null);
        return;
      }
      setPlan(data.plan);
    } catch {
      toastError("Could not reach the server.");
    } finally {
      setChecking(false);
    }
  }

  async function send() {
    if (sending || !plan || !template || plan.total === 0) return;

    const confirmed = window.confirm(
      `Send "${template.name}" to ${plan.total} ${plan.total === 1 ? "person" : "people"}?\n\n` +
        `Meta charges per message delivered, and a broadcast cannot be recalled.` +
        (plan.skippedOptedOut.length
          ? `\n\n${plan.skippedOptedOut.length} opted-out ${plan.skippedOptedOut.length === 1 ? "number is" : "numbers are"} already excluded.`
          : ""),
    );
    if (!confirmed) return;

    setSending(true);
    try {
      const data = await post(false);
      if (!data?.ok) {
        toastError(data?.error || "The broadcast was not queued.");
        return;
      }
      const parts = [`${data.queued ?? 0} queued`];
      if (data.suppressed) parts.push(`${data.suppressed} suppressed for consent`);
      if (data.failed) parts.push(`${data.failed} could not be queued`);
      setSentSummary(parts.join(" · "));
      success("Broadcast queued. The outbox is sending it now.");
      setPlan(null);
      setRecipientsRaw("");
    } catch {
      toastError("Could not reach the server.");
    } finally {
      setSending(false);
    }
  }

  if (!templates.length) {
    return (
      <Card className="rounded-2xl border border-slate-200 p-5 shadow-sm">
        <p className="text-sm font-semibold text-slate-800">No approved template to send.</p>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          A broadcast can only be an approved template — WhatsApp does not allow free text to somebody who has not
          written in first. Create one under Templates and come back once Meta approves it.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Template" htmlFor="bc-template" required help="Only approved templates can be sent.">
            <AdminSelect
              id="bc-template"
              value={selected}
              onChange={(event) => {
                setSelected(event.target.value);
                setParams([]);
                setPlan(null);
              }}
            >
              {templates.map((row) => (
                <option key={`${row.name}|${row.language}`} value={`${row.name}|${row.language}`}>
                  {row.name} ({row.language}) · {row.category}
                </option>
              ))}
            </AdminSelect>
          </AdminField>

          <div className="flex items-end">
            <p
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                isMarketing ? STATUS_TONE_CLASS.warning : STATUS_TONE_CLASS.info
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {isMarketing
                ? "Marketing — anyone opted out of offers is skipped"
                : "Utility — only service opt-outs are skipped"}
            </p>
          </div>
        </div>

        {placeholders.length > 0 && (
          <div className="mt-4 space-y-3">
            {placeholders.map((_, index) => (
              <AdminField key={index} label={`Value for {{${index + 1}}}`} htmlFor={`bc-p-${index}`} required>
                <AdminInput
                  id={`bc-p-${index}`}
                  value={params[index] ?? ""}
                  onChange={(event) => {
                    const next = [...params];
                    next[index] = event.target.value;
                    setParams(next);
                    setPlan(null);
                  }}
                />
              </AdminField>
            ))}
          </div>
        )}

        {template?.body && (
          <div className="mt-4 rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
              What each person will read
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{preview}</p>
          </div>
        )}

        <div className="mt-4">
          <AdminField
            label="Numbers"
            htmlFor="bc-numbers"
            required
            help="Paste from anywhere — commas, spaces or one per line. +91 is fine. Duplicates are removed."
          >
            <AdminTextarea
              id="bc-numbers"
              rows={6}
              value={recipientsRaw}
              placeholder={"9876543210\n+91 9123456789"}
              onChange={(event) => {
                setRecipientsRaw(event.target.value);
                setPlan(null);
              }}
            />
          </AdminField>
          <p className="mt-1.5 text-xs text-slate-500">
            {localCount} valid {localCount === 1 ? "number" : "numbers"} so far.
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <AdminButton onClick={() => void check()} loading={checking} disabled={!canCheck}>
            Check who this reaches
          </AdminButton>
          {!canCheck && (
            <p className="text-xs font-semibold text-slate-500">
              Pick a template, fill every value and paste at least one number.
            </p>
          )}
        </div>
      </Card>

      {sentSummary && (
        <Card className={`rounded-2xl p-4 shadow-sm ${STATUS_TONE_CLASS.success}`}>
          <p className="text-sm font-bold">Queued — {sentSummary}</p>
          <p className="mt-1 text-sm leading-relaxed">
            The outbox sends them and records each delivery. Watch it under WhatsApp → Outbox.
          </p>
        </Card>
      )}

      {plan && (
        <Card className="rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900">Before you send</h3>

          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            {[
              { label: "Will receive it", value: plan.total, tone: STATUS_TONE_CLASS.success },
              { label: "Opted out", value: plan.skippedOptedOut.length, tone: STATUS_TONE_CLASS.warning },
              { label: "Not a number", value: plan.invalid.length, tone: STATUS_TONE_CLASS.danger },
              { label: "Duplicates removed", value: plan.duplicates, tone: STATUS_TONE_CLASS.neutral },
            ].map((tile) => (
              <div key={tile.label} className={`rounded-xl p-3 ${tile.tone}`}>
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] opacity-75">{tile.label}</p>
                <p className="mt-1 font-mono text-2xl font-bold">{tile.value}</p>
              </div>
            ))}
          </div>

          {plan.invalid.length > 0 && (
            <p className="mt-4 text-xs leading-relaxed text-slate-600">
              Not sent to, because these are not mobile numbers:{" "}
              <span className="font-mono">{plan.invalid.slice(0, 20).join(", ")}</span>
              {plan.invalid.length > 20 ? ` and ${plan.invalid.length - 20} more` : ""}.
            </p>
          )}

          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            Meta charges for each message delivered, and a broadcast cannot be recalled once it is queued.
          </p>

          <div className="mt-4">
            <AdminButton variant="primary" loading={sending} disabled={plan.total === 0} onClick={() => void send()}>
              <Megaphone className="h-4 w-4" />
              Send to {plan.total} {plan.total === 1 ? "person" : "people"}
            </AdminButton>
          </div>
        </Card>
      )}
    </div>
  );
}
