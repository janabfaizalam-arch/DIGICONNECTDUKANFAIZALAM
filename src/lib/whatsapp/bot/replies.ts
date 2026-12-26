/**
 * What the WhatsApp bot says. Pure: builds Meta payloads, no I/O.
 *
 * Copy is short Hinglish, the way the shop already writes to customers. Prices
 * and documents come only from the service catalogue (the same rows the
 * website shows); nothing here invents a fee.
 */

import {
  buildMetaButtonsPayload,
  buildMetaListPayload,
  buildMetaTextPayload,
  type MetaMessagePayload,
} from "@/lib/whatsapp/meta-cloud";
import { REPLY_IDS, SERVICE_REPLY_PREFIX } from "@/lib/whatsapp/bot/intents";

export type BotService = {
  slug: string;
  title: string;
  shortDescription: string;
  /** As the website shows it, e.g. "₹499" or "Apply Now". */
  priceLabel: string;
  /** Rupee amount behind priceLabel, 0 when free/unknown. */
  amount: number;
  documents: string[];
};

export type BotReply = {
  payload: MetaMessagePayload;
  /** Text for the Shared Inbox thread and the conversation preview. */
  preview: string;
  messageType: "text" | "interactive";
};

const MAIN_BUTTONS: Array<{ id: string; title: string }> = [
  { id: REPLY_IDS.services, title: "Services dekhein" },
  { id: REPLY_IDS.status, title: "Application status" },
  { id: REPLY_IDS.human, title: "Team se baat" },
];

function buttons(to: string, body: string, list = MAIN_BUTTONS, header?: string): BotReply {
  return {
    payload: buildMetaButtonsPayload({ to, body, buttons: list, header }),
    preview: body,
    messageType: "interactive",
  };
}

function text(to: string, body: string): BotReply {
  return { payload: buildMetaTextPayload({ to, body, previewUrl: true }), preview: body, messageType: "text" };
}

export function welcomeReply(to: string, name: string | null): BotReply {
  const hello = name ? `Namaste ${name.split(" ")[0].slice(0, 30)} 🙏` : "Namaste 🙏";
  return buttons(
    to,
    `${hello}\nDigiConnect Dukan mein aapka swagat hai. Main aapki kaise madad karun?`,
    MAIN_BUTTONS,
    "DigiConnect Dukan",
  );
}

export function menuReply(to: string): BotReply {
  return buttons(to, "Neeche se chuniye, ya apna sawaal likh kar bhejiye.");
}

export function servicesListReply(to: string, services: BotService[], siteUrl: string): BotReply {
  const rows = services.slice(0, 9).map((s) => ({
    id: `${SERVICE_REPLY_PREFIX}${s.slug}`,
    title: s.title,
    description: [s.priceLabel, s.shortDescription].filter(Boolean).join(" · "),
  }));
  rows.push({ id: REPLY_IDS.human, title: "Kuch aur chahiye", description: "Hamari team se baat karein" });
  const body = `Hamari popular services neeche hain. Saari services: ${siteUrl}/services`;
  return {
    payload: buildMetaListPayload({ to, body, buttonText: "Service chuniye", sections: [{ title: "Services", rows }] }),
    preview: body,
    messageType: "interactive",
  };
}

export function serviceDetailReply(to: string, service: BotService, siteUrl: string): BotReply {
  const lines = [`*${service.title}*`];
  if (service.shortDescription) lines.push(service.shortDescription);
  if (service.priceLabel) lines.push(`Fees: ${service.priceLabel}`);
  if (service.documents.length) {
    lines.push("", "Zaroori documents:", ...service.documents.slice(0, 6).map((d) => `• ${d}`));
  }
  lines.push("", `Online apply karein: ${siteUrl}/services/${service.slug}`);
  return buttons(to, lines.join("\n").slice(0, 1024), [
    { id: REPLY_IDS.human, title: "Team se baat" },
    { id: REPLY_IDS.services, title: "Aur services" },
  ]);
}

export type BotApplication = { serviceName: string; statusLabel: string; updatedAt: string | null };

export function applicationStatusReply(to: string, apps: BotApplication[], siteUrl: string): BotReply {
  if (!apps.length) {
    return buttons(
      to,
      "Is WhatsApp number se koi application nahi mili. Agar aapne doosre number se apply kiya hai, to hamari team se baat karein.",
      [
        { id: REPLY_IDS.human, title: "Team se baat" },
        { id: REPLY_IDS.services, title: "Services dekhein" },
      ],
    );
  }
  const lines = ["Aapki recent applications:"];
  for (const app of apps.slice(0, 3)) lines.push(`• ${app.serviceName}: *${app.statusLabel}*`);
  lines.push("", `Poori details: ${siteUrl}/customer`);
  return buttons(to, lines.join("\n"), [
    { id: REPLY_IDS.human, title: "Team se baat" },
    { id: REPLY_IDS.menu, title: "Main menu" },
  ]);
}

export function handoverReply(to: string, reason: "requested" | "complaint" | "not_understood" | "ai_unsure"): BotReply {
  const body =
    reason === "complaint"
      ? "Hume afsos hai ki aapko pareshani hui. Aapka message hamari team ko de diya gaya hai — ek team member jaldi aapse baat karega."
      : "Theek hai 🙏 Aapki chat hamari team ko de di gayi hai. Ek team member jaldi reply karega (Mon–Sat, 10am–7pm).";
  return text(to, body);
}

export function thanksReply(to: string): BotReply {
  return text(to, "Aapka shukriya 🙏 Kuch aur chahiye to 'Hi' likh kar bhejiye.");
}

export function fallbackReply(to: string): BotReply {
  return buttons(to, "Maaf kijiye, main samajh nahi paaya. Neeche se chuniye, ya hamari team se baat karein.");
}

export function aiTextReply(to: string, body: string): BotReply {
  return text(to, body);
}
