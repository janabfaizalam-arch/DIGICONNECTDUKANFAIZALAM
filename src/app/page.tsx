import type { Metadata } from "next";

import { HomepageHero, HomepageTrustChips } from "@/components/homepage/homepage-hero";
import { QuickActions } from "@/components/homepage/quick-actions";
import { TrendingNow } from "@/components/homepage/trending-now";
import { CreditCardSpotlight } from "@/components/homepage/credit-card-spotlight";
import { QuickServiceGrid } from "@/components/homepage/quick-service-grid";
import { FeaturedServices } from "@/components/homepage/featured-services";
import { HowItWorks } from "@/components/homepage/how-it-works";
import { ApplicationTrackingCta } from "@/components/homepage/application-tracking-cta";
import { RecentSuccessStories } from "@/components/homepage/recent-success-stories";
import { RewardCenter } from "@/components/homepage/reward-center";
import { TrustStrip } from "@/components/homepage/trust-strip";
import { GoogleReviews } from "@/components/homepage/google-reviews";
import { VideoTestimonials } from "@/components/homepage/video-testimonials";
import { ReelsRail } from "@/components/homepage/reels-rail";
import { GovernmentSchemesHub } from "@/components/homepage/government-schemes-hub";
import { KnowledgeCenter } from "@/components/homepage/knowledge-center";
import { FaqAccordion } from "@/components/homepage/faq-accordion";
import { BecomeDigiPartner } from "@/components/homepage/become-digi-partner";
import { SupportCenter } from "@/components/homepage/support-center";
import { AboutRnos } from "@/components/homepage/about-rnos";
import { PortfolioShowcase } from "@/components/homepage/portfolio-showcase";
import { DigitalPlansShowcase } from "@/components/homepage/digital-plans-showcase";

import { MotionRoot, Reveal } from "@/components/homepage/motion";
import { HomepageContactActions } from "@/components/homepage-contact-actions";
import { MarketingFooter } from "@/components/marketing-footer";
import { HomepagePreviewBridge } from "@/components/homepage/preview-bridge";
import { getHomepageLayout } from "@/lib/homepage/layout-data";
import type { HomepageSectionId } from "@/lib/homepage/sections";
import { buildFaqJsonLd, getHomepageFaqs } from "@/lib/homepage/faqs";
import { buildReelsJsonLd, getHomepageReels } from "@/lib/homepage/reels";
import { getCachedFooterSocialLinks, getCachedHomepageFaqs, getCachedHomepageReels, getCachedHomepageSlides, getCachedHomepageTestimonials, getCachedPublicServices } from "@/lib/homepage/cached";
import { CANONICAL_SITE_URL } from "@/lib/site-url";

const siteUrl = CANONICAL_SITE_URL;

export const metadata: Metadata = {
  title: "DigiConnect Dukan | Digital Assistance by RNOS India Pvt Ltd",
  description:
    "DigiConnect Dukan by RNOS India Private Limited — private digital assistance for GST, ITR, passport, driving licence, vehicle insurance, PVC cards, and selected government scheme filings. Secure payments, wallet rewards, and application tracking.",
  keywords: [
    "DigiConnect Dukan",
    "RNOS India Pvt Ltd",
    "GST registration assistance",
    "ITR filing support",
    "Passport application help",
    "Driving licence online support",
    "PVC smart card printing",
    "Vehicle insurance assistance",
    "Government scheme documentation support",
    "Digital wallet rewards India",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "DigiConnect Dukan | Digital Assistance by RNOS India Pvt Ltd",
    description:
      "Private digital assistance for tax, business, identity, insurance, and selected government scheme filings across India.",
    type: "website",
    url: siteUrl,
  },
  twitter: {
    card: "summary_large_image",
    title: "DigiConnect Dukan | RNOS India Pvt Ltd",
    description:
      "Private digital assistance for GST, ITR, passport, insurance, PVC cards, and more — with secure payments and tracking.",
  },
};

export const dynamic = "force-dynamic";

/**
 * The bands that render without a scroll reveal.
 *
 * These sit within the first screen or two on a phone, where fading in on
 * first paint is something the visitor waits for rather than a flourish. They
 * are named by id, so moving one further down the page in the editor keeps
 * this correct — the set is about position on screen, not about the band.
 */
const EAGER_BANDS = new Set<HomepageSectionId>(["quick_actions", "trust_chips", "reels", "trending"]);

