import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { Poppins } from "next/font/google";
import Link from "next/link";
import {
  BadgeIndianRupee,
  Ban,
  CreditCard,
  FileCheck2,
  Fingerprint,
  Heart,
  IdCard,
  Landmark,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  Tags,
  UserCheck,
  Users,
} from "lucide-react";

import { MarketingFooter } from "@/components/marketing-footer";
import { WhatsAppIcon } from "@/components/services/shell";
import {
  KAMAL_DISCLAIMER,
  KAMAL_FAQS,
  KAMAL_PAGE_PATH,
  KAMAL_TEAM,
  KAMAL_WHATSAPP_DISPLAY,
  KAMAL_WHATSAPP_URL,
} from "@/components/kamal/content";
import { CountUp, Reveal, TickList } from "@/components/kamal/motion";
import { ChatBubbles, PhoneFrame } from "@/components/kamal/phone-mockup";
import { business } from "@/lib/compliance/config";
import { getCachedFooterSocialLinks } from "@/lib/homepage/cached";

/*
  Headings on this page are Hindi set in Poppins, whose Devanagari cut the
  site layout does not preload (it only asks for Latin). Left to load on
  demand, it arrived late on slow 4G and the hero heading repainted with it,
  which is what Lighthouse measured as the LCP. This route-level instance
  preloads the Devanagari subset here only; every other page is unchanged.
*/
const kamalHeading = Poppins({
  subsets: ["latin", "devanagari"],
  weight: ["600", "700"],
  display: "swap",
  variable: "--font-kamal-heading",
});

/* Below-the-fold motion is split into its own chunks. */
const StepStory = dynamic(() => import("@/components/kamal/step-story").then((mod) => mod.StepStory));
const KamalStickyBar = dynamic(() => import("@/components/kamal/sticky-bar").then((mod) => mod.KamalStickyBar));

const SITE_URL = "https://www.rnos.in";
const PAGE_URL = `${SITE_URL}${KAMAL_PAGE_PATH}`;

const TITLE = "CM KAMAL योजना फ़ॉर्म FREE में भरें | उत्तर प्रदेश महिलाएँ | DigiConnect Dukan";
const DESCRIPTION =
  "CM KAMAL योजना (कमल योजना) का फ़ॉर्म WhatsApp पर बिल्कुल FREE भरवाइए। UP की 18–60 साल की महिलाएँ। योजना के अनुसार ₹20,000 DBT से। ट्रेंड टीम मदद करेगी।";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "CM KAMAL योजना",
    "कमल योजना फ़ॉर्म",
    "CM Kamal Yojana form",
    "UP महिला ₹20000 योजना",
    "कमल योजना आवेदन",
    "Kamal Yojana apply online",
  ],
  alternates: {
    canonical: PAGE_URL,
    languages: { "hi-IN": PAGE_URL },
  },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: PAGE_URL,
    type: "website",
    locale: "hi_IN",
    siteName: "DigiConnect Dukan",
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
  },
};

/* ───────────────────────────── JSON-LD ───────────────────────────── */

function buildSchemas() {
  const orgId = `${SITE_URL}/#organization`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: KAMAL_FAQS.map((faq) => ({
        "@type": "Question",
        name: faq.q,
        acceptedAnswer: { "@type": "Answer", text: faq.a },
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "Service",
      name: "CM KAMAL योजना फ़ॉर्म भरने की सेवा",
      serviceType: "Government scheme form filling assistance",
      url: PAGE_URL,
      inLanguage: "hi-IN",
      provider: { "@id": orgId },
      areaServed: { "@type": "State", name: "Uttar Pradesh" },
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "INR",
        description: "फ़ॉर्म भरना FREE। EPIC वेरिफ़िकेशन (₹5) और DBT खाता चेक (₹20) वैकल्पिक।",
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
        { "@type": "ListItem", position: 2, name: "Services", item: `${SITE_URL}/services` },
        { "@type": "ListItem", position: 3, name: "CM KAMAL योजना", item: PAGE_URL },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": orgId,
      name: `${business.legalEntity} / ${business.brand}`,
      legalName: business.legalEntity,
      url: SITE_URL,
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "customer support",
        telephone: "+91-7571062710",
        url: KAMAL_WHATSAPP_URL,
        areaServed: "IN",
        availableLanguage: ["hi", "en"],
      },
    },
  ];
}

