import type { StatusTone } from "@/lib/admin/status-tone";

/**
 * What the WhatsApp setup is actually doing, judged per purpose.
 *
 * This module exists because of a two-week blind spot. The OTP screen judged
 * health on `customer_signup` alone — deliberately, so a working reset flow
 * could not mask a broken signup template — but that left every other purpose
 * with no verdict anywhere. Partner WhatsApp login shipped on 19 November and
 * failed thirty times in a row: the template it sends with had never been
 * created in Meta, every request wrote a row, and not one code was ever
 * verified. Nothing on any screen said so.
 *
 * So the rule here is per purpose, not overall: a purpose with requests and no
 * verification is broken, whatever the other purposes are doing. Pure
 * functions, no I/O — the data module feeds them rows.
 */

export type OtpPurposeRow = {
  purpose: string;
  createdAt: string | null;
  verifiedAt: string | null;
};

/** The template a purpose sends with, and what Meta says about it. */
export type PurposeTemplate = {
  name: string | null;
  /** APPROVED | PENDING | MISSING … as Meta reports it, or null if unknown. */
  status: string | null;
};

export type OtpPurposeStat = {
  purpose: string;
  requests: number;
  verified: number;
  lastRequestAt: string | null;
  templateName: string | null;
  templateStatus: string | null;
  tone: StatusTone;
  verdict: string;
};

