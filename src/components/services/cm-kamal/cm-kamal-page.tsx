import type { Metadata } from "next";

import { MarketingFooter } from "@/components/marketing-footer";
import { HomepageContactActions } from "@/components/homepage-contact-actions";
import CmKamalClient from "@/components/services/cm-kamal/cm-kamal-client";
import { getCachedFooterSocialLinks } from "@/lib/homepage/cached";
import { getPublicServiceRowBySlug } from "@/lib/services";
import {
  CM_KAMAL_FULL_NAME,
  CM_KAMAL_SUPPORT_PHONE,
  COMPLIANCE_NOTE,
  FAQS,
} from "@/lib/cm-kamal/content";

const SITE_URL = "https://www.rnos.in";
const SLUG = "cm-kamal-yojana";
const PATH = `/services/${SLUG}`;

const TITLE = "CM KAMAL Yojana 2026 Apply Online – ₹20,000 for UP Women | DigiConnect Dukan";
const DESCRIPTION =
  "CM KAMAL Yojana UP 2026 (मुख्यमंत्री कमल योजना): ₹20,000 grant, interest-free business loan & free training for women. Check eligibility, documents, last date and get assisted online registration.";

/**
 * The fee is read from the service row. With no positive price on the row the
 * page shows no number at all rather than inventing one.
 */
async function loadService() {
  const row = await getPublicServiceRowBySlug(SLUG);
  const raw = Number(row?.offer_price ?? row?.sale_price ?? 0);
  return { row, price: raw > 0 ? raw : null };
}

export async function buildCmKamalMetadata(): Promise<Metadata> {
  const { row } = await loadService();
  const title = row?.seo_title || TITLE;
  const description = row?.seo_description || DESCRIPTION;

  return {
    title,
    description,
    keywords: [
      "CM KAMAL Yojana",
      "CM Kamal Yojana apply online",
      "cmkamal.up.gov.in",
      "कमल योजना",
      "मुख्यमंत्री कमल योजना",
      "CM Kamal Yojana last date",
      "CM Kamal Yojana eligibility",
      "CM Kamal Yojana documents",
      "UP mahila ₹20000 yojana",
      CM_KAMAL_FULL_NAME,
      "Karmasheel Atmanirbhar Mahila Labh Yojana",
      "UP women business loan scheme 2026",
    ],
    alternates: { canonical: PATH, languages: { "en-IN": PATH, "hi-IN": PATH } },
    robots: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
    openGraph: {
      title,
      description,
      type: "website",
      locale: "en_IN",
      url: PATH,
      siteName: "DigiConnect Dukan",
      images: [{ url: "/icon.png", width: 512, height: 512, alt: "CM KAMAL Yojana assistance — DigiConnect Dukan" }],
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** No aggregateRating: there are no real ratings to publish. */
function buildSchemas(price: number | null, title: string) {
  return [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      name: title,
      alternateName: ["CM KAMAL Yojana", CM_KAMAL_FULL_NAME, "मुख्यमंत्री कमल योजना"],
      description: DESCRIPTION,
      serviceType: "Government scheme application assistance",
      areaServed: { "@type": "State", name: "Uttar Pradesh" },
      audience: { "@type": "PeopleAudience", suggestedGender: "female", suggestedMinAge: 18, suggestedMaxAge: 60 },
      provider: {
        "@type": "Organization",
        name: "DigiConnect Dukan",
        legalName: "RNOS India Pvt Ltd",
        url: SITE_URL,
        telephone: CM_KAMAL_SUPPORT_PHONE,
      },
      termsOfService: COMPLIANCE_NOTE,
      ...(price
        ? { offers: { "@type": "Offer", price, priceCurrency: "INR", availability: "https://schema.org/InStock", url: `${SITE_URL}${PATH}` } }
        : {}),
    },
    {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: "How to apply for CM KAMAL Yojana online",
      step: [
        "Open cmkamal.up.gov.in and start a new application",
        "Enter Aadhaar and complete OTP eKYC",
        "Confirm family ID and voter details",
        "Fill address and choose your business sector",
        "Tick the declarations, verify mobile OTP and submit",
      ].map((text, i) => ({ "@type": "HowToStep", position: i + 1, name: text, text })),
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: FAQS.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Services", item: `${SITE_URL}/services` },
        { "@type": "ListItem", position: 3, name: "CM KAMAL Yojana", item: `${SITE_URL}${PATH}` },
      ],
    },
  ];
}

export async function CmKamalPage() {
  const [{ row, price }, socialLinks] = await Promise.all([loadService(), getCachedFooterSocialLinks()]);
  const title = row?.title || "CM KAMAL Yojana (UP) – Form Sahayata";

  return (
    <>
      <main id="main-content" className="homepage-mobile-shell home-option3 min-h-screen bg-white">
        <CmKamalClient slug={SLUG} price={price} />
      </main>

      <MarketingFooter socialLinks={socialLinks} />
      <HomepageContactActions desktopOnly />

      {buildSchemas(price, title).map((schema, index) => (
        <script
          key={`cm-kamal-schema-${index}`}
          type="application/ld+json"
          // JSON.stringify output with "<" escaped so no value can close the tag.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
        />
      ))}
    </>
  );
}
