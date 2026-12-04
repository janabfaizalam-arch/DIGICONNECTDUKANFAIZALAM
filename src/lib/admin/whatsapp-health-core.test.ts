/**
 * The blind spot this module was written to close.
 *
 * Partner WhatsApp login shipped on 19 November. For the next two weeks it
 * recorded thirty OTP requests and zero verifications, because the template it
 * sends with had never been created in Meta. The OTP screen judged health on
 * `customer_signup` alone, so the panel showed nothing wrong. These tests pin
 * the three judgements that would have caught it.
 */

import { describe, expect, it } from "vitest";

import {
  assessWhatsAppHealth,
  summariseOtpPurposes,
  summariseOutbound,
} from "@/lib/admin/whatsapp-health-core";

const row = (purpose: string, createdAt: string, verifiedAt: string | null = null) => ({
  purpose,
  createdAt,
  verifiedAt,
});

describe("a flow with attempts and no verifications", () => {
  it("is reported as broken even when another flow is healthy", () => {
    const stats = summariseOtpPurposes(
      [
        ...Array.from({ length: 30 }, (_, i) => row("partner_login", `2026-11-${20 + (i % 10)}T10:00:00Z`)),
        row("customer_signup", "2026-11-21T10:00:00Z", "2026-11-21T10:01:00Z"),
      ],
      {
        partner_login: { name: "login_otp", status: "APPROVED" },
        customer_signup: { name: "signup_otp", status: "APPROVED" },
      },
    );

    const partner = stats.find((s) => s.purpose === "partner_login");
    expect(partner?.requests).toBe(30);
    expect(partner?.verified).toBe(0);
    expect(partner?.tone).toBe("danger");
    expect(partner?.verdict).toContain("not one verified");

    expect(stats.find((s) => s.purpose === "customer_signup")?.tone).toBe("success");
  });

  it("sorts the broken flow above the healthy one", () => {
    const stats = summariseOtpPurposes(
      [row("customer_signup", "2026-11-21T10:00:00Z", "2026-11-21T10:01:00Z"), row("partner_login", "2026-11-20T10:00:00Z")],
      {
        customer_signup: { name: "signup_otp", status: "APPROVED" },
        partner_login: { name: "login_otp", status: "APPROVED" },
      },
    );

    expect(stats[0]?.purpose).toBe("partner_login");
  });
});

describe("a template Meta does not have", () => {
  it("condemns the flow before anybody has even tried", () => {
    // The real case: on 19 November nobody had tried partner login yet, and
    // the screen still had to say it could not work.
    const stats = summariseOtpPurposes([], { partner_login: { name: "login_otp", status: "MISSING" } });

    expect(stats).toHaveLength(1);
    expect(stats[0]?.requests).toBe(0);
    expect(stats[0]?.tone).toBe("danger");
    expect(stats[0]?.verdict).toContain("does not exist in Meta");
  });

  it("stays a warning, not a failure, while Meta is still reviewing it", () => {
    const stats = summariseOtpPurposes([], { partner_login: { name: "login_otp", status: "PENDING" } });
    expect(stats[0]?.tone).toBe("warning");
  });

  it("says nothing it cannot know when the account is unreadable", () => {
    // A null status means the WABA could not be read. Calling that "missing"
    // would send somebody to WhatsApp Manager to create a template that is
    // already there.
    const stats = summariseOtpPurposes([row("partner_login", "2026-11-20T10:00:00Z", "2026-11-20T10:01:00Z")], {
      partner_login: { name: "login_otp", status: null },
    });
    expect(stats[0]?.tone).toBe("success");
  });

  it("keeps the last attempt time across rows", () => {
    const stats = summariseOtpPurposes(
      [row("partner_login", "2026-11-20T10:00:00Z"), row("partner_login", "2026-12-02T04:31:46Z")],
      { partner_login: { name: "login_otp", status: "APPROVED" } },
    );
    expect(stats[0]?.lastRequestAt).toBe("2026-12-02T04:31:46Z");
  });
});

describe("outbound sends by template", () => {
  it("separates sent, failed and queued, and keeps the latest time", () => {
    const stats = summariseOutbound([
      { templateName: "application_status", status: "sent", createdAt: "2026-12-03T06:11:40Z" },
      { templateName: "application_status", status: "failed", createdAt: "2026-10-01T06:29:48Z" },
      { templateName: "application_status", status: "queued", createdAt: "2026-10-16T05:14:19Z" },
    ]);

    expect(stats).toEqual([
      {
        templateName: "application_status",
        sent: 1,
        failed: 1,
        queued: 1,
        lastAt: "2026-12-03T06:11:40Z",
      },
    ]);
  });

  it("gives a plain text message a name rather than dropping it", () => {
    const stats = summariseOutbound([{ templateName: null, status: "sent", createdAt: null }]);
    expect(stats[0]?.templateName).toContain("no template");
  });

  it("counts an unknown status as sent rather than inventing a failure", () => {
    // `delivered`, `read` and `accepted` all mean it left; only `failed` and
    // `queued` are special.
    const stats = summariseOutbound([{ templateName: "login_otp", status: "delivered", createdAt: null }]);
    expect(stats[0]).toMatchObject({ sent: 1, failed: 0, queued: 0 });
  });
});