/** JSON is safe in a script tag only once `<` is escaped. */
function jsonLd(data: unknown) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/* ───────────────────────────── Pieces ───────────────────────────── */

function WhatsAppButton({ large = false, className = "" }: { large?: boolean; className?: string }) {
  return (
    <a
      href={KAMAL_WHATSAPP_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`kamal-wa-btn inline-flex items-center justify-center gap-3 rounded-2xl font-bold text-white ${
        large ? "min-h-[60px] px-8 text-lg sm:text-xl" : "min-h-[56px] px-7 text-[17px] sm:text-lg"
      } ${className}`}
    >
      <WhatsAppIcon className={large ? "h-6 w-6" : "h-5 w-5"} />
      WhatsApp पर फ़ॉर्म भरें
    </a>
  );
}

function SectionHeading({ id, title, english, kicker }: { id: string; title: string; english: string; kicker?: string }) {
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center sm:mb-14">
      {kicker ? (
        <p className="mb-3 text-sm font-bold uppercase tracking-[0.14em] text-[var(--dc-flame-deep)]">{kicker}</p>
      ) : null}
      <h2 id={id} className="text-[1.7rem] font-bold text-[var(--dc-ink)] sm:text-4xl">
        {title}
      </h2>
      <p className="mt-2 text-base text-slate-600" lang="en">
        {english}
      </p>
    </div>
  );
}

function Disclaimer({ className = "" }: { className?: string }) {
  return <p className={`text-sm leading-relaxed text-slate-600 ${className}`}>{KAMAL_DISCLAIMER}</p>;
}

const KEEP_READY = [
  { icon: Fingerprint, label: "आधार नंबर" },
  { icon: Smartphone, label: "आधार से जुड़ा चालू मोबाइल" },
  { icon: IdCard, label: "EPIC (वोटर ID) नंबर" },
  { icon: MapPin, label: "पिन कोड" },
  { icon: Landmark, label: "पूरा पता" },
  { icon: Heart, label: "वैवाहिक स्थिति" },
  { icon: Tags, label: "श्रेणी (Category)" },
];

/* ───────────────────────────── Page ───────────────────────────── */

