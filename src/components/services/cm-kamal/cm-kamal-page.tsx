import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  GraduationCap,
  HandCoins,
  Landmark,
  MessageCircle,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  XCircle,
  type LucideIcon,
} from "lucide-react";

import { MarketingFooter } from "@/components/marketing-footer";
import { MotionRoot, Reveal, Stagger, StaggerItem } from "@/components/homepage/motion";
import {
  DrawnLine,
  KamalCountUp,
  KamalStickyBar,
  LotusScene,
  ScrollProgress,
  TiltCard,
} from "@/components/services/cm-kamal/motion-bits";
import { getCachedFooterSocialLinks } from "@/lib/homepage/cached";
import { getPublicServiceRowBySlug } from "@/lib/services";
import {
  CM_KAMAL_CHECKED_ON,
  CM_KAMAL_FALLBACK_PRICE,
  CM_KAMAL_FULL_NAME_EN,
  CM_KAMAL_FULL_NAME_HI,
  CM_KAMAL_OFFICIAL_PORTAL,
  CM_KAMAL_PATH,
  CM_KAMAL_SEO_DESCRIPTION,
  CM_KAMAL_SITE_URL,
  CM_KAMAL_SLUG,
  CM_KAMAL_SUPPORT_PHONE,
  CM_KAMAL_WHATSAPP_NUMBER,
  KAMAL_BENEFITS,
  KAMAL_COMMON_MISTAKES,
  KAMAL_ELIGIBLE,
  KAMAL_FAQS,
  KAMAL_FORM_NEEDS,
  KAMAL_HEADLINE_FIGURES,
  KAMAL_NOT_ELIGIBLE,
  KAMAL_OFFICIAL_STEPS,
  KAMAL_OFFLINE_CENTRES,
  KAMAL_OUR_STEPS,
  KAMAL_RELATED,
  KAMAL_SOURCES,
  KAMAL_VERIFICATION,
  KAMAL_WHAT_WE_DO,
  type KamalBenefit,
} from "@/lib/cm-kamal/content";

/**
 * /services/cm-kamal-yojana — the CM KAMAL Yojana guide and assistance page.
 *
 * A guide first, a service second: someone searching the scheme wants to know
 * what it gives and whether she qualifies before she is asked for a fee. Every
 * fact comes from `src/lib/cm-kamal/content.ts`, which names its sources.
 *
 * The fee is read from the service row (the same row the apply flow charges),
 * so the price on this page can never disagree with the checkout.
 */

async function loadPrice() {
  try {
    const row = await getPublicServiceRowBySlug(CM_KAMAL_SLUG);
    const raw = Number(row?.offer_price ?? row?.sale_price ?? row?.base_price ?? 0);
    return raw > 0 ? raw : CM_KAMAL_FALLBACK_PRICE;
  } catch {
    return CM_KAMAL_FALLBACK_PRICE;
  }
}

const APPLY_URL = `/apply/${CM_KAMAL_SLUG}`;
const WHATSAPP_URL = `https://wa.me/${CM_KAMAL_WHATSAPP_NUMBER}?text=${encodeURIComponent(
  "नमस्ते, मुझे CM KAMAL योजना का फ़ॉर्म भरवाना है। कृपया मदद करें।",
)}`;
const PHONE_URL = `tel:${CM_KAMAL_SUPPORT_PHONE}`;

