import type { Metadata } from "next";

import { CmKamalPage } from "@/components/services/cm-kamal/cm-kamal-page";
import {
  CM_KAMAL_KEYWORDS,
  CM_KAMAL_PATH,
  CM_KAMAL_SEO_DESCRIPTION,
  CM_KAMAL_SEO_TITLE,
} from "@/lib/cm-kamal/content";

/**
 * /services/cm-kamal-yojana
 *
 * A dedicated route, like CM YUVA and Labour Card. Until now this slug fell
 * through to the generic service template — a title, a price and the row's
 * short copy — for the scheme most people in UP are searching this week.
 *
 * Revalidated rather than rendered per request: the only live value is the fee
 * from the service row, and a cached page is the fastest page a phone can get.
 */
export const revalidate = 600;

export const metadata: Metadata = {
  title: { absolute: CM_KAMAL_SEO_TITLE },
  description: CM_KAMAL_SEO_DESCRIPTION,
  keywords: CM_KAMAL_KEYWORDS,
  alternates: {
    canonical: CM_KAMAL_PATH,
    languages: { "hi-IN": CM_KAMAL_PATH },
  },
  openGraph: {
    title: "CM KAMAL Yojana UP 2026 — ₹20,000 सहायता, पात्रता और आवेदन",
    description:
      "मुख्यमंत्री कर्मशील आत्मनिर्भर महिला लाभ योजना: दो किस्तों में ₹20,000, ₹10 लाख तक ब्याज-मुक्त लोन, पात्रता और आवेदन का तरीक़ा।",
    url: CM_KAMAL_PATH,
    type: "article",
    locale: "hi_IN",
    siteName: "DigiConnect Dukan",
  },
  twitter: {
    card: "summary_large_image",
    title: "CM KAMAL Yojana UP 2026 — पूरी जानकारी",
    description: "₹20,000 सहायता, ₹10 लाख तक ब्याज-मुक्त लोन, पात्रता और आवेदन।",
  },
  robots: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
};

export default function Page() {
  return <CmKamalPage />;
}
