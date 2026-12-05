import { redirect } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/admin-shell";
import { PageContainer } from "@/components/admin/primitives/layout";
import { Card } from "@/components/ui/card";
import { safeDate } from "@/lib/admin-format";
import { STATUS_TONE_CLASS, STATUS_TONE_TEXT, type StatusTone } from "@/lib/admin/status-tone";
import { loadWhatsAppHealth } from "@/lib/admin/whatsapp-health-data";
import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * WhatsApp, as a whole, in one screen.
 *
 * The OTP screen next door answers "did this signup code arrive". This one
 * answers the questions nobody had a place to ask: which WhatsApp account and
 * number are we actually pointed at, which of the templates we send by name
 * does Meta really have, and is each flow that uses them getting anybody in.
 *
 * It was built after partner WhatsApp login ran for two weeks with thirty
 * attempts and zero verifications, because the template it sends with had
 * never been created in Meta — and no screen in the panel would have said so.
 */

function Pill({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${STATUS_TONE_CLASS[tone]}`}
    >
      {children}
    </span>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 pb-2">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="text-right font-mono text-xs font-bold text-slate-900">{value}</dd>
    </div>
  );
}

function Missing({ children }: { children?: React.ReactNode }) {
  return <span className="font-sans font-semibold text-ds-danger">{children ?? "Not set"}</span>;
}

const TEMPLATE_TONE = (status: string, sendable: boolean): StatusTone =>
  sendable ? "success" : status === "PENDING" ? "warning" : "danger";

export default async function AdminWhatsAppPage() {
  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);

  if (!user) redirect("/login");
  if (!isAdminRole(role)) redirect("/dashboard");

  const health = await loadWhatsAppHealth();
  const { identity, templates, purposes, outbound, verdict } = health;

  return (
    <PageContainer width="wide" className="space-y-6">
      <AdminPageHeader
        eyebrow="Communications"
        title="WhatsApp health"
        description="Which WhatsApp account sends your messages, which templates Meta has actually approved, and whether every flow that uses them is getting people in."
      />

      <Card className={`rounded-2xl p-5 shadow-sm ${STATUS_TONE_CLASS[verdict.tone]}`}>
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] opacity-70">Current verdict</p>
        <h2 className="mt-1 text-lg font-bold">{verdict.headline}</h2>
        <p className="mt-2 text-sm leading-relaxed">{verdict.explanation}</p>

        {verdict.nextSteps.length > 0 && (
          <ol className="mt-4 space-y-2 border-t border-current/15 pt-4">
            {verdict.nextSteps.map((step, index) => (
              <li key={step} className="flex gap-2.5 text-sm leading-relaxed">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-current/15 text-[11px] font-bold">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {health.loadErrors.length > 0 && (
        <Card className="rounded-2xl border border-slate-200 p-4 shadow-sm">
          <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
            What could not be read
          </h2>
          <ul className="mt-2 space-y-1">
            {health.loadErrors.map((message) => (
              <li key={message} className="text-sm leading-relaxed text-slate-700">
                {message}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* ── Account and number ─────────────────────────────────────────── */}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
            The number messages leave from
          </h2>
          <dl className="mt-4 space-y-3">
            {identity?.phone.ok ? (
              <>
                <Row label="Number" value={identity.phone.identity.displayPhoneNumber ?? "—"} />
                <Row label="Display name" value={identity.phone.identity.verifiedName ?? "—"} />
                <Row
                  label="Quality rating"
                  value={
                    identity.phone.identity.qualityRating ? (
                      <Pill
                        tone={
                          identity.phone.identity.qualityRating.toUpperCase() === "GREEN"
                            ? "success"
                            : identity.phone.identity.qualityRating.toUpperCase() === "YELLOW"
                              ? "warning"
                              : "danger"
                        }
                      >
                        {identity.phone.identity.qualityRating}
                      </Pill>
                    ) : (
                      "—"
                    )
                  }
                />
                <Row label="Phone number ID" value={identity.phone.identity.id} />
              </>
            ) : (
              <p className="text-sm leading-relaxed text-slate-700">
                {identity?.phone.ok === false
                  ? identity.phone.error
                  : "Credentials are not set, so Meta cannot be asked which number this is."}
              </p>
            )}
          </dl>
          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            Sending uses this ID alone. If this card is right, messages can leave — whatever the account card says.
          </p>
        </Card>

        <Card className="rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
            The business account templates are read from
          </h2>
          <dl className="mt-4 space-y-3">
            {identity?.waba.ok ? (
              <>
                <Row label="Account name" value={identity.waba.identity.name ?? "—"} />
                <Row
                  label="Review status"
                  value={
                    <Pill tone={identity.waba.identity.reviewStatus === "APPROVED" ? "success" : "warning"}>
                      {identity.waba.identity.reviewStatus ?? "unknown"}
                    </Pill>
                  }
                />
                <Row label="WABA ID" value={identity.waba.identity.id} />
                <Row
                  label="Owns the sending number"
                  value={
                    identity.waba.identity.ownsConfiguredPhone ? (
                      <Pill tone="success">Yes</Pill>
                    ) : (
                      <Pill tone="warning">No — different account</Pill>
                    )
                  }
                />
              </>
            ) : (
              <>
                <Row
                  label="META_WHATSAPP_WABA_ID"
                  value={
                    identity?.waba.ok === false && identity.waba.configuredId ? (
                      identity.waba.configuredId
                    ) : (
                      <Missing />
                    )
                  }
                />
                <p className="pt-1 text-sm leading-relaxed text-slate-700">
                  {identity?.waba.ok === false
                    ? identity.waba.error
                    : "Credentials are not set, so the account cannot be read."}
                </p>
              </>
            )}
          </dl>
          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            Only the template check uses this ID. A wrong one breaks no message — it just hides whether a template
            exists, which is how a dead flow stays invisible.
          </p>
        </Card>
      </div>

      {/* ── The webhook ────────────────────────────────────────────────── */}

      <Card className="rounded-2xl border border-slate-200 p-5 shadow-sm">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
          The webhook — whether anything can reach you
        </h2>

        <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Row
            label="Apps subscribed to this account"
            value={
              identity?.subscribedApps.ok ? (
                identity.subscribedApps.names.length ? (
                  <span className="font-sans">{identity.subscribedApps.names.join(", ")}</span>
                ) : (
                  <Pill tone="danger">None — nothing will arrive</Pill>
                )
              ) : (
                <span className="font-sans text-slate-500">Could not be read</span>
              )
            }
          />
          <Row label="Customer messages received" value={health.traffic.inboundReceived} />
          <Row label="Messages sent" value={health.traffic.outboundSent} />
          <Row
            label="Delivery statuses received back"
            value={
              health.traffic.outboundSent > 0 && health.traffic.outboundWithStatus === 0 ? (
                <Pill tone="danger">0 — nothing coming back</Pill>
              ) : (
                health.traffic.outboundWithStatus
              )
            }
          />
        </dl>

        <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
          Inbound messages and delivery statuses travel on the same webhook. If an app is subscribed and messages are
          going out but nothing comes back, the webhook is not reaching this server — and a message Meta could not
          deliver is not kept: it is never queued for retry, so it cannot be recovered later.
        </p>
      </Card>

      {/* ── Per purpose ────────────────────────────────────────────────── */}

      <Card className="overflow-hidden rounded-2xl border border-slate-200 shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
            Every flow that sends a code
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Last {health.windowDays} days. A flow with attempts and nothing verified is reaching nobody, however
            healthy the others look.
          </p>
        </div>

        <ul className="divide-y divide-slate-100">
          {purposes.map((purpose) => (
            <li key={purpose.purpose} className="px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-bold text-slate-900">{purpose.purpose}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {purpose.templateName ? (
                      <>
                        sends with <span className="font-mono">{purpose.templateName}</span>
                      </>
                    ) : (
                      "no template configured"
                    )}
                    {purpose.lastRequestAt ? ` · last tried ${safeDate(purpose.lastRequestAt)}` : ""}
                  </p>
                </div>
                <Pill tone={purpose.tone}>
                  {purpose.requests === 0 ? "Unused" : `${purpose.verified}/${purpose.requests} verified`}
                </Pill>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">{purpose.verdict}</p>
            </li>
          ))}
        </ul>
      </Card>

      {/* ── Templates ──────────────────────────────────────────────────── */}

      <Card className="rounded-2xl border border-slate-200 p-5 shadow-sm">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
          Templates — what Meta actually has
        </h2>
        {templates.ok ? (
          <ul className="mt-4 divide-y divide-slate-100 text-sm">
            {templates.templates.map((template) => (
              <li key={template.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-mono text-xs font-bold text-slate-900">
                  {template.name}{" "}
                  <span className="text-slate-500">
                    ({template.language}, {template.category})
                  </span>
                </span>
                <Pill tone={TEMPLATE_TONE(template.status, template.sendable)}>
                  {template.status === "MISSING" ? "Not created in Meta" : template.status}
                </Pill>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm leading-relaxed text-slate-700">
            Templates could not be read from Meta: {templates.error}
          </p>
        )}
        <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
          OTP templates must be Meta <span className="font-semibold">Authentication</span> templates with a copy-code
          button. Name and language must match WhatsApp Manager exactly — <span className="font-mono">en</span> and{" "}
          <span className="font-mono">en_US</span> are two different templates to Meta.
        </p>
      </Card>

      {/* ── What actually went out ─────────────────────────────────────── */}

      <Card className="overflow-hidden rounded-2xl border border-slate-200 shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
            What actually went out
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Outbound messages in the last {health.windowDays} days, by template. A template approved in Meta but
            absent here has never been used.
          </p>
        </div>

        {outbound.length ? (
          <ul className="divide-y divide-slate-100">
            {outbound.map((row) => (
              <li key={row.templateName} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-bold text-slate-900">{row.templateName}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {row.lastAt ? `last sent ${safeDate(row.lastAt)}` : "never sent"}
                  </p>
                </div>
                <div className="flex shrink-0 gap-4 font-mono text-xs font-bold">
                  <span className={STATUS_TONE_TEXT.success}>{row.sent} sent</span>
                  <span className={row.failed ? STATUS_TONE_TEXT.danger : "text-slate-400"}>
                    {row.failed} failed
                  </span>
                  <span className={row.queued ? STATUS_TONE_TEXT.warning : "text-slate-400"}>
                    {row.queued} queued
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="bg-slate-50 p-8 text-center">
            <p className="text-sm font-semibold text-slate-500">
              No outbound WhatsApp messages recorded in this window.
            </p>
          </div>
        )}
      </Card>

      <p className="text-xs leading-relaxed text-slate-500">
        Environment: <span className="font-mono font-semibold">{health.environment}</span>. Nothing on this screen
        shows a token or a secret — only whether each one is set and what Meta answers with it.
      </p>
    </PageContainer>
  );
}