export async function CmKamalPage() {
  const [price, socialLinks] = await Promise.all([loadPrice(), getCachedFooterSocialLinks()]);
  const priceText = `₹${price.toLocaleString("en-IN")}`;

  return (
    <>
      <MotionRoot>
        <ScrollProgress />
        <main
          id="main-content"
          lang="hi"
          className="lc-hi homepage-mobile-shell home-option3 dc-bottom-nav-clearance relative overflow-x-clip pb-16"
          style={{ background: "var(--ck-page)", color: "var(--ck-ink)" }}
        >
          <Hero priceText={priceText} />
          <SectionNav />

          <div className="relative mx-auto max-w-6xl space-y-14 px-4 py-10 sm:space-y-20 sm:px-6">
            <Backdrop />
            <Figures />
            <Overview />
            <Benefits />
            <Eligibility />
            <FormNeeds />
            <HowToApply />
            <OurHelp priceText={priceText} />
            <Mistakes />
            <Faqs />
            <FinalCta priceText={priceText} />
            <Related />
            <Sources />
            <Disclaimer />
          </div>

          <KamalStickyBar applyUrl={APPLY_URL} whatsappUrl={WHATSAPP_URL} price={price} />
          <Schema price={price} />
        </main>
      </MotionRoot>
      <MarketingFooter socialLinks={socialLinks} />
    </>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Shared pieces
   ───────────────────────────────────────────────────────────────────────── */

function Backdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-0 overflow-hidden">
      <div
        className="ck-drift absolute -left-32 top-40 h-[420px] w-[420px] rounded-full opacity-60 blur-3xl"
        style={{ background: "radial-gradient(circle, rgba(219,39,119,.14) 0%, rgba(219,39,119,0) 70%)" }}
      />
      <div
        className="ck-drift absolute -right-32 top-[1400px] h-[460px] w-[460px] rounded-full opacity-60 blur-3xl"
        style={{
          background: "radial-gradient(circle, rgba(245,158,11,.14) 0%, rgba(245,158,11,0) 70%)",
          animationDelay: "-6s",
        }}
      />
    </div>
  );
}

function SectionHead({
  id,
  icon: Icon,
  eyebrow,
  title,
  blurb,
}: {
  id?: string;
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  blurb?: string;
}) {
  return (
    <Reveal>
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white shadow-[0_10px_22px_-10px_rgba(190,24,93,0.8)]"
          style={{ background: "linear-gradient(145deg, var(--ck-lotus), var(--ck-plum-light))" }}
        >
          <Icon className="h-5 w-5" strokeWidth={2.2} />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-black uppercase tracking-[0.16em]" style={{ color: "var(--ck-lotus)" }}>
            {eyebrow}
          </p>
          <h2 id={id} className="text-[1.4rem] font-extrabold leading-tight sm:text-[1.9rem]">
            {title}
          </h2>
          {blurb ? (
            <p className="mt-1.5 max-w-2xl text-[14px] font-medium sm:text-[15px]" style={{ color: "var(--ck-muted)" }}>
              {blurb}
            </p>
          ) : null}
        </div>
      </div>
    </Reveal>
  );
}

function PrimaryButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-[52px] items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-bold text-white transition hover:-translate-y-px active:scale-[0.98]"
      style={{
        background: "linear-gradient(135deg, var(--ck-lotus), var(--ck-lotus-deep))",
        boxShadow: "0 14px 30px -12px rgba(219,39,119,0.9)",
      }}
    >
      {children}
    </Link>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Hero
   ───────────────────────────────────────────────────────────────────────── */

function Hero({ priceText }: { priceText: string }) {
  return (
    <header className="relative overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 110% at 8% -20%, #6b1d63 0%, #3b0f3f 45%, #2a0a2e 75%, #1d0720 100%)",
        }}
      />
      <div
        aria-hidden="true"
        className="ck-drift absolute -right-24 -top-24 h-80 w-80 rounded-full opacity-70"
        style={{ background: "radial-gradient(circle, rgba(245,158,11,.35) 0%, rgba(245,158,11,0) 70%)" }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: "radial-gradient(rgba(255,255,255,0.9) 1px, transparent 1px)",
          backgroundSize: "22px 22px",
        }}
      />

      <div className="relative mx-auto grid max-w-6xl items-center gap-6 px-4 pb-12 pt-8 sm:px-6 sm:pb-16 sm:pt-12 lg:grid-cols-[1.15fr_0.85fr]">
        <div>
          <nav aria-label="Breadcrumb" className="mb-3">
            <ol className="-my-2 flex flex-wrap items-center gap-1.5 text-[12px] font-bold text-white/65">
              <li>
                <Link href="/" className="inline-flex min-h-11 items-center py-2 transition hover:text-white">
                  होम
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li>
                <Link href="/services" className="inline-flex min-h-11 items-center py-2 transition hover:text-white">
                  सेवाएं
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li className="text-white">CM KAMAL योजना</li>
            </ol>
          </nav>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-[11.5px] font-bold tracking-wide text-white ring-1 ring-white/20 backdrop-blur">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            उत्तर प्रदेश · महिलाओं के लिए · 2026
          </span>

          <h1 className="mt-4 text-[2rem] font-extrabold text-white sm:text-[2.8rem] lg:text-[3.15rem]">
            CM KAMAL योजना{" "}
            <span className="ck-shine block sm:inline">₹20,000 सहायता + ₹10 लाख तक ब्याज-मुक्त लोन</span>
          </h1>
          <p className="mt-3 text-[13px] font-semibold text-white/70">
            {CM_KAMAL_FULL_NAME_HI} ({CM_KAMAL_FULL_NAME_EN})
          </p>
          <p className="mt-4 max-w-2xl text-[15px] font-medium text-white/85 sm:text-[17px]">
            पात्रता, ज़रूरी जानकारी और cmkamal.up.gov.in पर आवेदन का पूरा तरीक़ा — आसान हिंदी में। ख़ुद भरें, या
            DigiConnect Dukan से सही-सही भरवाएँ।
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <PrimaryButton href={APPLY_URL}>
              फ़ॉर्म भरवाएँ · {priceText}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </PrimaryButton>
            <a
              href="#eligibility"
              className="inline-flex h-[52px] items-center justify-center rounded-xl bg-white/10 px-6 text-[15px] font-bold text-white ring-1 ring-white/25 transition hover:bg-white/18"
            >
              पात्रता देखें
            </a>
          </div>

          <p className="mt-5 flex items-start gap-2 text-[12.5px] font-semibold text-white/70">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            सरकारी फ़ॉर्म मुफ़्त है। हमारा शुल्क सिर्फ़ फ़ॉर्म भरने की मदद का है — हम सरकारी एजेंसी नहीं हैं।
          </p>
        </div>

        <LotusScene className="mx-auto w-full max-w-[260px] sm:max-w-[400px] lg:max-w-[460px]" />
      </div>
    </header>
  );
}

