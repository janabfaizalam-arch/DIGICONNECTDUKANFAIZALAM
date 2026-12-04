import {
  assessWhatsAppHealth,
  summariseOtpPurposes,
  summariseOutbound,
  type OtpPurposeStat,
  type OutboundStat,
  type PurposeTemplate,
  type WhatsAppVerdict,
} from "@/lib/admin/whatsapp-health-core";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { fetchMetaIdentity, loadMetaConfig, type MetaIdentityReport } from "@/lib/whatsapp/meta-cloud";
import { resolveOtpTemplate } from "@/lib/whatsapp/client";
import { loadTemplateStatusReport, type TemplateStatusReport } from "@/lib/whatsapp/template-status";

/**
 * Everything the WhatsApp screen shows, read live.
 *
 * Counts are aggregated in TypeScript rather than in SQL because this project
 * reaches Postgres through the Supabase client, which has no GROUP BY. The row
 * caps below are generous against the real volumes (a few dozen a month) and
 * the window is stated on the screen, so a number is never presented as
 * all-time when it is not.
 */

const OTP_ROW_CAP = 2000;
const OUTBOUND_ROW_CAP = 2000;
export const WINDOW_DAYS = 90;

/**
 * The OTP purposes worth a row even before anyone has tried them.
 *
 * These are the purposes the app can actually send, each paired with the
 * template key it resolves to. `partner_login` is here because it is the one
 * that failed silently: it had no entry on any screen, so thirty dead attempts
 * looked exactly like nobody having tried.
 */
const KNOWN_PURPOSES = [
  "customer_signup",
  "forgot_pin",
  "change_phone",
  "security_verification",
  "partner_login",
] as const;

export type WhatsAppHealth = {
  configured: boolean;
  environment: string;
  identity: MetaIdentityReport | null;
  templates: TemplateStatusReport;
  purposes: OtpPurposeStat[];
  outbound: OutboundStat[];
  verdict: WhatsAppVerdict;
  /** Webhook traffic in the window — the proof that it is or is not landing. */
  traffic: { inboundReceived: number; outboundSent: number; outboundWithStatus: number };
  windowDays: number;
  loadErrors: string[];
};

function sinceIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Which template each purpose sends with, and what Meta says about it.
 *
 * `resolveOtpTemplate` already owns purpose → template name and language,
 * including the WHATSAPP_TEMPLATE_* overrides, so the mapping is taken from
 * there rather than restated. Status comes from the live template report; with
 * no report (an unreadable WABA) status stays null, which the core reads as
 * "cannot tell" rather than as missing.
 */
function purposeTemplates(templates: TemplateStatusReport): Record<string, PurposeTemplate> {
  const out: Record<string, PurposeTemplate> = {};

  for (const purpose of KNOWN_PURPOSES) {
    const resolved = resolveOtpTemplate(purpose);
    if (!resolved.ok) {
      out[purpose] = { name: null, status: "MISSING" };
      continue;
    }
    const live = templates.ok
      ? templates.templates.find(
          (row) => row.name === resolved.templateName && row.language === resolved.language,
        )
      : undefined;
    out[purpose] = { name: resolved.templateName, status: live ? live.status : templates.ok ? "MISSING" : null };
  }

  return out;
}

export async function loadWhatsAppHealth(): Promise<WhatsAppHealth> {
  const loadErrors: string[] = [];
  const loaded = loadMetaConfig();
  const configured = loaded.ok;
  const environment = process.env.VERCEL_ENV || process.env.NODE_ENV || "unknown";

  const [identity, templates] = await Promise.all([
    loaded.ok ? fetchMetaIdentity(loaded.config) : Promise.resolve(null),
    loadTemplateStatusReport(),
  ]);

  if (!loaded.ok) loadErrors.push(loaded.error);
  if (!templates.ok) loadErrors.push(`Template status could not be read: ${templates.error}`);

  const templateMap = purposeTemplates(templates);
  const supabase = getSupabaseAdmin();
  const since = sinceIso(WINDOW_DAYS);

  let purposes = summariseOtpPurposes([], templateMap);
  let outbound: OutboundStat[] = [];
  let inboundReceived = 0;
  let outboundSent = 0;
  let outboundWithStatus = 0;

  if (!supabase) {
    loadErrors.push("Supabase service role is not configured, so OTP and send history cannot be read.");
  } else {
    const [otpResult, sendResult] = await Promise.all([
      supabase
        .from("auth_otp_requests")
        .select("purpose, created_at, verified_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(OTP_ROW_CAP),
      supabase
        .from("whatsapp_messages")
        .select("template_name, status, message_status, direction, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(OUTBOUND_ROW_CAP),
    ]);

    if (otpResult.error) {
      loadErrors.push(`OTP history could not be read: ${otpResult.error.message}`);
    } else {
      purposes = summariseOtpPurposes(
        (otpResult.data ?? []).map((row) => ({
          purpose: String(row.purpose ?? ""),
          createdAt: (row.created_at as string | null) ?? null,
          verifiedAt: (row.verified_at as string | null) ?? null,
        })),
        templateMap,
      );
    }

    if (sendResult.error) {
      loadErrors.push(`Send history could not be read: ${sendResult.error.message}`);
    } else {
      const rows = sendResult.data ?? [];
      const outboundRows = rows.filter((row) => String(row.direction ?? "") === "outbound");

      outbound = summariseOutbound(
        outboundRows.map((row) => ({
          templateName: (row.template_name as string | null) ?? null,
          status: (row.status as string | null) ?? null,
          createdAt: (row.created_at as string | null) ?? null,
        })),
      );

      inboundReceived = rows.length - outboundRows.length;
      outboundSent = outboundRows.length;
      /*
        A status only comes back over the webhook. Everything else — queued,
        sent — is this server's own record of having handed the message to
        Meta, so it says nothing about whether the webhook works.
      */
      outboundWithStatus = outboundRows.filter((row) =>
        ["delivered", "read", "failed"].includes(String(row.message_status ?? "").toLowerCase()),
      ).length;
    }
  }

  const missingTemplates = templates.ok
    ? templates.templates
        .filter((row) => row.status === "MISSING")
        .map((row) => `${row.name} (${row.language})`)
    : [];

  const verdict = assessWhatsAppHealth({
    configured,
    wabaReadable: Boolean(identity?.waba.ok),
    configuredWabaId: process.env.META_WHATSAPP_WABA_ID?.trim() || null,
    phoneBelongsToWaba: identity?.waba.ok ? identity.waba.identity.ownsConfiguredPhone : null,
    missingTemplates,
    deadPurposes: purposes
      .filter((row) => row.requests > 0 && row.verified === 0 && row.templateStatus !== "MISSING")
      .map((row) => row.purpose),
    subscribedAppCount: identity?.subscribedApps.ok ? identity.subscribedApps.names.length : null,
    outboundSent,
    outboundWithStatus,
    inboundReceived,
  });

  return {
    configured,
    environment,
    identity,
    templates,
    purposes,
    outbound,
    verdict,
    traffic: { inboundReceived, outboundSent, outboundWithStatus },
    windowDays: WINDOW_DAYS,
    loadErrors,
  };
}
