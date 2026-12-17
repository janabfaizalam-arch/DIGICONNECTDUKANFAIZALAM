import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * A wallet checkout charges Razorpay only the fresh share. When the apply page
 * finalizes those already-paid rows it sends walletUseAmount 0, so the route
 * must not hold the Razorpay amount to the full fee there.
 */
const route = readFileSync(join(process.cwd(), "src/app/api/applications/route.ts"), "utf8");

describe("finalizing paid wallet applications", () => {
  it("skips the full-fee Razorpay amount check for existing rows", () => {
    expect(route).toMatch(/!finalizingExistingRows &&\s+hasVerifiedRazorpayPayment &&\s+razorpayDetails\?\.amount !== undefined/);
  });

  it("still requires those rows to be verified for the same order", () => {
    expect(route).toContain('payment_status === "verified"');
    expect(route).toContain("Payment order does not match this application.");
  });
});