function SectionNav() {
  const links = [
    { href: "#benefits", label: "लाभ" },
    { href: "#eligibility", label: "पात्रता" },
    { href: "#documents", label: "ज़रूरी जानकारी" },
    { href: "#apply", label: "आवेदन कैसे करें" },
    { href: "#help", label: "हमारी मदद" },
    { href: "#faq", label: "सवाल-जवाब" },
  ];
  return (
    <nav
      aria-label="इस पृष्ठ के भाग"
      className="relative border-b bg-white/90 backdrop-blur-xl"
      style={{ borderColor: "var(--ck-border)" }}
    >
      <ul className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 py-3 sm:px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {links.map((link) => (
          <li key={link.href}>
            <a
              href={link.href}
              className="inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-[13px] font-bold transition hover:-translate-y-px"
              style={{ borderColor: "var(--ck-border)", color: "var(--ck-plum-light)", background: "var(--ck-card)" }}
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Figures and overview
   ───────────────────────────────────────────────────────────────────────── */

function Figures() {
  return (
    <section aria-label="योजना एक नज़र में" className="relative">
      <Stagger as="ul" className="grid gap-3 sm:grid-cols-3">
        {KAMAL_HEADLINE_FIGURES.map((figure) => (
          <StaggerItem as="li" key={figure.label}>
            <TiltCard className="ck-card relative h-full overflow-hidden p-5">
              <div aria-hidden="true" className="ck-glare pointer-events-none absolute inset-0" />
              <p className="ck-pop text-[2rem] font-extrabold leading-none" style={{ color: "var(--ck-lotus-deep)" }}>
                <KamalCountUp
                  value={figure.value}
                  prefix={"prefix" in figure ? figure.prefix : ""}
                  suffix={"suffix" in figure ? figure.suffix : ""}
                />
              </p>
              <p className="mt-2 text-[15px] font-bold">{figure.label}</p>
              <p className="mt-0.5 text-[13px] font-medium" style={{ color: "var(--ck-muted)" }}>
                {figure.note}
              </p>
            </TiltCard>
          </StaggerItem>
        ))}
      </Stagger>
    </section>
  );
}

function Overview() {
  return (
    <section aria-labelledby="overview-title" className="relative">
      <SectionHead
        id="overview-title"
        icon={Landmark}
        eyebrow="योजना क्या है"
        title="CM KAMAL योजना — एक नज़र में"
      />
      <Reveal>
        <div className="ck-card mt-5 grid gap-5 p-5 sm:grid-cols-2 sm:p-7">
          <p className="text-[15px] font-medium">
            मुख्यमंत्री योगी आदित्यनाथ ने <strong>11 दिसंबर 2026</strong> को विधानसभा के शीतकालीन सत्र में{" "}
            <strong>{CM_KAMAL_FULL_NAME_HI}</strong> (CM KAMAL) की घोषणा की। इसका मक़सद है कि प्रदेश की महिलाएँ अपना
            काम शुरू करें या बढ़ाएँ और आर्थिक रूप से आत्मनिर्भर बनें।
          </p>
          <ul className="space-y-2.5 text-[14px] font-medium">
            {[
              "सहायता सीधे महिला के बैंक खाते में (DBT)",
              "सरकार के अनुसार लगभग 3 करोड़ महिलाओं तक पहुँचने का लक्ष्य",
              "आवेदन ऑनलाइन, आधार OTP से — cmkamal.up.gov.in",
              "जाँच ज़िला स्तर पर, मंज़ूरी ज़िलाधिकारी से",
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0" style={{ color: "var(--ck-emerald)" }} aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Benefits
   ───────────────────────────────────────────────────────────────────────── */

const BENEFIT_STYLE: Record<KamalBenefit["tone"], { icon: LucideIcon; color: string; soft: string; tag: string }> = {
  cash: { icon: HandCoins, color: "var(--ck-emerald)", soft: "var(--ck-emerald-soft)", tag: "सीधे खाते में" },
  loan: { icon: Banknote, color: "#b45309", soft: "var(--ck-saffron-soft)", tag: "बैंक लोन" },
  skill: { icon: GraduationCap, color: "var(--ck-lotus-deep)", soft: "var(--ck-lotus-soft)", tag: "प्रशिक्षण" },
};

function Benefits() {
  return (
    <section id="benefits" aria-labelledby="benefits-title" className="relative scroll-mt-24">
      <SectionHead
        id="benefits-title"
        icon={HandCoins}
        eyebrow="क्या मिलेगा"
        title="योजना के लाभ"
        blurb="नकद सहायता और लोन एक जैसा पैसा नहीं है — लोन लौटाना होता है। इसलिए हर लाभ का प्रकार अलग रंग में लिखा है।"
      />
      <Stagger as="ul" className="mt-6 grid gap-4 sm:grid-cols-2">
        {KAMAL_BENEFITS.map((benefit) => {
          const style = BENEFIT_STYLE[benefit.tone];
          const Icon = style.icon;
          return (
            <StaggerItem as="li" key={benefit.title}>
              <TiltCard className="ck-card relative h-full overflow-hidden p-5 sm:p-6">
                <div aria-hidden="true" className="ck-glare pointer-events-none absolute inset-0" />
                <div className="ck-pop flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl"
                    style={{ background: style.soft, color: style.color }}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <span
                    className="rounded-full px-2.5 py-1 text-[11px] font-black"
                    style={{ background: style.soft, color: style.color }}
                  >
                    {style.tag}
                  </span>
                </div>
                <h3 className="mt-4 text-[1.15rem] font-extrabold">{benefit.title}</h3>
                <p className="mt-1.5 text-[14px] font-medium" style={{ color: "var(--ck-muted)" }}>
                  {benefit.body}
                </p>
              </TiltCard>
            </StaggerItem>
          );
        })}
      </Stagger>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Eligibility
   ───────────────────────────────────────────────────────────────────────── */

function Eligibility() {
  return (
    <section id="eligibility" aria-labelledby="eligibility-title" className="relative scroll-mt-24">
      <SectionHead
        id="eligibility-title"
        icon={UserCheck}
        eyebrow="कौन आवेदन कर सकता है"
        title="पात्रता और अपात्रता"
        blurb="घोषणा और आवेदन फ़ॉर्म की शर्तों के अनुसार। अंतिम नियम सरकारी दिशानिर्देश के होंगे।"
      />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Reveal>
          <div className="ck-card h-full p-5 sm:p-6" style={{ borderTop: "4px solid var(--ck-emerald)" }}>
            <h3 className="flex items-center gap-2 text-[1.1rem] font-extrabold" style={{ color: "var(--ck-emerald)" }}>
              <BadgeCheck className="h-5 w-5" aria-hidden="true" /> पात्र
            </h3>
            <ul className="mt-3 space-y-3">
              {KAMAL_ELIGIBLE.map((line) => (
                <li key={line} className="flex items-start gap-2.5 text-[14px] font-medium">
                  <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0" style={{ color: "var(--ck-emerald)" }} aria-hidden="true" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
        <Reveal delay={0.08}>
          <div className="ck-card h-full p-5 sm:p-6" style={{ borderTop: "4px solid var(--ck-red)" }}>
            <h3 className="flex items-center gap-2 text-[1.1rem] font-extrabold" style={{ color: "var(--ck-red)" }}>
              <XCircle className="h-5 w-5" aria-hidden="true" /> पात्र नहीं
            </h3>
            <ul className="mt-3 space-y-3">
              {KAMAL_NOT_ELIGIBLE.map((line) => (
                <li key={line} className="flex items-start gap-2.5 text-[14px] font-medium">
                  <XCircle className="mt-0.5 h-4.5 w-4.5 shrink-0" style={{ color: "var(--ck-red)" }} aria-hidden="true" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   What the form asks for
   ───────────────────────────────────────────────────────────────────────── */

function FormNeeds() {
  return (
    <section id="documents" aria-labelledby="documents-title" className="relative scroll-mt-24">
      <SectionHead
        id="documents-title"
        icon={FileText}
        eyebrow="पहले से तैयार रखें"
        title="आवेदन के लिए ज़रूरी जानकारी"
        blurb="ऑनलाइन फ़ॉर्म में दस्तावेज़ अपलोड नहीं माँगे गए हैं — ये नंबर और जानकारी हाथ में रखें।"
      />
      <Stagger as="ul" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {KAMAL_FORM_NEEDS.map((item, index) => (
          <StaggerItem as="li" key={item.title}>
            <div className="ck-card flex h-full gap-3.5 p-4.5">
              <span
                aria-hidden="true"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[14px] font-black text-white"
                style={{ background: "linear-gradient(145deg, var(--ck-plum-light), var(--ck-lotus))" }}
              >
                {index + 1}
              </span>
              <div>
                <h3 className="text-[15px] font-extrabold">{item.title}</h3>
                <p className="mt-0.5 text-[13.5px] font-medium" style={{ color: "var(--ck-muted)" }}>
                  {item.body}
                </p>
              </div>
            </div>
          </StaggerItem>
        ))}
      </Stagger>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   How to apply (official)
   ───────────────────────────────────────────────────────────────────────── */

function HowToApply() {
  return (
    <section id="apply" aria-labelledby="apply-title" className="relative scroll-mt-24">
      <SectionHead
        id="apply-title"
        icon={ClipboardCheck}
        eyebrow="आवेदन प्रक्रिया"
        title="CM KAMAL योजना में ऑनलाइन आवेदन कैसे करें"
        blurb="आधिकारिक पोर्टल पर ख़ुद आवेदन करने का तरीक़ा। आवेदन मुफ़्त है।"
      />

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_0.8fr]">
        <ol className="relative space-y-4 pl-12">
          <DrawnLine className="absolute bottom-4 left-[19px] top-4 w-[3px]" />
          {KAMAL_OFFICIAL_STEPS.map((step, index) => (
            <li key={step.title} className="relative">
              <Reveal delay={index * 0.05}>
                <span
                  aria-hidden="true"
                  className="absolute -left-12 top-3 inline-flex h-10 w-10 items-center justify-center rounded-full border-4 bg-white text-[14px] font-black"
                  style={{ borderColor: "var(--ck-lotus-soft)", color: "var(--ck-lotus-deep)" }}
                >
                  {index + 1}
                </span>
                <div className="ck-card p-4.5">
                  <h3 className="text-[15.5px] font-extrabold">{step.title}</h3>
                  <p className="mt-1 text-[14px] font-medium" style={{ color: "var(--ck-muted)" }}>
                    {step.body}
                  </p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>

        <Reveal delay={0.1}>
          <aside className="ck-card h-full space-y-4 p-5 sm:p-6" style={{ background: "var(--ck-lotus-soft)" }}>
            <div>
              <h3 className="text-[1.05rem] font-extrabold">आधिकारिक वेबसाइट</h3>
              <a
                href={CM_KAMAL_OFFICIAL_PORTAL}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-bold underline decoration-2 underline-offset-4"
                style={{ color: "var(--ck-lotus-deep)" }}
              >
                cmkamal.up.gov.in
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
              <p className="mt-1 text-[13px] font-medium" style={{ color: "var(--ck-muted)" }}>
                नक़ली वेबसाइटों से बचें। पंजीकरण के नाम पर किसी को पैसे न दें।
              </p>
            </div>
            <div>
              <h3 className="text-[1.05rem] font-extrabold">ख़ुद नहीं भर सकतीं?</h3>
              <p className="mt-1 text-[13.5px] font-medium" style={{ color: "var(--ck-muted)" }}>
                पोर्टल पर किसी दूसरे व्यक्ति की मदद से आवेदन का विकल्प है। ये केंद्र भी फ़ॉर्म भरते हैं:
              </p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {KAMAL_OFFLINE_CENTRES.map((centre) => (
                  <li
                    key={centre}
                    className="rounded-full bg-white px-3 py-1.5 text-[12.5px] font-bold"
                    style={{ color: "var(--ck-plum-light)" }}
                  >
                    {centre}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-[1.05rem] font-extrabold">आवेदन के बाद</h3>
              <p className="mt-1 text-[13.5px] font-medium" style={{ color: "var(--ck-muted)" }}>
                {KAMAL_VERIFICATION}
              </p>
            </div>
          </aside>
        </Reveal>
      </div>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Our help
   ───────────────────────────────────────────────────────────────────────── */

function OurHelp({ priceText }: { priceText: string }) {
  return (
    <section id="help" aria-labelledby="help-title" className="relative scroll-mt-24">
      <SectionHead
        id="help-title"
        icon={Users}
        eyebrow="DigiConnect Dukan की सहायता"
        title="घर बैठे सही फ़ॉर्म भरवाएँ"
        blurb="छोटी गलती से आवेदन अटक सकता है। हमारी टीम आपके साथ बैठकर — या फ़ोन पर — पूरा फ़ॉर्म भरती है।"
      />

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <Stagger as="ul" className="grid gap-3 sm:grid-cols-2">
          {KAMAL_WHAT_WE_DO.map((item) => (
            <StaggerItem as="li" key={item.title}>
              <div className="ck-card h-full p-4.5">
                <h3 className="flex items-center gap-2 text-[15px] font-extrabold">
                  <CheckCircle2 className="h-4.5 w-4.5 shrink-0" style={{ color: "var(--ck-lotus)" }} aria-hidden="true" />
                  {item.title}
                </h3>
                <p className="mt-1 text-[13.5px] font-medium" style={{ color: "var(--ck-muted)" }}>
                  {item.body}
                </p>
              </div>
            </StaggerItem>
          ))}
        </Stagger>

        <Reveal delay={0.08}>
          <TiltCard max={5} className="relative h-full overflow-hidden rounded-[1.5rem] p-6 text-white">
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{ background: "linear-gradient(150deg, var(--ck-plum-light) 0%, var(--ck-plum) 100%)" }}
            />
            <div aria-hidden="true" className="ck-glare pointer-events-none absolute inset-0" />
            <div className="ck-pop relative">
              <p className="text-[12px] font-black uppercase tracking-[0.16em] text-pink-200">सहायता शुल्क</p>
              <p className="mt-1 text-[2.6rem] font-extrabold leading-none">{priceText}</p>
              <p className="mt-1 text-[13px] font-medium text-white/75">एक बार · सरकारी फ़ॉर्म मुफ़्त है</p>
              <ol className="mt-5 space-y-2.5">
                {KAMAL_OUR_STEPS.map((step, index) => (
                  <li key={step} className="flex items-start gap-2.5 text-[13.5px] font-medium text-white/90">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-[12px] font-black">
                      {index + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              <Link
                href={APPLY_URL}
                className="mt-6 inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-white text-[15px] font-extrabold transition hover:-translate-y-px"
                style={{ color: "var(--ck-lotus-deep)" }}
              >
                अभी शुरू करें
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </TiltCard>
        </Reveal>
      </div>
    </section>
  );
}

function Mistakes() {
  return (
    <section aria-labelledby="mistakes-title" className="relative">
      <SectionHead
        id="mistakes-title"
        icon={ShieldAlert}
        eyebrow="इनसे बचें"
        title="आवेदन में होने वाली आम गलतियाँ"
      />
      <Stagger as="ul" className="mt-6 grid gap-2.5 sm:grid-cols-2">
        {KAMAL_COMMON_MISTAKES.map((line) => (
          <StaggerItem as="li" key={line}>
            <div className="ck-card flex h-full items-start gap-2.5 p-4 text-[14px] font-medium">
              <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0" style={{ color: "#b45309" }} aria-hidden="true" />
              {line}
            </div>
          </StaggerItem>
        ))}
      </Stagger>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   FAQ
   ───────────────────────────────────────────────────────────────────────── */

function Faqs() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="relative scroll-mt-24">
      <SectionHead id="faq-title" icon={MessageCircle} eyebrow="सवाल-जवाब" title="CM KAMAL योजना — अक्सर पूछे जाने वाले सवाल" />
      <Stagger className="mt-6 space-y-2.5">
        {KAMAL_FAQS.map((faq) => (
          <StaggerItem key={faq.question}>
            <details className="ck-card group p-4.5">
              <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3 text-[15px] font-bold">
                <h3 className="text-[15px] font-bold">{faq.question}</h3>
                <span
                  aria-hidden="true"
                  className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[16px] leading-none transition group-open:rotate-45"
                  style={{ background: "var(--ck-lotus-soft)", color: "var(--ck-lotus-deep)" }}
                >
                  +
                </span>
              </summary>
              <p className="mt-2.5 text-[14px] font-medium" style={{ color: "var(--ck-muted)" }}>
                {faq.answer}
              </p>
            </details>
          </StaggerItem>
        ))}
      </Stagger>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Closing bands
   ───────────────────────────────────────────────────────────────────────── */

function FinalCta({ priceText }: { priceText: string }) {
  return (
    <Reveal>
      <section
        aria-labelledby="final-cta-title"
        className="relative overflow-hidden rounded-[1.75rem] p-6 sm:p-10"
        style={{ background: "linear-gradient(135deg, var(--ck-plum) 0%, var(--ck-plum-light) 60%, #831843 100%)" }}
      >
        <div
          aria-hidden="true"
          className="ck-drift absolute -right-16 -top-16 h-64 w-64 rounded-full"
          style={{ background: "radial-gradient(circle, rgba(244,114,182,.45) 0%, rgba(244,114,182,0) 70%)" }}
        />
        <div className="relative">
          <h2 id="final-cta-title" className="text-[1.5rem] font-extrabold text-white sm:text-[2rem]">
            CM KAMAL का फ़ॉर्म आज ही सही-सही भरवाएँ
          </h2>
          <p className="mt-2.5 max-w-xl text-[14.5px] font-medium text-white/85">
            नाम और मोबाइल डालिए, {priceText} सहायता शुल्क दीजिए — बाक़ी हमारी टीम कॉल पर करवा देगी।
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href={APPLY_URL}
              className="inline-flex h-[52px] items-center gap-2 rounded-xl bg-white px-6 text-[15px] font-extrabold transition hover:-translate-y-px"
              style={{ color: "var(--ck-lotus-deep)" }}
            >
              फ़ॉर्म भरवाएँ
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-[52px] items-center gap-2 rounded-xl px-6 text-[15px] font-bold text-white transition hover:-translate-y-px"
              style={{ background: "var(--ck-emerald)" }}
            >
              <MessageCircle className="h-4.5 w-4.5" aria-hidden="true" />
              व्हाट्सएप पर पूछें
            </a>
            <a
              href={PHONE_URL}
              className="inline-flex h-[52px] items-center gap-2 rounded-xl bg-white/12 px-6 text-[15px] font-bold text-white ring-1 ring-white/25 transition hover:bg-white/20"
            >
              <Phone className="h-4.5 w-4.5" aria-hidden="true" />
              फ़ोन करें
            </a>
          </div>
        </div>
      </section>
    </Reveal>
  );
}

function Related() {
  return (
    <section aria-labelledby="related-title" className="relative">
      <h2 id="related-title" className="text-[1.2rem] font-extrabold">
        दूसरी सरकारी योजनाएं
      </h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-3">
        {KAMAL_RELATED.map((item) => (
          <li key={item.href}>
            <Link href={item.href} className="ck-card group flex h-full flex-col p-4.5 hover:shadow-[var(--ck-shadow-2)]">
              <span className="flex items-center justify-between text-[15px] font-extrabold">
                {item.title}
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" style={{ color: "var(--ck-lotus)" }} aria-hidden="true" />
              </span>
              <span className="mt-1 text-[13px] font-medium" style={{ color: "var(--ck-muted)" }}>
                {item.body}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Sources() {
  return (
    <section aria-labelledby="sources-title" className="relative">
      <h2 id="sources-title" className="text-[13px] font-black uppercase tracking-wide" style={{ color: "var(--ck-muted)" }}>
        जानकारी के स्रोत · {CM_KAMAL_CHECKED_ON} को जाँचा गया
      </h2>
      <ul className="mt-2.5 space-y-1.5 text-[13px] font-medium">
        {KAMAL_SOURCES.map((source) => (
          <li key={source.url}>
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-h-9 items-center gap-1.5 underline-offset-4 hover:underline"
              style={{ color: "var(--ck-plum-light)" }}
            >
              {source.label}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Disclaimer() {
  return (
    <section
      aria-labelledby="disclaimer-title"
      className="relative rounded-2xl border border-dashed p-5"
      style={{ borderColor: "#d9c7d9", background: "rgba(255,255,255,0.6)" }}
    >
      <h2 id="disclaimer-title" className="text-[12.5px] font-black uppercase tracking-wide" style={{ color: "var(--ck-muted)" }}>
        ज़रूरी सूचना
      </h2>
      <ul className="mt-2.5 space-y-2 text-[12.5px] font-medium" style={{ color: "var(--ck-muted)" }}>
        <li>
          DigiConnect Dukan (RNOS India Pvt Ltd) एक निजी डिजिटल सहायता सेवा है। यह सरकारी वेबसाइट नहीं है और हम
          किसी सरकारी विभाग के एजेंट नहीं हैं।
        </li>
        <li>योजना का सरकारी आवेदन मुफ़्त है। हमारा शुल्क केवल फ़ॉर्म भरने और जानकारी जाँचने की सहायता का है।</li>
        <li>पात्रता, मंज़ूरी, रकम और भुगतान का फ़ैसला केवल उत्तर प्रदेश सरकार करती है। आवेदन जमा होना मंज़ूरी की गारंटी नहीं है।</li>
        <li>
          इस पृष्ठ की जानकारी सरकारी घोषणा और समाचार रिपोर्टों पर आधारित है और नियम बदल सकते हैं। अंतिम जानकारी के लिए{" "}
          cmkamal.up.gov.in और सरकारी अधिसूचना ही देखें।
        </li>
      </ul>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Structured data
   ───────────────────────────────────────────────────────────────────────── */

/**
 * Service + FAQ + breadcrumb. No aggregateRating: this page has no ratings to
 * evidence one, and a made-up rating is a claim search engines penalise.
 * The Service's provider is this business, never the government.
 */
function Schema({ price }: { price: number }) {
  const url = `${CM_KAMAL_SITE_URL}${CM_KAMAL_PATH}`;
  const json = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Service",
        "@id": `${url}#service`,
        name: "CM KAMAL Yojana फ़ॉर्म सहायता (उत्तर प्रदेश)",
        alternateName: ["CM Kamal Yojana form help", "मुख्यमंत्री कमल योजना आवेदन सहायता"],
        description: CM_KAMAL_SEO_DESCRIPTION,
        serviceType: "Government scheme application assistance",
        url,
        areaServed: { "@type": "State", name: "Uttar Pradesh" },
        audience: { "@type": "Audience", audienceType: "Women in Uttar Pradesh aged 18–60" },
        provider: {
          "@type": "Organization",
          name: "DigiConnect Dukan",
          legalName: "RNOS India Pvt Ltd",
          url: CM_KAMAL_SITE_URL,
          telephone: CM_KAMAL_SUPPORT_PHONE,
        },
        offers: {
          "@type": "Offer",
          price,
          priceCurrency: "INR",
          availability: "https://schema.org/InStock",
          url: `${CM_KAMAL_SITE_URL}${APPLY_URL}`,
          description: "Assistance fee only. The government application is free.",
        },
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        inLanguage: "hi-IN",
        mainEntity: KAMAL_FAQS.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "होम", item: `${CM_KAMAL_SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: "सेवाएं", item: `${CM_KAMAL_SITE_URL}/services` },
          { "@type": "ListItem", position: 3, name: "CM KAMAL योजना", item: url },
        ],
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      // Built from this file's own constants, not from user input.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(json).replace(/</g, "\\u003c") }}
    />
  );
}