export default async function CmKamalYojanaPage() {
  const socialLinks = await getCachedFooterSocialLinks();

  return (
    <>
      <main
        id="main-content"
        lang="hi"
        className={`lc-hi kamal-page ${kamalHeading.variable} overflow-x-clip bg-white text-[17px] text-[var(--dc-ink)] md:text-lg`}
      >
        {/* 1. Hero */}
        <section id="kamal-hero" aria-labelledby="kamal-hero-title" className="kamal-hero-wash relative">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-20 sm:pt-24 lg:grid-cols-[1.1fr_0.9fr] lg:gap-8 lg:pb-24 lg:pt-20">
            <div>
              <nav aria-label="Breadcrumb" className="mb-6 text-sm text-slate-600">
                <Link href="/" className="hover:text-[var(--dc-blue-bright)]">
                  Home
                </Link>
                <span aria-hidden="true"> / </span>
                <Link href="/services" className="hover:text-[var(--dc-blue-bright)]">
                  Services
                </Link>
                <span aria-hidden="true"> / </span>
                <span aria-current="page">CM KAMAL योजना</span>
              </nav>

              <h1 id="kamal-hero-title" className="text-[2.15rem] font-bold leading-[1.25] sm:text-5xl lg:text-[3.4rem]">
                CM KAMAL योजना —{" "}
                <span className="text-[var(--dc-blue-bright)]">फ़ॉर्म भरवाइए बिल्कुल</span>{" "}
                <span className="text-[var(--dc-flame)]">FREE</span>
              </h1>
              <p className="mt-4 text-xl font-semibold text-slate-700 sm:text-2xl">
                उत्तर प्रदेश की 18–60 साल की महिलाओं के लिए
              </p>
              <p className="mt-2 text-base text-slate-600" lang="en">
                CM Kamal Yojana form, filled free on WhatsApp by our trained team.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <WhatsAppButton />
                <a
                  href="#kamal-how"
                  className="inline-flex min-h-[56px] items-center justify-center rounded-2xl px-6 text-[17px] font-semibold text-[var(--dc-blue-mid)] ring-1 ring-slate-200 transition-colors hover:bg-[var(--dc-blue-soft)]"
                >
                  कैसे होता है?
                </a>
              </div>

              <ul className="mt-7 flex flex-wrap gap-2.5" aria-label="खास बातें">
                {["FREE फ़ॉर्म", "WhatsApp पर", "ट्रेंड टीम कॉल करेगी"].map((chip) => (
                  <li
                    key={chip}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-4 py-2 text-[15px] font-semibold text-slate-700 ring-1 ring-slate-200"
                  >
                    <FileCheck2 className="h-4 w-4 text-[var(--dc-flame)]" aria-hidden="true" />
                    {chip}
                  </li>
                ))}
              </ul>

              <Disclaimer className="mt-8 max-w-xl rounded-2xl bg-white/70 p-4 ring-1 ring-slate-200" />
            </div>

            <div aria-hidden="true" className="flex justify-center">
              {/* CSS-only tilt + float (globals.css): the hero ships no client JS. */}
              <div className="kamal-hero-stage">
                <div className="kamal-hero-tilt">
                  <div className="kamal-hero-float">
                    <PhoneFrame>
                      <ChatBubbles
                        lines={[
                          { from: "user", text: "CM Kamal Yojna form bharna hai" },
                          { from: "bot", text: "नमस्ते 🙏 आपका फ़ॉर्म FREE भरा जाएगा।" },
                          { from: "bot", text: "आवेदक महिला का पूरा नाम लिखें" },
                        ]}
                      />
                    </PhoneFrame>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. What you get */}
        <section aria-labelledby="kamal-get" className="px-5 py-20 sm:py-28">
          <div className="mx-auto max-w-6xl">
            <SectionHeading id="kamal-get" title="आपको क्या मिलेगा" english="What you get" />
            <div className="grid gap-5 md:grid-cols-3">
              <Reveal className="h-full">
                <article className="kamal-card h-full">
                  <BadgeIndianRupee className="h-9 w-9 text-[var(--dc-flame)]" aria-hidden="true" />
                  <h3 className="mt-5 text-3xl font-bold sm:text-4xl">
                    <CountUp to={20000} prefix="₹" />
                  </h3>
                  <p className="mt-2 text-slate-700">
                    योजना के अनुसार ₹20,000 (दो किस्तों में, ₹10,000 + ₹10,000) DBT से। अंतिम फ़ैसला सरकार का।
                  </p>
                </article>
              </Reveal>
              <Reveal delay={0.1} className="h-full">
                <article className="kamal-card h-full">
                  <UserCheck className="h-9 w-9 text-[var(--dc-blue-bright)]" aria-hidden="true" />
                  <h3 className="mt-5 text-3xl font-bold sm:text-4xl">
                    <span className="lc-figure">₹0</span> <span className="text-xl font-semibold">फ़ीस</span>
                  </h3>
                  <p className="mt-2 text-slate-700">हमारी ट्रेंड टीम आपका फ़ॉर्म भरेगी — फ़ॉर्म भरना बिल्कुल FREE।</p>
                </article>
              </Reveal>
              <Reveal delay={0.2} className="h-full">
                <article className="kamal-card h-full">
                  <MessageCircle className="h-9 w-9 text-[#0f7a3d]" aria-hidden="true" />
                  <h3 className="mt-5 text-3xl font-bold sm:text-4xl">
                    <CountUp to={4} /> <span className="text-xl font-semibold">आसान कदम</span>
                  </h3>
                  <p className="mt-2 text-slate-700">सब कुछ WhatsApp पर — फ़ॉर्म की रसीद और स्थिति की जानकारी भी वहीं।</p>
                </article>
              </Reveal>
            </div>
          </div>
        </section>

        {/* 3. Who can apply */}
        <section aria-labelledby="kamal-who" className="kamal-soft-wash px-5 py-20 sm:py-28">
          <div className="mx-auto max-w-3xl">
            <SectionHeading id="kamal-who" title="कौन आवेदन कर सकती है?" english="Who can apply" />
            <TickList
              items={[
                "महिला, उम्र 18 से 60 साल",
                "उत्तर प्रदेश की स्थायी निवासी, वोटर लिस्ट में नाम",
                "महिला के अपने नाम पर बैंक खाता, आधार से जुड़ा (DBT)",
              ]}
            />
          </div>
        </section>

        {/* 4. Keep these ready */}
        <section aria-labelledby="kamal-ready" className="px-5 py-20 sm:py-28">
          <div className="mx-auto max-w-5xl">
            <SectionHeading id="kamal-ready" title="ये जानकारी तैयार रखें" english="Keep these ready" />
            <ul className="flex flex-wrap justify-center gap-3 sm:gap-4">
              {KEEP_READY.map(({ icon: Icon, label }) => (
                <li key={label} className="kamal-pop kamal-card flex w-[calc(50%-0.375rem)] flex-col items-center p-5 text-center sm:w-[calc(33.333%-0.7rem)] sm:p-6 lg:w-[calc(25%-0.75rem)]">
                  <span className="kamal-pop-icon flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--dc-blue-soft)] text-[var(--dc-blue-bright)]">
                    <Icon className="h-7 w-7" aria-hidden="true" />
                  </span>
                  <span className="mt-4 text-[17px] font-semibold">{label}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 5. How it works */}
        <section id="kamal-how" aria-labelledby="kamal-how-title" className="kamal-soft-wash scroll-mt-24 px-5 py-20 sm:py-28">
          <div className="mx-auto max-w-6xl">
            <SectionHeading id="kamal-how-title" title="कैसे होता है? सिर्फ़ 4 कदम" english="How it works — 4 simple steps" />
            <StepStory />
          </div>
        </section>

        {/* 6. Optional checks */}
        <section aria-labelledby="kamal-optional" className="px-5 py-20 sm:py-28">
          <div className="mx-auto max-w-4xl">
            <SectionHeading
              id="kamal-optional"
              title="वैकल्पिक जाँच"
              english="Optional checks — saying no never stops your form"
            />
            <div className="grid gap-5 sm:grid-cols-2">
              {[
                {
                  icon: IdCard,
                  title: "EPIC वेरिफ़िकेशन",
                  price: "₹5",
                  body: "पक्का करता है कि आपका नाम वोटर लिस्ट में चालू है।",
                },
                {
                  icon: CreditCard,
                  title: "DBT खाता चेक",
                  price: "₹20",
                  body: "पक्का करता है कि पैसा आपके खाते तक पहुँच सकता है।",
                },
              ].map(({ icon: Icon, title, price, body }, index) => (
                <Reveal key={title} delay={index * 0.1} className="h-full">
                  <article className="kamal-card h-full">
                    <div className="flex items-start justify-between gap-3">
                      <Icon className="h-8 w-8 text-[var(--dc-blue-bright)]" aria-hidden="true" />
                      <span className="rounded-full bg-amber-50 px-3 py-1 text-sm font-bold text-amber-900 ring-1 ring-amber-200">
                        वैकल्पिक
                      </span>
                    </div>
                    <h3 className="mt-4 text-xl font-bold">
                      {title} <span className="lc-figure text-[var(--dc-flame-deep)]">{price}</span>
                    </h3>
                    <p className="mt-2 text-slate-700">{body}</p>
                  </article>
                </Reveal>
              ))}
            </div>
            <p className="mt-6 text-center font-semibold text-slate-700">
              मना करने पर भी आपका फ़ॉर्म <strong>FREE</strong> में भरा जाएगा।
            </p>
          </div>
        </section>

        {/* 7. Safety */}
        <section aria-labelledby="kamal-safety" className="px-5 pb-20 sm:pb-28">
          <div className="mx-auto max-w-4xl rounded-[2rem] bg-[var(--dc-blue-deep)] p-7 text-white sm:p-12">
            <div className="flex flex-col gap-8 sm:flex-row sm:items-start">
              <div aria-hidden="true" className="kamal-shield relative flex h-20 w-20 shrink-0 items-center justify-center">
                <span className="kamal-shield-ring absolute inset-0 rounded-full bg-white/15" />
                <span className="relative flex h-20 w-20 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/30">
                  <ShieldCheck className="h-10 w-10" />
                </span>
              </div>
              <div>
                <h2 id="kamal-safety" className="text-2xl font-bold sm:text-3xl">
                  आपकी सुरक्षा, हमारी ज़िम्मेदारी
                </h2>
                <p className="mt-1 text-base text-white/80" lang="en">
                  Stay safe
                </p>
                <ul className="mt-6 space-y-4 text-[17px] sm:text-lg">
                  <li className="flex gap-3">
                    <Ban className="mt-1 h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
                    हम कभी बैंक PIN, ATM PIN या पासवर्ड नहीं माँगते।
                  </li>
                  <li className="flex gap-3">
                    <Users className="mt-1 h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
                    <span>
                      OTP सिर्फ़ हमारी टीम के इन नंबरों को:{" "}
                      {KAMAL_TEAM.map((member, index) => (
                        <span key={member.phone}>
                          {member.name}{" "}
                          <a href={`tel:+91${member.phone}`} className="lc-figure font-bold underline underline-offset-4">
                            {member.phone}
                          </a>
                          {index < KAMAL_TEAM.length - 1 ? ", " : "।"}
                        </span>
                      ))}
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
                    कोई और पैसे माँगे तो न दें।
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* 8. FAQ — native <details>: keyboard operable, no JS */}
        <section aria-labelledby="kamal-faq" className="kamal-soft-wash px-5 py-20 sm:py-28">
          <div className="mx-auto max-w-3xl">
            <SectionHeading id="kamal-faq" title="अक्सर पूछे जाने वाले सवाल" english="CM Kamal Yojana — FAQ" />
            <div className="space-y-3">
              {KAMAL_FAQS.map((faq) => (
                <details key={faq.q} className="kamal-faq group rounded-2xl bg-white ring-1 ring-slate-200">
                  <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 text-[17px] font-semibold sm:text-lg">
                    <h3 className="font-semibold">{faq.q}</h3>
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--dc-blue-soft)] text-xl text-[var(--dc-blue-bright)] transition-transform duration-300 group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <p className="px-5 pb-5 text-slate-700">{faq.a}</p>
                </details>
              ))}
            </div>
            <p className="mt-8 text-center text-base text-slate-600">
              और सेवाएँ देखें:{" "}
              <Link href="/services" className="font-semibold text-[var(--dc-blue-bright)] underline underline-offset-4">
                सभी सेवाएँ
              </Link>{" "}
              ·{" "}
              <Link href="/become-dc-partner" className="font-semibold text-[var(--dc-blue-bright)] underline underline-offset-4">
                DC पार्टनर बनें
              </Link>
            </p>
          </div>
        </section>

        {/* 9. Final CTA */}
        <section id="kamal-final-cta" aria-labelledby="kamal-final" className="px-5 py-20 sm:py-24">
          <div className="kamal-cta-band mx-auto max-w-5xl rounded-[2rem] px-6 py-14 text-center sm:px-12 sm:py-20">
            <h2 id="kamal-final" className="text-[1.8rem] font-bold sm:text-4xl">
              आज ही कमल योजना फ़ॉर्म भरवाइए — FREE
            </h2>
            <p className="mt-2 text-base text-slate-700" lang="en">
              Kamal Yojana apply online — on WhatsApp
            </p>
            <div className="mt-8 flex justify-center">
              <WhatsAppButton large />
            </div>
            <p className="mt-8 text-sm font-semibold uppercase tracking-[0.14em] text-slate-600">WhatsApp नंबर</p>
            <p className="lc-figure mt-1 text-4xl font-black tracking-wide text-[var(--dc-blue-mid)] sm:text-5xl">
              {KAMAL_WHATSAPP_DISPLAY}
            </p>
            <Disclaimer className="mx-auto mt-8 max-w-xl" />
          </div>
        </section>
      </main>

      <MarketingFooter socialLinks={socialLinks} />
      <KamalStickyBar />

      {buildSchemas().map((schema, index) => (
        <script key={`kamal-schema-${index}`} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(schema) }} />
      ))}
    </>
  );
}
