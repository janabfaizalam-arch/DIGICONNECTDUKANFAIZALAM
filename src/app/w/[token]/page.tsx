import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { JourneyWelcome } from "@/components/whatsapp-journey/journey-welcome";
import { peekJourneyLink } from "@/lib/whatsapp/journey";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your application | DigiConnect Dukan",
  // A personal link: never index it, and never send its path to another site.
  // ("no-referrer" made browsers post our own form with Origin: null.)
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

/**
 * A customer's personal WhatsApp application link.
 *
 * Shows who it is for and what happens next, then continues (by POST) to
 * /api/whatsapp-journey/open, which signs them in and opens /apply. Looking
 * the link up here does not use it, so a link preview cannot spend it.
 */
export default async function WhatsAppJourneyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await peekJourneyLink(token);
  if (!row) redirect("/w/expired");

  return (
    <JourneyWelcome
      token={token}
      firstName={(row.customer_name.split(" ")[0] ?? "").slice(0, 30)}
      serviceTitle={row.service_title}
      lang={row.language}
    />
  );
}
