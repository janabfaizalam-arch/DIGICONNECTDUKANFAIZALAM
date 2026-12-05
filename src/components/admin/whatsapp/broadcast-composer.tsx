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
import {
  fixedParam,
  parseRecipientRows,
  resolveParams,
  type ParamSource,
} from "@/lib/whatsapp/broadcast-core";
import { extractPlaceholders } from "@/lib/whatsapp/template-draft";

/**
 * Sending an approved template to a list.
 *
 * The plan comes back from the server before anything is queued — who will
 * receive it, who is opted out, what was not a number — because a broadcast is
 * billed per recipient and cannot be recalled. Nothing is sent until that plan
 * has been shown and confirmed.
 *
 * Each placeholder is either one value for everybody, or a column of the pasted
 * list. The second is what makes a broadcast personal: pasting
 * `9876543210, Ramesh Kumar` and pointing `{{1}}` at column 1 greets every
 * person by their own name from a single send.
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
  skippedIncomplete: Array<{ local: string; missing: number[] }>;
  invalid: string[];
  duplicates: number;
  columnCount: number;
  total: number;
};

/** Over this, Meta's own per-24h recipient limits start to matter more than ours. */
const BATCH_SIZE = 500;

export function BroadcastComposer({ templates }: { templates: ApprovedTemplate[] }) {
  const { success, error: toastError } = useToast();

  const [selected, setSelected] = useState(templates[0] ? `${templates[0].name}|${templates[0].language}` : "");
  const [params, setParams] = useState<ParamSource[]>([]);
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

  /* The same parse the server runs, so the counts here cannot disagree with it. */
  const parsed = useMemo(() => parseRecipientRows(recipientsRaw), [recipientsRaw]);
  const localCount = parsed.rows.length;

  /** One source per placeholder, defaulting to an empty fixed value. */
  const sources = useMemo(
    () => placeholders.map((_, index) => params[index] ?? fixedParam("")),
    [placeholders, params],
  );
  const sourceFor = (index: number): ParamSource => sources[index] ?? fixedParam("");

  function setSource(index: number, source: ParamSource) {
    const next = [...params];
    while (next.length <= index) next.push(fixedParam(""));
    next[index] = source;
    setParams(next);
    setPlan(null);
  }

  const isMarketing = (template?.category ?? "").toUpperCase() === "MARKETING";

  const paramsReady = sources.every((source) =>
    source.mode === "column" ? source.column >= 1 : source.value.trim().length > 0,
  );
  const canCheck = Boolean(template) && localCount > 0 && paramsReady;

  /**
   * The message as the FIRST recipient will read it.
   *
   * Deliberately a real row rather than the placeholder text: with a column
   * mapping, seeing "Namaste Ramesh ji" is what tells the operator the mapping
   * points at the right column, and a wrong column is otherwise invisible until
   * 3,800 messages have gone.
   */
  const preview = useMemo(() => {
    const firstRow = parsed.rows[0];
    const resolved = firstRow ? resolveParams(firstRow, sources) : null;

    let text = template?.body ?? "";
    sources.forEach((source, index) => {
      const value =
        resolved?.ok && resolved.params[index]
          ? resolved.params[index]
          : source.mode === "fixed" && source.value.trim()
            ? source.value.trim()
            : `{{${index + 1}}}`;
      text = text.replace(new RegExp(`\\{\\{\\s*${index + 1}\\s*\\}\\}`, "g"), value);
    });
    return text;
  }, [template, sources, parsed]);

  const usesColumns = sources.some((source) => source.mode === "column");

  async function post(dryRun: boolean) {
    if (!template) return null;
    const response = await fetch("/api/admin/whatsapp/broadcast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateName: template.name,
        language: template.language,
        params: sources,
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
          : "") +
        (plan.skippedIncomplete.length
          ? `\n\n${plan.skippedIncomplete.length} ${plan.skippedIncomplete.length === 1 ? "row has" : "rows have"} no name or value and will NOT be sent.`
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
      <Card className="rounded-2xl border border-ds-border p-5 shadow-sm">
        <p className="text-sm font-semibold text-ds-text-primary">No approved template to send.</p>
        <p className="mt-2 text-sm leading-relaxed text-ds-text-secondary">
          A broadcast can only be an approved template — WhatsApp does not allow free text to somebody who has not
          written in first. Create one under Templates and come back once Meta approves it.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl border border-ds-border p-5 shadow-sm">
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
            {placeholders.map((_, index) => {
              const source = sourceFor(index);
              return (
                <div key={index} className="rounded-xl border border-ds-border p-3">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
                    <AdminField label={`{{${index + 1}}} comes from`} htmlFor={`bc-mode-${index}`}>
                      <AdminSelect
                        id={`bc-mode-${index}`}
                        value={source.mode === "column" ? `column:${source.column}` : "fixed"}
                        onChange={(event) => {
                          const value = event.target.value;
                          setSource(
                            index,
                            value === "fixed"
                              ? fixedParam("")
                              : { mode: "column", column: Number(value.split(":")[1]) },
                          );
                        }}
                      >
                        <option value="fixed">The same value for everyone</option>
                        {Array.from({ length: Math.max(parsed.columnCount, 1) }, (_, column) => (
                          <option key={column} value={`column:${column + 1}`}>
                            Each person&apos;s own — column {column + 1} of the list
                          </option>
                        ))}
                      </AdminSelect>
                    </AdminField>

                    {source.mode === "fixed" ? (
                      <AdminField label="Value" htmlFor={`bc-p-${index}`} required>
                        <AdminInput
                          id={`bc-p-${index}`}
                          value={source.value}
                          onChange={(event) => setSource(index, fixedParam(event.target.value))}
                        />
                      </AdminField>
                    ) : (
                      <div className="flex items-end">
                        <p className="text-xs leading-relaxed text-ds-text-secondary">
                          Taken from each row — first person&apos;s is{" "}
                          <span className="font-semibold text-ds-text-primary">
                            {parsed.rows[0]?.columns[source.column - 1]?.trim() || "— nothing in that column"}
                          </span>
                          .
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {template?.body && (
          <div className="mt-4 rounded-xl bg-ds-surface-sunken p-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ds-text-muted">
              {usesColumns && parsed.rows[0]
                ? `What ${parsed.rows[0].local} will read`
                : "What each person will read"}
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ds-text-primary">{preview}</p>
            {usesColumns && (
              <p className="mt-2 text-xs text-ds-text-muted">
                Everyone else gets their own row&apos;s values in the same places.
              </p>
            )}
          </div>
        )}

        <div className="mt-4">
          <AdminField
            label="Numbers"
            htmlFor="bc-numbers"
            required
            help="One per line. Put the number first, then that person's details after a comma — 9876543210, Ramesh Kumar. A plain list of numbers works too. +91 is fine, duplicates are removed."
          >
            <AdminTextarea
              id="bc-numbers"
              rows={8}
              value={recipientsRaw}
              placeholder={"9876543210, Ramesh Kumar\n9123456789, Suresh Singh"}
              onChange={(event) => {
                setRecipientsRaw(event.target.value);
                setPlan(null);
              }}
            />
          </AdminField>
          <p className="mt-1.5 text-xs text-ds-text-muted">
            {localCount} valid {localCount === 1 ? "number" : "numbers"} so far
            {parsed.columnCount > 0
              ? ` · ${parsed.columnCount} ${parsed.columnCount === 1 ? "column" : "columns"} of per-person values`
              : ""}
            {parsed.duplicates > 0 ? ` · ${parsed.duplicates} duplicate removed` : ""}.
          </p>
          {localCount > BATCH_SIZE && (
            <p className={`mt-2 rounded-xl p-3 text-xs leading-relaxed ${STATUS_TONE_CLASS.warning}`}>
              {localCount} numbers is more than one broadcast takes. Send {BATCH_SIZE} at a time —{" "}
              {Math.ceil(localCount / BATCH_SIZE)} batches for this list. Meta also caps how many new people your
              number may message in 24 hours (250 or 1,000 until the tier rises), and sending past it gets the
              messages dropped rather than queued, so spread the batches over days and watch the quality rating.
            </p>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <AdminButton onClick={() => void check()} loading={checking} disabled={!canCheck}>
            Check who this reaches
          </AdminButton>
          {!canCheck && (
            <p className="text-xs font-semibold text-ds-text-muted">
              Pick a template, set every value and paste at least one number.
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
        <Card className="rounded-2xl border border-ds-border p-5 shadow-sm">
          <h3 className="text-sm font-bold text-ds-text-primary">Before you send</h3>

          <div className="mt-4 grid gap-3 sm:grid-cols-5">
            {[
              { label: "Will receive it", value: plan.total, tone: STATUS_TONE_CLASS.success },
              { label: "Opted out", value: plan.skippedOptedOut.length, tone: STATUS_TONE_CLASS.warning },
              { label: "No value", value: plan.skippedIncomplete.length, tone: STATUS_TONE_CLASS.warning },
              { label: "Not a number", value: plan.invalid.length, tone: STATUS_TONE_CLASS.danger },
              { label: "Duplicates removed", value: plan.duplicates, tone: STATUS_TONE_CLASS.neutral },
            ].map((tile) => (
              <div key={tile.label} className={`rounded-xl p-3 ${tile.tone}`}>
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] opacity-75">{tile.label}</p>
                <p className="mt-1 font-mono text-2xl font-bold">{tile.value}</p>
              </div>
            ))}
          </div>

          {plan.skippedIncomplete.length > 0 && (
            <p className="mt-4 text-xs leading-relaxed text-ds-text-secondary">
              Not sent to, because their row has nothing for{" "}
              {plan.skippedIncomplete[0].missing.map((n) => `{{${n}}}`).join(", ")} — a blank would reach them as a
              message with a gap in it:{" "}
              <span className="font-mono">
                {plan.skippedIncomplete
                  .slice(0, 20)
                  .map((row) => row.local)
                  .join(", ")}
              </span>
              {plan.skippedIncomplete.length > 20 ? ` and ${plan.skippedIncomplete.length - 20} more` : ""}. Add the
              missing values to those rows and check again, or send without them.
            </p>
          )}

          {plan.invalid.length > 0 && (
            <p className="mt-4 text-xs leading-relaxed text-ds-text-secondary">
              Not sent to, because these are not mobile numbers:{" "}
              <span className="font-mono">{plan.invalid.slice(0, 20).join(", ")}</span>
              {plan.invalid.length > 20 ? ` and ${plan.invalid.length - 20} more` : ""}.
            </p>
          )}

          <p className="mt-4 rounded-xl bg-ds-surface-sunken p-3 text-xs leading-relaxed text-ds-text-secondary">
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