describe("the verdict at the top of the screen", () => {
  const healthy = {
    configured: true,
    wabaReadable: true,
    configuredWabaId: "1495905612482057",
    phoneBelongsToWaba: true,
    missingTemplates: [],
    deadPurposes: [],
    subscribedAppCount: 1,
    outboundSent: 25,
    outboundWithStatus: 25,
    inboundReceived: 4,
  };

  it("is green only when nothing is wrong", () => {
    expect(assessWhatsAppHealth(healthy).tone).toBe("success");
  });

  it("puts a missing template above an unreadable account", () => {
    // Both were true on 3 December. The missing template is what stopped
    // partners getting in, so it is what the screen has to lead with.
    const verdict = assessWhatsAppHealth({
      ...healthy,
      wabaReadable: false,
      missingTemplates: ["login_otp (en)"],
    });

    expect(verdict.tone).toBe("danger");
    expect(verdict.headline).toContain("template");
    expect(verdict.nextSteps.join(" ")).toContain("login_otp (en)");
  });

  it("reports dead flows even when every template is approved", () => {
    const verdict = assessWhatsAppHealth({ ...healthy, deadPurposes: ["partner_login"] });
    expect(verdict.tone).toBe("danger");
    expect(verdict.explanation).toContain("partner_login");
  });

  it("treats an unreadable account as a blind spot, not an outage", () => {
    // Sending uses the phone number ID, so messages were still going out the
    // whole time the WABA ID was wrong. Calling that "WhatsApp is down" would
    // be false.
    const verdict = assessWhatsAppHealth({ ...healthy, wabaReadable: false, phoneBelongsToWaba: null });

    expect(verdict.tone).toBe("warning");
    expect(verdict.explanation).toContain("Messages still go out");
    expect(verdict.explanation).toContain("1495905612482057");
  });

  it("flags a number that belongs to another account", () => {
    const verdict = assessWhatsAppHealth({ ...healthy, phoneBelongsToWaba: false });
    expect(verdict.tone).toBe("warning");
    expect(verdict.headline).toContain("do not match");
  });

  it("leads with missing credentials, since nothing below can be trusted", () => {
    const verdict = assessWhatsAppHealth({
      ...healthy,
      configured: false,
      missingTemplates: ["login_otp (en)"],
    });
    expect(verdict.headline).toContain("not configured");
  });
});

describe("the webhook, which is what actually broke", () => {
  const base = {
    configured: true,
    wabaReadable: true,
    configuredWabaId: "1495905612482057",
    phoneBelongsToWaba: true,
    missingTemplates: [],
    deadPurposes: [],
    subscribedAppCount: 1,
    outboundSent: 25,
    outboundWithStatus: 25,
    inboundReceived: 4,
  };

  it("leads with an unsubscribed account, above every other fault", () => {
    // This is what was wrong for weeks. Meta generates no webhook at all for
    // an account with no subscribed app, so a missing template below it is
    // beside the point: nothing could arrive either way.
    const verdict = assessWhatsAppHealth({
      ...base,
      subscribedAppCount: 0,
      missingTemplates: ["login_otp (en)"],
      deadPurposes: ["partner_login"],
    });

    expect(verdict.tone).toBe("danger");
    expect(verdict.headline).toContain("No app is subscribed");
  });

  it("says plainly that the lost messages cannot be recovered", () => {
    // Somebody reading this will ask where the old messages went. Meta never
    // queued them, so there is nothing to replay, and saying so here is
    // kinder than letting them hunt for a replay button.
    const verdict = assessWhatsAppHealth({ ...base, subscribedAppCount: 0 });
    expect(verdict.nextSteps.join(" ")).toContain("cannot be recovered");
  });

  it("still ranks missing credentials above it", () => {
    const verdict = assessWhatsAppHealth({ ...base, configured: false, subscribedAppCount: 0 });
    expect(verdict.headline).toContain("not configured");
  });

  it("catches a webhook that is subscribed but not landing", () => {
    // The exact fingerprint of this outage: Meta's own records said the
    // messages were delivered, while every row here stopped at "sent".
    const verdict = assessWhatsAppHealth({
      ...base,
      outboundSent: 25,
      outboundWithStatus: 0,
      inboundReceived: 0,
    });

    expect(verdict.tone).toBe("danger");
    expect(verdict.headline).toContain("nothing comes back");
    expect(verdict.explanation).toContain("25 messages");
  });

  it("does not cry wolf over one or two sends with no status yet", () => {
    // A status takes a moment to come back, and a brand new number has barely
    // sent anything. Calling that an outage would make the screen noise.
    const verdict = assessWhatsAppHealth({ ...base, outboundSent: 2, outboundWithStatus: 0 });
    expect(verdict.tone).toBe("success");
  });

  it("stays quiet when the subscription simply could not be read", () => {
    // Unreadable is not the same as empty; claiming an outage from a failed
    // read would send somebody chasing a webhook that works.
    const verdict = assessWhatsAppHealth({ ...base, subscribedAppCount: null });
    expect(verdict.tone).toBe("success");
  });
});