function latest(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

/**
 * One row per purpose, with a verdict.
 *
 * A purpose whose template Meta does not have is broken even with zero
 * requests, because the next partner to try is already going to fail. That is
 * the case this screen was built to catch before a person reports it.
 */
export function summariseOtpPurposes(
  rows: OtpPurposeRow[],
  templates: Record<string, PurposeTemplate> = {},
): OtpPurposeStat[] {
  const seen = new Map<string, { requests: number; verified: number; lastRequestAt: string | null }>();

  // Every purpose that has a template mapping is listed, so a purpose nobody
  // has tried yet still shows its template as missing.
  for (const purpose of Object.keys(templates)) {
    seen.set(purpose, { requests: 0, verified: 0, lastRequestAt: null });
  }

  for (const row of rows) {
    const purpose = String(row.purpose ?? "").trim() || "unknown";
    const entry = seen.get(purpose) ?? { requests: 0, verified: 0, lastRequestAt: null };
    entry.requests += 1;
    if (row.verifiedAt) entry.verified += 1;
    entry.lastRequestAt = latest(entry.lastRequestAt, row.createdAt);
    seen.set(purpose, entry);
  }

  const stats: OtpPurposeStat[] = [...seen.entries()].map(([purpose, entry]) => {
    const template = templates[purpose] ?? { name: null, status: null };
    const templateMissing = template.status === "MISSING";
    const templateUnsendable =
      template.status !== null && template.status !== "APPROVED" && template.status !== "MISSING";

    let tone: StatusTone = "neutral";
    let verdict = "No attempts yet.";

    if (templateMissing) {
      tone = "danger";
      verdict = template.name
        ? `Template "${template.name}" does not exist in Meta — no code can be delivered.`
        : "No template is configured for this purpose — no code can be delivered.";
    } else if (templateUnsendable) {
      tone = "warning";
      verdict = `Template "${template.name}" is ${template.status} in Meta, not approved.`;
    } else if (entry.requests === 0) {
      tone = "neutral";
      verdict = "No attempts yet.";
    } else if (entry.verified === 0) {
      tone = "danger";
      verdict = `${entry.requests} ${entry.requests === 1 ? "attempt" : "attempts"}, not one verified — codes are not reaching anyone.`;
    } else {
      tone = "success";
      verdict = `${entry.verified} of ${entry.requests} verified.`;
    }

    return {
      purpose,
      requests: entry.requests,
      verified: entry.verified,
      lastRequestAt: entry.lastRequestAt,
      templateName: template.name,
      templateStatus: template.status,
      tone,
      verdict,
    };
  });

  // Trouble first, then the busiest: a broken purpose must not sit below a
  // healthy one just because it is alphabetically later.
  const rank: Record<StatusTone, number> = { danger: 0, warning: 1, success: 2, info: 3, neutral: 4 };
  return stats.sort((a, b) => rank[a.tone] - rank[b.tone] || b.requests - a.requests || a.purpose.localeCompare(b.purpose));
}

/* ── Outbound sends, by template ───────────────────────────────────────── */

export type OutboundRow = {
  templateName: string | null;
  status: string | null;
  createdAt: string | null;
};

export type OutboundStat = {
  templateName: string;
  sent: number;
  failed: number;
  queued: number;
  lastAt: string | null;
};

/** What actually left the system, grouped by template. Busiest first. */
export function summariseOutbound(rows: OutboundRow[]): OutboundStat[] {
  const byTemplate = new Map<string, OutboundStat>();

  for (const row of rows) {
    const templateName = String(row.templateName ?? "").trim() || "(no template — plain text)";
    const entry =
      byTemplate.get(templateName) ?? { templateName, sent: 0, failed: 0, queued: 0, lastAt: null };

    const status = String(row.status ?? "").trim().toLowerCase();
    if (status === "failed") entry.failed += 1;
    else if (status === "queued") entry.queued += 1;
    else entry.sent += 1;

    entry.lastAt = latest(entry.lastAt, row.createdAt);
    byTemplate.set(templateName, entry);
  }

  return [...byTemplate.values()].sort(
    (a, b) => b.sent + b.failed + b.queued - (a.sent + a.failed + a.queued) || a.templateName.localeCompare(b.templateName),
  );
}

/* ── The verdict at the top of the screen ──────────────────────────────── */

export type WhatsAppVerdict = {
  tone: StatusTone;
  headline: string;
  explanation: string;
  nextSteps: string[];
};

/**
 * One verdict for the whole setup, taking the worst thing it finds.
 *
 * Order matters: unreadable credentials beat a missing template, because with
 * no token nothing below can be trusted. A dead purpose is reported even when
 * every template is approved, since a template can exist and still not be
 * reaching anybody.
 */
export function assessWhatsAppHealth(input: {
  configured: boolean;
  wabaReadable: boolean;
  configuredWabaId: string | null;
  phoneBelongsToWaba: boolean | null;
  missingTemplates: string[];
  deadPurposes: string[];
  /** Apps subscribed to the account's webhooks; null when it could not be read. */
  subscribedAppCount: number | null;
  /** Outbound messages recorded in the window, and how many ever got a status back. */
  outboundSent: number;
  outboundWithStatus: number;
  /** Inbound messages recorded in the window. */
  inboundReceived: number;
}): WhatsAppVerdict {
  if (!input.configured) {
    return {
      tone: "danger",
      headline: "WhatsApp is not configured",
      explanation:
        "META_WHATSAPP_PHONE_NUMBER_ID and META_WHATSAPP_ACCESS_TOKEN are not both set, so nothing can be sent at all.",
      nextSteps: ["Set both variables in the hosting environment, then reload this screen."],
    };
  }

  /*
    Nothing else matters while this is zero. Meta generates no webhook at all
    for an account with no subscribed app — no inbound message, no delivery
    status — however correct the callback URL, verify token and app secret
    are. Sending still works, so the only symptom is silence, which is how it
    went unnoticed here for weeks.
  */
  if (input.subscribedAppCount === 0) {
    return {
      tone: "danger",
      headline: "No app is subscribed — nothing can ever arrive",
      explanation:
        "Meta only sends webhooks for an account an app is subscribed to. With none, every customer message and every delivery status is dropped before it reaches this server, and messages you send still go out — so the only sign is an empty inbox.",
      nextSteps: [
        "In the Meta App Dashboard, open WhatsApp → Configuration and subscribe the app to this WhatsApp Business Account.",
        "Tick the `messages` field: it carries both inbound messages and delivery statuses.",
        "Messages sent while nothing was subscribed cannot be recovered — Meta never queued them.",
      ],
    };
  }

  if (input.missingTemplates.length) {
    return {
      tone: "danger",
      headline:
        input.missingTemplates.length === 1
          ? "One template does not exist in Meta"
          : `${input.missingTemplates.length} templates do not exist in Meta`,
      explanation:
        "The app sends these by name. Meta has no template under that name and language, so every send fails before it reaches a phone — and the person waiting sees only that no code arrived.",
      nextSteps: [
        `Create or approve in WhatsApp Manager: ${input.missingTemplates.join(", ")}.`,
        "OTP templates must be Authentication category with a copy-code button.",
        "Or point the matching WHATSAPP_TEMPLATE_* variable at a template that is already approved.",
      ],
    };
  }

  if (input.deadPurposes.length) {
    return {
      tone: "danger",
      headline: "Codes are not reaching people",
      explanation: `Every template is approved, but these flows have attempts with nothing verified: ${input.deadPurposes.join(", ")}. The send is being rejected after Meta accepts the template, or the message is not being delivered.`,
      nextSteps: [
        "Open OTP Delivery and read the most recent attempt's error.",
        "Check the number's quality rating below — a flagged number has its template sends throttled.",
      ],
    };
  }

  /*
    Subscribed, sending, and still nothing coming back. Meta records these as
    delivered — the business's own records stop at "the API accepted it" — so
    the gap between the two is the symptom of a webhook that is subscribed but
    not reaching this server.
  */
  if (input.outboundSent >= 5 && input.outboundWithStatus === 0) {
    return {
      tone: "danger",
      headline: "Messages go out, but nothing comes back",
      explanation: `${input.outboundSent} messages were sent in this window and not one delivery status was received${
        input.inboundReceived === 0 ? ", and no customer message has arrived either" : ""
      }. Statuses and inbound messages travel on the same webhook, so this means it is not reaching this server.`,
      nextSteps: [
        "Check the callback URL and that the `messages` field is subscribed in the Meta App Dashboard.",
        "Confirm the app is Live rather than in Development mode, which limits which numbers Meta forwards.",
      ],
    };
  }

  if (!input.wabaReadable) {
    return {
      tone: "warning",
      headline: "Sending works, but the account cannot be inspected",
      explanation: `META_WHATSAPP_WABA_ID${input.configuredWabaId ? ` (${input.configuredWabaId})` : ""} could not be read with this token. Messages still go out, because sending uses the phone number ID — but template approval cannot be checked from here, which is how a missing template stays hidden.`,
      nextSteps: [
        "Confirm the WhatsApp Business Account ID in WhatsApp Manager → Account tools.",
        "Give the token's system user access to that account, with whatsapp_business_management.",
      ],
    };
  }

  if (input.phoneBelongsToWaba === false) {
    return {
      tone: "warning",
      headline: "The number and the account do not match",
      explanation:
        "The phone number the app sends from is not listed under the WhatsApp Business Account it reads templates from. Template status on this screen therefore describes a different account than the one your messages leave through.",
      nextSteps: ["Point META_WHATSAPP_WABA_ID at the account that owns the sending number."],
    };
  }

  return {
    tone: "success",
    headline: "WhatsApp is healthy",
    explanation:
      "Credentials are set, an app is subscribed to the account's webhooks, the account and number match, every template the app sends with is approved, and no flow has attempts going unverified.",
    nextSteps: [],
  };
}
