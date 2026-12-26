import { describe, expect, it } from "vitest";

import { checkAiReply, extractRupeeAmounts, redactPii } from "@/lib/whatsapp/bot/guardrails";

const ctx = { allowedAmounts: [499, 1499], allowedHosts: ["rnos.in"] };

describe("redactPii", () => {
  it("masks identity numbers, phones and emails before text leaves for the model", () => {
    const out = redactPii("Aadhaar 1234 5678 9012, PAN ABCDE1234F, mobile +91 98765 43210? no 9876543210, mail a.b@x.com");
    expect(out).not.toMatch(/1234 5678 9012|ABCDE1234F|9876543210|a\.b@x\.com/);
    expect(out).toContain("[id-number]");
    expect(out).toContain("[pan]");
    expect(out).toContain("[email]");
  });

  it("leaves ordinary words alone", () => {
    expect(redactPii("PAN card ke liye kya chahiye")).toBe("PAN card ke liye kya chahiye");
  });
});

describe("extractRupeeAmounts", () => {
  it("reads ₹, Rs and rupees forms", () => {
    expect(extractRupeeAmounts("₹1,499 ya Rs. 499 ya 200 rupees ya 50/-")).toEqual([1499, 499, 200, 50]);
  });
});

describe("checkAiReply", () => {
  it("passes a reply that uses only catalogue prices and our site", () => {
    expect(checkAiReply("PAN card ki fees ₹499 hai. Apply: https://www.rnos.in/services/pan-card", ctx)).toEqual([]);
  });

  it.each([
    ["Fees ₹999 lagegi.", "unknown_price"],
    ["Yahan apply karein: https://cheap-pan.com", "foreign_link"],
    ["Apna OTP bhejiye", "asks_secret"],
    ["Apna Aadhaar number bhejiye", "asks_identity_number"],
    ["Approval 100% guaranteed hai", "promises_outcome"],
    ["", "empty"],
  ])("flags %s", (reply, flag) => {
    expect(checkAiReply(reply, ctx)).toContain(flag);
  });

  it("allows asking for a document copy on the website", () => {
    expect(checkAiReply("Aadhaar card ki copy website par upload karein.", ctx)).toEqual([]);
  });

  it("flags a reply that is too long", () => {
    expect(checkAiReply("a".repeat(1000), ctx)).toContain("too_long");
  });
});
