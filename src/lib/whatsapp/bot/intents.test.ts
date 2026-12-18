import { describe, expect, it } from "vitest";

import { detectIntent, matchServiceByText, REPLY_IDS } from "@/lib/whatsapp/bot/intents";

describe("detectIntent", () => {
  it.each([
    ["Hi", "greeting"],
    ["namaste ji", "greeting"],
    ["Good morning", "greeting"],
    ["mujhe kisi insaan se baat karni hai", "human"],
    ["call me please", "human"],
    ["mera application ka status kya hai", "application_status"],
    ["PAN kab tak ban jayega", "application_status"],
    ["aapki services kya kya hain", "services"],
    ["refund chahiye, fraud hai ye", "complaint"],
    ["thank you", "thanks"],
    ["🙏", "thanks"],
    ["STOP", "opt_out"],
    ["start", "opt_in"],
    ["mujhe ek certificate ke baare mein poochna tha", "unknown"],
    ["", "unknown"],
  ])("%s → %s", (text, intent) => {
    expect(detectIntent({ text }).intent).toBe(intent);
  });

  it("a complaint beats a greeting and a request for a person", () => {
    expect(detectIntent({ text: "hello, complaint karni hai, manager se baat karao" }).intent).toBe("complaint");
  });

  it("routes on the tapped id, not the title", () => {
    expect(detectIntent({ text: "anything", replyId: REPLY_IDS.status }).intent).toBe("application_status");
    expect(detectIntent({ text: "PAN Card", replyId: "svc:pan-card" })).toMatchObject({
      intent: "service_detail",
      serviceSlug: "pan-card",
    });
    expect(detectIntent({ text: "x", replyId: "svc:../../etc" }).intent).toBe("unknown");
  });

  it("greets a customer who opened the chat (request_welcome)", () => {
    expect(detectIntent({ text: null, type: "request_welcome" }).intent).toBe("greeting");
  });
});

describe("matchServiceByText", () => {
  const services = [
    { slug: "pan-card", title: "PAN Card" },
    { slug: "gst-registration", title: "GST Registration" },
    { slug: "passport", title: "Passport Apply" },
    { slug: "labour-card", title: "Labour Card" },
    { slug: "voter-card", title: "Voter Card" },
  ];

  it("finds the service a customer names", () => {
    expect(matchServiceByText("mujhe pan card banwana hai", services)?.slug).toBe("pan-card");
    expect(matchServiceByText("GST ke liye kya chahiye", services)?.slug).toBe("gst-registration");
    expect(matchServiceByText("passport", services)?.slug).toBe("passport");
  });

  it("does not guess on a word every card service shares", () => {
    expect(matchServiceByText("card chahiye", services)).toBeNull();
    expect(matchServiceByText("hello", services)).toBeNull();
  });
});