export default async function Home({
  searchParams,
}: {
  searchParams?: Promise<{ preview?: string }>;
}) {
  const isPreview = Boolean((await searchParams)?.preview);
  const [publicServices, slides, faqs, testimonials, reels, socialLinks, layout] = await Promise.all([
    getCachedPublicServices(),
    getCachedHomepageSlides(),
    getCachedHomepageFaqs(),
    getCachedHomepageTestimonials(),
    getCachedHomepageReels(),
    getCachedFooterSocialLinks(),
    getHomepageLayout(),
  ]);

  // The hero uses the first few; the loader caches the whole short list.
  const heroSlides = slides.slice(0, 5);

  const searchCatalog = publicServices.map((s) => ({
    slug: s.slug,
    title: s.title,
    shortDescription: s.shortDescription,
    priceLabel: s.priceLabel,
    category: s.category,
    amount: s.amount,
  }));

  /*
    The Organization entity is published once, site-wide, from the root
    layout. A second copy here named the company differently and made the two
    contradict each other.
  */
  const websiteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "DigiConnect Dukan",
    url: siteUrl,
  };

  // Null until real content exists — an empty FAQPage is worse than none.
  const faqJsonLd = buildFaqJsonLd(faqs);
  /*
    No AggregateRating. Ratings collected on our own site and attached to our
    own Organization are "self-serving reviews" under Google's review-snippet
    rules — ineligible, and liable to be read as manipulative. Testimonials are
    still shown on the page itself, where a reader can see what they are.
  */
  // Reels have no per-row publish date, so the page render date stands in.
  const reelsJsonLd = buildReelsJsonLd(reels, new Date().toISOString());

  /*
    Every band the homepage can draw, keyed by the id the arrangement stores.

    A map rather than a switch so the render is a lookup: what is on the page
    and in what order is data, and this is only what each id means.
  */
  const HOMEPAGE_BANDS: Partial<Record<HomepageSectionId, React.ReactNode>> = {
    quick_actions: <QuickActions />,
    trust_chips: <HomepageTrustChips />,
    reels: <ReelsRail reels={reels} />,
    trending: <TrendingNow />,
    credit_cards: <CreditCardSpotlight />,
    quick_services: <QuickServiceGrid />,
    featured_services: <FeaturedServices />,
    how_it_works: <HowItWorks />,
    trust_strip: <TrustStrip />,
    track_application: <ApplicationTrackingCta />,
    rewards: <RewardCenter />,
    success_stories: <RecentSuccessStories />,
    google_reviews: <GoogleReviews />,
    video_testimonials: <VideoTestimonials testimonials={testimonials} />,
    schemes: <GovernmentSchemesHub />,
    knowledge: <KnowledgeCenter />,
    faq: <FaqAccordion items={faqs.map((f) => ({ question: f.question, answer: f.answer }))} />,
    become_partner: <BecomeDigiPartner />,
    support: <SupportCenter />,
    portfolio: <PortfolioShowcase />,
    digital_plans: <DigitalPlansShowcase />,
    about: <AboutRnos />,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }} />
      {faqJsonLd ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      ) : null}
      {reelsJsonLd ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(reelsJsonLd) }} />
      ) : null}

      <MotionRoot>
        <main id="main-content" className="homepage-mobile-shell home-option3 bg-[var(--dc-sky-soft)] md:pb-10">
          {/* Above the fold — no scroll reveal here. A section that fades in on
              first paint is a section the user waits for. */}
          {/*
            The page, in the order the shop saved.

            These were twenty-two components written out in a fixed order, so
            changing what appeared — or what came first — was a code edit and a
            deploy. The arrangement lives in `homepage_sections` now and this
            renders whatever it says, skipping the bands switched off.

            The hero is outside the map: it is above the fold and pinned, and a
            reveal on first paint is a section the visitor waits for.
          */}
          <div data-band="hero">
            <HomepageHero catalog={searchCatalog} slides={heroSlides} />
          </div>

          {layout
            .filter((section) => section.enabled && section.id !== "hero")
            .map(({ id }) => {
              const band = HOMEPAGE_BANDS[id];
              if (!band) return null;
              // The first bands are on screen immediately; revealing them
              // costs a paint rather than saving one.
              // Tagged so the Homepage Studio can scroll its preview here.
              return (
                <div key={id} data-band={id}>
                  {EAGER_BANDS.has(id) ? band : <Reveal>{band}</Reveal>}
                </div>
              );
            })}
        </main>
      </MotionRoot>

      {isPreview ? <HomepagePreviewBridge /> : null}

      <MarketingFooter variant="homepage" socialLinks={socialLinks} />
      <HomepageContactActions />
    </>
  );
}
