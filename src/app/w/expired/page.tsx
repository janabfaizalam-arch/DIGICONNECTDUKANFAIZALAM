import type { Metadata } from "next";
import Link from "next/link";
import { Clock3, MessageCircle } from "lucide-react";

import { buildWhatsAppUrl } from "@/lib/whatsapp";

export const metadata: Metadata = {
  title: "Link expired | DigiConnect Dukan",
  robots: { index: false, follow: false },
};

export default function JourneyLinkExpiredPage() {
  return (
    <main className="dc-journey-shell grid min-h-[100svh] place-items-center px-5 py-12">
      <section className="dc-journey-card w-full max-w-md text-center" aria-labelledby="expired-title">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[var(--dc-orange-soft)] text-[var(--dc-flame-deep)]">
          <Clock3 aria-hidden="true" className="size-7" />
        </span>
        <h1 id="expired-title" className="mt-5 text-[1.6rem] font-extrabold tracking-[-0.025em] text-[var(--dc-ink)]">
          Ye link ab kaam nahi karta
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[var(--dc-muted)]">
          Link expire ho gaya ya pehle hi use ho chuka hai. WhatsApp par <strong>link</strong> likhiye — hum turant naya
          link bhej denge.
        </p>
        <div className="mt-7 flex flex-col gap-3">
          <a
            href={buildWhatsAppUrl("link")}
            className="dc-journey-cta inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 font-bold text-white"
          >
            <MessageCircle aria-hidden="true" className="size-5" /> WhatsApp par naya link
          </a>
          <Link
            href="/customer/login"
            className="inline-flex min-h-12 items-center justify-center rounded-full border border-black/10 px-6 font-bold text-[var(--dc-ink)]"
          >
            Sign in karein
          </Link>
        </div>
      </section>
    </main>
  );
}
