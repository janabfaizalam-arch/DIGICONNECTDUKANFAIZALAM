"use client";

import { Check, Loader2, Megaphone, Upload, Users, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import {
  fixedParam,
  parseRecipientRows,
  resolveParams,
  rowsFromCsv,
  type ParamSource,
} from "@/lib/whatsapp/broadcast-core";
import { extractPlaceholders } from "@/lib/whatsapp/template-draft";
import { cn } from "@/lib/utils";

/**
 * Sending one approved template to a list, as four plain questions.
 *
 * The screen this replaces asked for the same things and was not understood.
 * Two reasons, both fixed here rather than restyled:
 *
 *   - reaching every DC partner meant pasting 98 numbers in by hand, with
 *     each partner's name beside them if the message was to be personal. The
 *     list was already in the panel. It is now one button.
 *   - the steps were laid out as a form, so there was nothing to say what
 *     order to do them in or what the screen was waiting for. They are
 *     numbered now, and each one states what it is still missing.
 *
 * The parsing, opt-out handling, dry run and per-recipient values underneath
 * are the ones already in use — this is a different way in, not a second
 * sending path.
 */

type ApprovedTemplate = {
  name: string;
  language: string;
  category: string;
  body: string | null;
};

type Audience = {
  id: string;
  label: string;
  count: number;
  rows: string;
  setAside: { noNumber: number; noName: number; duplicate: number };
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

function Step({
  n,
  title,
  done,
  children,
}: {
  n: number;
  title: string;
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-ds-border bg-ds-surface p-4">
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
            done ? "bg-ds-success text-ds-text-inverted" : "bg-ds-surface-sunken text-ds-text-muted",
          )}
          aria-hidden="true"
        >
          {done ? <Check className="h-3.5 w-3.5" /> : n}
        </span>
        <h3 className="text-sm font-bold text-ds-text-primary">{title}</h3>
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function BroadcastPanel({ templates }: { templates: ApprovedTemplate[] }) {
  const { success, error: toastError } = useToast();

  const [selected, setSelected] = useState(templates[0] ? `${templates[0].name}|${templates[0].language}` : "");
  const [params, setParams] = useState<ParamSource[]>([]);
  const [recipientsRaw, setRecipientsRaw] = useState("");
  const [audiences, setAudiences] = useState<Audience[]>([]);
  const [pickedAudience, setPickedAudience] = useState<string | null>(null);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentSummary, setSentSummary] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/whatsapp/audiences", { cache: "no-store" });
        const data = (await response.json()) as { ok?: boolean; audiences?: Audience[] };
        if (!cancelled && data.ok && data.audiences) setAudiences(data.audiences);
      } catch {
        /* The list is a shortcut; pasting numbers still works without it. */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const template = useMemo(
    () => templates.find((row) => `${row.name}|${row.language}` === selected) ?? null,
    [templates, selected],
  );
  const placeholders = useMemo(() => extractPlaceholders(template?.body ?? ""), [template]);
  const parsed = useMemo(() => parseRecipientRows(recipientsRaw), [recipientsRaw]);

  const sources = useMemo(
    () => placeholders.map((_, index) => params[index] ?? fixedParam("")),
    [placeholders, params],
  );

  const setSource = useCallback((index: number, source: ParamSource) => {
    setParams((current) => {
      const next = [...current];
      while (next.length <= index) next.push(fixedParam(""));
      next[index] = source;
      return next;
    });
    setPlan(null);
  }, []);

  const pickAudience = useCallback(
    (audience: Audience) => {
      // Toggling off leaves the rows in the box, so they can be edited into a
      // hand-picked list rather than retyped.
      const next = pickedAudience === audience.id ? null : audience.id;
      setPickedAudience(next);
      if (next) setRecipientsRaw(audience.rows);
      setUploadedName(null);
      setPlan(null);
    },
    [pickedAudience],
  );

  const readFile = useCallback(async (file: File) => {
    const text = await file.text();
    setRecipientsRaw(rowsFromCsv(text));
    setUploadedName(file.name);
    setPickedAudience(null);
    setPlan(null);
  }, []);

  const whoReady = parsed.rows.length > 0;
  const whatReady =
    Boolean(template) &&
    sources.every((source) => (source.mode === "column" ? source.column >= 1 : source.value.trim().length > 0));

  /** The message as the first person on the list will read it. */
  const preview = useMemo(() => {
    const first = parsed.rows[0];
    const resolved = first ? resolveParams(first, sources) : null;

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

  async function post(dryRun: boolean) {
    if (!template) return null;
    const response = await fetch("/api/admin/whatsapp/broadcast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateName: template.name,
        language: template.language,
        params: sources,
        // With a list picked, the server reads it fresh — so somebody who
        // became a partner since this screen opened is still included.
        audience: pickedAudience,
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
    if (checking || !whoReady || !whatReady) return;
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
        "Meta charges per message delivered, and a broadcast cannot be recalled." +
        (plan.skippedOptedOut.length ? `\n\n${plan.skippedOptedOut.length} opted out, already excluded.` : "") +
        (plan.skippedIncomplete.length
          ? `\n\n${plan.skippedIncomplete.length} row(s) missing a value will NOT be sent.`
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
      const parts = [`${data.queued ?? 0} sending now`];
      if (data.suppressed) parts.push(`${data.suppressed} suppressed for consent`);
      if (data.failed) parts.push(`${data.failed} could not be queued`);
      setSentSummary(parts.join(" · "));
      success("On its way — the outbox is sending now, not on a timer.");
      setPlan(null);
    } catch {
      toastError("Could not reach the server.");
    } finally {
      setSending(false);
    }
  }

  if (!templates.length) {
    return (
      <div className="rounded-2xl border border-ds-border bg-ds-surface p-5">
        <p className="text-sm font-semibold text-ds-text-primary">No approved template to send.</p>
        <p className="mt-2 text-sm leading-relaxed text-ds-text-secondary">
          WhatsApp does not allow free text to somebody who has not written in first, so a broadcast is always a
          template. Create one under Templates and come back once Meta approves it.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3 p-4">
      <Step n={1} title="Who is it going to?" done={whoReady}>
        <div className="flex flex-wrap gap-2">
          {audiences.map((audience) => (
            <button
              key={audience.id}
              type="button"
              onClick={() => pickAudience(audience)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition",
                pickedAudience === audience.id
                  ? "border-ds-primary-border bg-ds-primary-soft text-ds-primary"
                  : "border-ds-border bg-ds-surface text-ds-text-primary hover:bg-ds-surface-sunken",
              )}
            >
              {pickedAudience === audience.id ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Users className="h-4 w-4" aria-hidden="true" />
              )}
              {audience.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border border-ds-border bg-ds-surface px-3 py-2 text-sm font-semibold text-ds-text-primary transition hover:bg-ds-surface-sunken"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {uploadedName ? uploadedName : "Upload a sheet"}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void readFile(file);
              event.target.value = "";
            }}
          />

          {recipientsRaw ? (
            <button
              type="button"
              onClick={() => {
                setRecipientsRaw("");
                setPickedAudience(null);
                setUploadedName(null);
                setPlan(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-semibold text-ds-text-muted transition hover:bg-ds-surface-sunken"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Clear
            </button>
          ) : null}
        </div>

        {pickedAudience ? (
          <p className="mt-2 rounded-xl bg-ds-primary-soft p-2.5 text-xs leading-relaxed text-ds-primary">
            The list is read again when you press Send, so every partner is included — including anybody who joins
            between now and then. Editing the box below switches to that edited list instead.
          </p>
        ) : null}

        <textarea
          rows={6}
          value={recipientsRaw}
          placeholder={"9876543210, Ramesh Kumar\n9123456789, Suresh Singh"}
          onChange={(event) => {
            setRecipientsRaw(event.target.value);
            setPickedAudience(null);
            setUploadedName(null);
            setPlan(null);
          }}
          className="mt-3 w-full rounded-xl border border-ds-border bg-ds-surface p-3 font-mono text-xs text-ds-text-primary"
        />
        <p className="mt-1.5 text-xs text-ds-text-muted">
          {parsed.rows.length} {parsed.rows.length === 1 ? "number" : "numbers"}
          {parsed.columnCount > 0 ? ` · each with ${parsed.columnCount === 1 ? "a name" : "details"}` : ""}
          {parsed.duplicates > 0 ? ` · ${parsed.duplicates} duplicate removed` : ""}. One per line, number first.
          {" "}From Excel or Google Sheets: copy the cells and paste here, or save the sheet as CSV and upload it.
        </p>
      </Step>

      <Step n={2} title="What does it say?" done={whatReady}>
        <select
          value={selected}
          onChange={(event) => {
            setSelected(event.target.value);
            setParams([]);
            setPlan(null);
          }}
          className="w-full rounded-xl border border-ds-border bg-ds-surface p-2.5 text-sm text-ds-text-primary"
        >
          {templates.map((row) => (
            <option key={`${row.name}|${row.language}`} value={`${row.name}|${row.language}`}>
              {row.name} ({row.language}) · {row.category}
            </option>
          ))}
        </select>

        {sources.map((source, index) => (
          <div key={index} className="mt-2.5 flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-ds-text-muted">{`{{${index + 1}}}`}</span>
            <select
              value={source.mode === "column" ? `column:${source.column}` : "fixed"}
              onChange={(event) => {
                const value = event.target.value;
                setSource(
                  index,
                  value === "fixed" ? fixedParam("") : { mode: "column", column: Number(value.split(":")[1]) },
                );
              }}
              className="rounded-xl border border-ds-border bg-ds-surface p-2 text-sm text-ds-text-primary"
            >
              <option value="fixed">Same for everyone</option>
              {Array.from({ length: Math.max(parsed.columnCount, 1) }, (_, column) => (
                <option key={column} value={`column:${column + 1}`}>
                  Each person&apos;s own (column {column + 1})
                </option>
              ))}
            </select>
            {source.mode === "fixed" ? (
              <input
                value={source.value}
                onChange={(event) => setSource(index, fixedParam(event.target.value))}
                className="min-w-0 flex-1 rounded-xl border border-ds-border bg-ds-surface p-2 text-sm text-ds-text-primary"
                placeholder="Type the value"
              />
            ) : (
              <span className="text-xs text-ds-text-secondary">
                first row&apos;s is{" "}
                <strong className="text-ds-text-primary">
                  {parsed.rows[0]?.columns[source.column - 1]?.trim() || "— empty"}
                </strong>
              </span>
            )}
          </div>
        ))}
      </Step>

      <Step n={3} title="This is what arrives" done={Boolean(template?.body)}>
        {/* Shown as the phone shows it, so the message is judged as a message. */}
        <div className="rounded-xl bg-ds-surface-sunken p-3">
          <div className="max-w-md rounded-2xl rounded-tl-sm bg-ds-success-soft p-3">
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-ds-text-primary">
              {preview || "Pick a template."}
            </p>
          </div>
          {parsed.rows[0] ? (
            <p className="mt-2 text-xs text-ds-text-muted">
              As {parsed.rows[0].local} will read it. Everyone else gets their own row&apos;s values.
            </p>
          ) : null}
        </div>
      </Step>

      <Step n={4} title="Check, then send" done={Boolean(plan)}>
        <button
          type="button"
          onClick={() => void check()}
          disabled={!whoReady || !whatReady || checking}
          className="inline-flex items-center gap-2 rounded-xl bg-ds-primary px-4 py-2.5 text-sm font-bold text-ds-on-primary transition hover:bg-ds-primary-hover disabled:opacity-50"
        >
          {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Check who this reaches
        </button>
        {!whoReady || !whatReady ? (
          <p className="mt-2 text-xs font-semibold text-ds-text-muted">
            {!whoReady ? "Pick a list or paste numbers." : "Fill every value above."}
          </p>
        ) : null}

        {plan ? (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Will receive", value: plan.total },
                { label: "Opted out", value: plan.skippedOptedOut.length },
                { label: "No value", value: plan.skippedIncomplete.length },
                { label: "Not a number", value: plan.invalid.length },
              ].map((tile) => (
                <div key={tile.label} className="rounded-xl bg-ds-surface-sunken p-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-ds-text-muted">{tile.label}</p>
                  <p className="mt-0.5 font-mono text-xl font-bold text-ds-text-primary">{tile.value}</p>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void send()}
              disabled={sending || plan.total === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-ds-success px-4 py-2.5 text-sm font-bold text-ds-text-inverted transition disabled:opacity-50"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}
              Send to {plan.total} {plan.total === 1 ? "person" : "people"}
            </button>
            <p className="text-xs leading-relaxed text-ds-text-muted">
              Meta charges per message delivered, and a broadcast cannot be recalled.
            </p>
          </div>
        ) : null}

        {sentSummary ? (
          <p className="mt-3 rounded-xl bg-ds-success-soft p-3 text-sm font-semibold text-ds-text-primary">
            {sentSummary}. Watch them land under Outbox.
          </p>
        ) : null}
      </Step>
    </div>
  );
}
