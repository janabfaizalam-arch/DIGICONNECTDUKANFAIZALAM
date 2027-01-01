import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: vi.fn(() => null) }));

import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { customerPushText, sendCustomerApplicationPush } from "./customer-application-push";

describe("customer application push", () => {
  it("uses the event's own detail in the message", () => {
    expect(
      customerPushText({
        applicationId: "a1",
        eventType: "documents_required",
        serviceName: "PAN Card",
        requiredDocuments: "Aadhaar back side",
      }),
    ).toEqual({ title: "Documents chahiye 📄", body: "PAN Card — Aadhaar back side" });

    expect(
      customerPushText({ applicationId: "a1", eventType: "payment_pending", serviceName: "ITR", amount: 499 }).body,
    ).toBe("ITR — Amount: ₹499");
  });

  it("falls back to a tap hint", () => {
    expect(customerPushText({ applicationId: "a1", eventType: "completed", serviceName: "Udyam" })).toEqual({
      title: "Application complete ✅",
      body: "Udyam — Details dekhne ke liye yahan tap karein.",
    });
  });

  it("does nothing (no database read) without VAPID keys", async () => {
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "");
    await sendCustomerApplicationPush({ applicationId: "a1", eventType: "completed", serviceName: "Udyam" });
    expect(getSupabaseAdmin).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
