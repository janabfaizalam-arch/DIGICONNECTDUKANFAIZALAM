"use client";

import Link from "next/link";
import { useRef, type PointerEvent } from "react";
import {
  m,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardCheck,
  FileCheck2,
  Fingerprint,
  GraduationCap,
  IndianRupee,
  Landmark,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  UserCheck,
  X,
  type LucideIcon,
} from "lucide-react";

import { MotionRoot, Reveal } from "@/components/homepage/motion";
import { ServiceCard, ServiceCta, ServiceIcon, ServiceSection, WhatsAppIcon } from "@/components/services/shell";
import { useChromeHiddenOnScroll } from "@/lib/ui/use-chrome-visibility";
import {
  BENEFITS,
  CM_KAMAL_FULL_NAME,
  CM_KAMAL_FULL_NAME_HI,
  CM_KAMAL_OFFICIAL_PORTAL,
  CM_KAMAL_SUPPORT_PHONE,
  CM_KAMAL_WHATSAPP_NUMBER,
  COMPLIANCE_NOTE,
  DOCUMENTS,
  ELIGIBLE,
  FAQS,
  KEY_DATES,
  NOT_ELIGIBLE,
  PORTAL_STEPS,
  SAFETY_TIPS,
  SCHEME_TERMS,
  SECTORS,
  WHAT_WE_DO,
} from "@/lib/cm-kamal/content";

/**
 * CM KAMAL Yojana landing page.
 *
 * Motion stays inside the site's LazyMotion `domAnimation` bundle (so `m.*`,
 * never `motion.*`). The "3D" is CSS perspective driven by motion values —
 * pointer tilt on the hero card and scroll-linked depth — which costs no extra
 * library. Everything collapses to static under prefers-reduced-motion.
 */

type Ctx = { applyUrl: string; whatsappUrl: string; phone: string };

const BENEFIT_ICONS: LucideIcon[] = [IndianRupee, GraduationCap, Landmark, Store];
const WHAT_WE_DO_ICONS: LucideIcon[] = [UserCheck, Fingerprint, BadgeCheck, ClipboardCheck, FileCheck2, Landmark];

export default function CmKamalClient({ slug, price }: { slug: string; price: number | null }) {
  const ctx: Ctx = {
    applyUrl: `/apply/${slug}`,
    whatsappUrl: `https://wa.me/${CM_KAMAL_WHATSAPP_NUMBER}?text=${encodeURIComponent(
      "Namaste, mujhe CM KAMAL Yojana ka form bharna hai. Please guide karein.",
    )}`,
    phone: CM_KAMAL_SUPPORT_PHONE,
  };

  return (
    <MotionRoot>
      <ScrollProgress />
      <div className="bg-white text-[var(--dc-ink)]">
        <Hero ctx={ctx} price={price} />
        <TermsRail />
        <Reveal><About /></Reveal>
        <Reveal><Timeline /></Reveal>
        <Reveal><Eligibility ctx={ctx} /></Reveal>
        <Reveal><Sectors /></Reveal>
        <Reveal><Documents /></Reveal>
        <Reveal><Steps /></Reveal>
        <Reveal><WhatWeDo /></Reveal>
        <Reveal><Pricing ctx={ctx} price={price} /></Reveal>
        <Reveal><Safety /></Reveal>
        <Reveal><Faq /></Reveal>
        <Reveal><FinalCta ctx={ctx} /></Reveal>
        <StickyCta ctx={ctx} price={price} />
        <div className="h-16 md:hidden" aria-hidden="true" />
      </div>
    </MotionRoot>
  );
}

/* ── Scroll progress ─────────────────────────────────────────────────────── */

function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 30, restDelta: 0.001 });
  return (
    <m.div
      aria-hidden="true"
      className="fixed inset-x-0 top-0 z-[60] h-[3px] origin-left"
      style={{ scaleX, background: "var(--dc-grad-flame)" }}
    />
  );
}

/* ── Hero with 3D grant card ─────────────────────────────────────────────── */

function Hero({ ctx, price }: { ctx: Ctx; price: number | null }) {
  const ref = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const textY = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : 90]);
  const cardY = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : -60]);
  const cardScrollTilt = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : 18]);

  return (
    <section
      ref={ref}
      id="hero"
      className="dc-ambient relative isolate overflow-hidden text-white"
      style={{ background: "var(--dc-grad-blue)" }}
    >
      <div className="dc-ambient-layer" aria-hidden="true">
        <div className="dc-jaali absolute inset-0 opacity-[0.07]" />
        <div className="dc-orb dc-orb-flame lg-drift-slow -right-[14%] -top-[36%] h-[36rem] w-[36rem] opacity-55" />
        <div className="dc-orb lg-drift-slow -bottom-[40%] -left-[18%] h-[30rem] w-[30rem] opacity-30" />
      </div>

      <div className="relative mx-auto w-full max-w-[var(--dc-max)] px-[var(--mobile-page-gutter)] py-10 sm:px-6 sm:py-16 md:px-8 lg:py-20">
        <nav aria-label="Breadcrumb" className="mb-4">
          <ol className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-white/55">
            <li><Link href="/" className="transition hover:text-white">Home</Link></li>
            <li aria-hidden="true">/</li>
            <li><Link href="/services" className="transition hover:text-white">Services</Link></li>
            <li aria-hidden="true">/</li>
            <li className="text-white/80" aria-current="page">CM KAMAL Yojana</li>
          </ol>
        </nav>

        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-14">
          <m.div style={{ y: textY }} className="lg:col-span-7">
            <m.span
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              className="lg-pill-dark inline-flex items-center gap-2 py-1.5 pl-2 pr-4 text-[11px] font-bold sm:text-xs"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full" style={{ background: "var(--dc-grad-flame)" }}>
                <Sparkles className="h-3 w-3" aria-hidden="true" />
              </span>
              New · Uttar Pradesh scheme for women · 2026
            </m.span>

            <m.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 text-balance text-[2rem] font-extrabold leading-[1.05] tracking-[-0.03em] sm:text-[3rem] lg:text-[3.6rem]"
            >
              CM KAMAL Yojana
              <span className="block bg-gradient-to-r from-[#ffd29a] via-white to-[#ffb38a] bg-clip-text text-transparent">
                ₹20,000 for women, filed right.
              </span>
            </m.h1>

            <m.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.16 }}
              className="mt-4 max-w-xl text-[14.5px] leading-relaxed text-white/80 sm:text-[16.5px]"
            >
              <span lang="hi">{CM_KAMAL_FULL_NAME_HI}</span> — {CM_KAMAL_FULL_NAME}. Grant, free
              training and interest-free business loan support. We check your eligibility and documents,
              then fill the official form with you so it isn&apos;t rejected for a small mistake.
            </m.p>

            <m.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.24 }}
              className="mt-7 flex flex-wrap items-center gap-3"
            >
              <ServiceCta href={ctx.applyUrl} label="Apply with help" variant="primary" />
              <ServiceCta href={ctx.whatsappUrl} label="Ask on WhatsApp" variant="ghostDark" external />
            </m.div>

            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[12px] font-semibold text-white/70">
              {["Official portal only", "Name-match check", "WhatsApp status updates"].map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-[#ffc58a]" aria-hidden="true" /> {t}
                </li>
              ))}
            </ul>
          </m.div>

          <m.div style={{ y: cardY }} className="lg:col-span-5">
            <GrantCard scrollTilt={cardScrollTilt} price={price} />
          </m.div>
        </div>
      </div>
    </section>
  );
}

function GrantCard({
  scrollTilt,
  price,
}: {
  scrollTilt: ReturnType<typeof useTransform<number, number>>;
  price: number | null;
}) {
  const reduced = useReducedMotion();
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const rx = useSpring(useTransform(py, [-0.5, 0.5], [12, -12]), { stiffness: 160, damping: 18 });
  const ry = useSpring(useTransform(px, [-0.5, 0.5], [-14, 14]), { stiffness: 160, damping: 18 });
  const rotateX = useTransform([rx, scrollTilt], ([a, b]: number[]) => a + b);
  const glareX = useTransform(px, [-0.5, 0.5], ["0%", "100%"]);

  function onMove(e: PointerEvent<HTMLDivElement>) {
    if (reduced || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width - 0.5);
    py.set((e.clientY - r.top) / r.height - 0.5);
  }
  function onLeave() {
    px.set(0);
    py.set(0);
  }

  return (
    <div className="mx-auto max-w-md" style={{ perspective: 1100 }} onPointerMove={onMove} onPointerLeave={onLeave}>
      <m.div
        initial={{ opacity: 0, rotateY: -22, y: 30 }}
        animate={{ opacity: 1, rotateY: 0, y: 0 }}
        transition={{ duration: 0.9, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
        style={{ rotateX, rotateY: ry, transformStyle: "preserve-3d" }}
        className="relative rounded-[1.75rem] border border-white/20 bg-white/[0.08] p-6 shadow-[0_40px_80px_-30px_rgba(0,8,35,0.9)] backdrop-blur-xl sm:p-7"
      >
        <m.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[1.75rem] opacity-60"
          style={{
            background: "radial-gradient(400px circle at var(--gx) 0%, rgba(255,255,255,0.22), transparent 55%)",
            ["--gx" as string]: glareX,
          }}
        />
        <div style={{ transform: "translateZ(40px)" }} className="relative">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-white/60">Grant summary</span>
            <span className="rounded-full bg-emerald-400/15 px-2.5 py-1 text-[10.5px] font-bold text-emerald-200">DBT</span>
          </div>
          <p className="mt-4 text-[3rem] font-black leading-none tracking-[-0.04em] sm:text-[3.6rem]">₹20,000</p>
          <p className="mt-1 text-[13px] text-white/65">Non-repayable · two instalments</p>
        </div>

        <div style={{ transform: "translateZ(24px)" }} className="relative mt-6 space-y-2.5">
          {[
            ["1st instalment", "₹10,000", "After verification"],
            ["2nd instalment", "₹10,000", "After skill training"],
            ["Business loan", "Interest free", "As announced"],
          ].map(([a, b, c], i) => (
            <m.div
              key={a}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.5 + i * 0.12, duration: 0.5 }}
              className="flex items-center justify-between rounded-2xl bg-white/[0.07] px-4 py-3"
            >
              <span>
                <span className="block text-[13px] font-bold">{a}</span>
                <span className="block text-[11px] text-white/55">{c}</span>
              </span>
              <span className="text-[15px] font-extrabold text-[#ffd29a]">{b}</span>
            </m.div>
          ))}
        </div>

        <div
          style={{ transform: "translateZ(56px)" }}
          className="absolute -right-3 -top-4 rounded-2xl px-3.5 py-2 text-[11px] font-extrabold shadow-[0_16px_30px_-12px_rgba(180,60,0,0.8)] sm:-right-5"
        >
          <span className="absolute inset-0 rounded-2xl" style={{ background: "var(--dc-grad-flame)" }} />
          <span className="relative">{price ? `Help from ₹${price.toLocaleString("en-IN")}` : "Assisted filing"}</span>
        </div>
      </m.div>
    </div>
  );
}

/* ── Terms rail ──────────────────────────────────────────────────────────── */

function TermsRail() {
  return (
    <div className="relative z-10 mx-auto -mt-6 w-full max-w-[var(--dc-max)] px-[var(--mobile-page-gutter)] sm:px-6 md:px-8">
      <dl className="lg-card grid grid-cols-2 divide-[var(--dc-line,#e6eaf2)] overflow-hidden md:grid-cols-4 md:divide-x">
        {SCHEME_TERMS.map((t) => (
          <div key={t.label} className="p-4 sm:p-5">
            <dt className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--dc-muted)]">{t.label}</dt>
            <dd className="mt-1 text-[1.25rem] font-extrabold tracking-[-0.02em] text-[var(--dc-blue-deep)] sm:text-[1.5rem]">{t.value}</dd>
            <dd className="text-[11.5px] text-[var(--dc-muted)]">{t.note}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ── About & benefits ────────────────────────────────────────────────────── */

function About() {
  return (
    <ServiceSection
      id="about"
      eyebrow="About the scheme"
      title="What is CM KAMAL Yojana?"
      description="Launched by the Government of Uttar Pradesh in December 2026 through the Women & Child Development Department, CM KAMAL helps women become self-employed with starting capital, training and bank credit."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {BENEFITS.map((b, i) => {
          const Icon = BENEFIT_ICONS[i];
          return (
            <TiltCard key={b.title}>
              <ServiceIcon tone={i % 2 ? "flame" : "blue"}><Icon className="h-5 w-5" aria-hidden="true" /></ServiceIcon>
              <h3 className="mt-4 text-[16px] font-extrabold">{b.title}</h3>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--dc-muted)]">{b.text}</p>
            </TiltCard>
          );
        })}
      </div>
    </ServiceSection>
  );
}

/** A card that leans toward the cursor. Mouse only; static on touch and reduced motion. */
function TiltCard({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const rx = useSpring(0, { stiffness: 200, damping: 20 });
  const ry = useSpring(0, { stiffness: 200, damping: 20 });
  return (
    <div style={{ perspective: 900 }}>
      <m.div
        onPointerMove={(e) => {
          if (reduced || e.pointerType !== "mouse") return;
          const r = e.currentTarget.getBoundingClientRect();
          ry.set(((e.clientX - r.left) / r.width - 0.5) * 10);
          rx.set(-((e.clientY - r.top) / r.height - 0.5) * 10);
        }}
        onPointerLeave={() => {
          rx.set(0);
          ry.set(0);
        }}
        style={{ rotateX: rx, rotateY: ry }}
        className="h-full"
      >
        <ServiceCard className="h-full p-5 sm:p-6">{children}</ServiceCard>
      </m.div>
    </div>
  );
}

/* ── Timeline with scroll-drawn line ─────────────────────────────────────── */

function Timeline() {
  const ref = useRef<HTMLOListElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 85%", "end 55%"] });
  const scaleY = useSpring(scrollYProgress, { stiffness: 120, damping: 28 });

  return (
    <ServiceSection id="dates" surface="sky" eyebrow="Important dates" title="CM KAMAL Yojana last date & timeline">
      <ol ref={ref} className="relative mx-auto max-w-2xl pl-8">
        <span className="absolute bottom-2 left-[11px] top-2 w-[2px] rounded bg-[var(--dc-blue-mid)]/15" aria-hidden="true" />
        <m.span
          className="absolute bottom-2 left-[11px] top-2 w-[2px] origin-top rounded"
          style={{ scaleY, background: "var(--dc-grad-flame)" }}
          aria-hidden="true"
        />
        {KEY_DATES.map((d) => (
          <li key={d.title} className="relative pb-7 last:pb-0">
            <span className="absolute -left-8 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow ring-2 ring-[var(--dc-blue-mid)]/30">
              <CalendarDays className="h-3.5 w-3.5 text-[var(--dc-blue-mid)]" aria-hidden="true" />
            </span>
            <p className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-[var(--dc-flame)]">{d.date}</p>
            <h3 className="text-[16px] font-extrabold">{d.title}</h3>
            <p className="text-[13.5px] text-[var(--dc-muted)]">{d.text}</p>
          </li>
        ))}
      </ol>
      <p className="mx-auto mt-6 max-w-2xl text-center text-[12px] text-[var(--dc-muted)]">
        *Reports differ on the closing date. Confirm on{" "}
        <a href={CM_KAMAL_OFFICIAL_PORTAL} target="_blank" rel="noopener noreferrer" className="font-bold text-[var(--dc-blue-mid)] underline">
          cmkamal.up.gov.in
        </a>{" "}
        and apply early — the portal slows down near deadlines.
      </p>
    </ServiceSection>
  );
}

/* ── Eligibility ─────────────────────────────────────────────────────────── */

function Eligibility({ ctx }: { ctx: Ctx }) {
  return (
    <ServiceSection id="eligibility" eyebrow="Eligibility" title="Who can apply for CM KAMAL Yojana?">
      <div className="grid gap-4 lg:grid-cols-2">
        <ServiceCard className="p-6" interactive={false}>
          <h3 className="flex items-center gap-2 text-[16px] font-extrabold text-emerald-700">
            <BadgeCheck className="h-5 w-5" aria-hidden="true" /> Eligible
          </h3>
          <ul className="mt-4 space-y-3">
            {ELIGIBLE.map((e) => (
              <li key={e} className="flex gap-2.5 text-[14px]">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> {e}
              </li>
            ))}
          </ul>
        </ServiceCard>
        <ServiceCard className="p-6" interactive={false}>
          <h3 className="flex items-center gap-2 text-[16px] font-extrabold text-rose-700">
            <X className="h-5 w-5" aria-hidden="true" /> Not eligible
          </h3>
          <ul className="mt-4 space-y-3">
            {NOT_ELIGIBLE.map((e) => (
              <li key={e} className="flex gap-2.5 text-[14px]">
                <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" aria-hidden="true" /> {e}
              </li>
            ))}
          </ul>
          <div className="mt-6">
            <ServiceCta href={ctx.whatsappUrl} label="Not sure? Check free on WhatsApp" variant="ghost" external />
          </div>
        </ServiceCard>
      </div>
    </ServiceSection>
  );
}

/* ── Sectors marquee ─────────────────────────────────────────────────────── */

function Sectors() {
  const reduced = useReducedMotion();
  const row = [...SECTORS, ...SECTORS];
  return (
    <ServiceSection id="sectors" surface="cream" eyebrow="Choose your work" title="Businesses you can start">
      <div className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
        <m.ul
          className="flex w-max gap-3"
          animate={reduced ? undefined : { x: ["0%", "-50%"] }}
          transition={{ duration: 32, ease: "linear", repeat: Infinity }}
        >
          {row.map((s, i) => (
            <li key={`${s}-${i}`} aria-hidden={i >= SECTORS.length ? true : undefined} className="lg-pill whitespace-nowrap px-5 py-2.5 text-[13.5px] font-bold text-[var(--dc-blue-deep)]">
              {s}
            </li>
          ))}
        </m.ul>
      </div>
    </ServiceSection>
  );
}

/* ── Documents ───────────────────────────────────────────────────────────── */

function Documents() {
  return (
    <ServiceSection id="documents" eyebrow="Documents" title="Documents required for CM KAMAL Yojana">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {DOCUMENTS.map((d, i) => (
          <m.li
            key={d.name}
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.05, duration: 0.45 }}
          >
            <ServiceCard className="flex items-center gap-3 p-4">
              <ServiceIcon><FileCheck2 className="h-5 w-5" aria-hidden="true" /></ServiceIcon>
              <span>
                <span className="block text-[14.5px] font-extrabold">{d.name}</span>
                <span className="block text-[12.5px] text-[var(--dc-muted)]">{d.note}</span>
              </span>
            </ServiceCard>
          </m.li>
        ))}
      </ul>
      <p className="mt-5 text-center text-[12.5px] text-[var(--dc-muted)]">
        Tip: the name on Aadhaar, voter ID and bank passbook should match exactly.
      </p>
    </ServiceSection>
  );
}

/* ── Portal steps ────────────────────────────────────────────────────────── */

function Steps() {
  return (
    <ServiceSection id="how-to-apply" surface="navy" eyebrow="How to apply" title="CM KAMAL Yojana apply online — step by step">
      <ol className="grid gap-4 md:grid-cols-5">
        {PORTAL_STEPS.map((s, i) => (
          <m.li
            key={s.title}
            initial={{ opacity: 0, y: 24, rotateX: -25 }}
            whileInView={{ opacity: 1, y: 0, rotateX: 0 }}
            viewport={{ once: true, margin: "0px 0px -10% 0px" }}
            transition={{ delay: i * 0.08, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformPerspective: 800 }}
          >
            <ServiceCard dark className="h-full p-5">
              <span className="text-[2rem] font-black leading-none text-white/20">0{i + 1}</span>
              <h3 className="mt-3 text-[15px] font-extrabold text-white">{s.title}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-white/65">{s.text}</p>
            </ServiceCard>
          </m.li>
        ))}
      </ol>
      <p className="mt-6 text-center text-[12.5px] text-white/60">
        Offline: camps at Gram Sachivalaya, CSC and urban local body centres also accept forms.
      </p>
    </ServiceSection>
  );
}

/* ── What we do ──────────────────────────────────────────────────────────── */

function WhatWeDo() {
  return (
    <ServiceSection id="our-help" eyebrow="DigiConnect Dukan help" title="What we do for your application">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {WHAT_WE_DO.map((w, i) => {
          const Icon = WHAT_WE_DO_ICONS[i];
          return (
            <TiltCard key={w.title}>
              <ServiceIcon tone={i % 3 === 1 ? "flame" : "blue"}><Icon className="h-5 w-5" aria-hidden="true" /></ServiceIcon>
              <h3 className="mt-4 text-[15.5px] font-extrabold">{w.title}</h3>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--dc-muted)]">{w.text}</p>
            </TiltCard>
          );
        })}
      </div>
    </ServiceSection>
  );
}

/* ── Pricing ─────────────────────────────────────────────────────────────── */

function Pricing({ ctx, price }: { ctx: Ctx; price: number | null }) {
  return (
    <ServiceSection id="pricing" surface="sky" eyebrow="Transparent" title="Simple, honest pricing">
      <div className="mx-auto grid max-w-3xl gap-4 md:grid-cols-2">
        <ServiceCard className="p-6" interactive={false}>
          <p className="text-[12px] font-extrabold uppercase tracking-[0.14em] text-[var(--dc-muted)]">Self apply</p>
          <p className="mt-2 text-[2rem] font-black">Free</p>
          <p className="mt-1 text-[13.5px] text-[var(--dc-muted)]">Apply yourself on the official portal. Government registration costs nothing.</p>
          <div className="mt-5">
            <ServiceCta href={CM_KAMAL_OFFICIAL_PORTAL} label="Go to cmkamal.up.gov.in" variant="ghost" external />
          </div>
        </ServiceCard>
        <ServiceCard className="relative p-6 ring-2 ring-[var(--dc-flame)]/40">
          <span className="absolute right-4 top-4 rounded-full px-2.5 py-1 text-[10.5px] font-extrabold text-white" style={{ background: "var(--dc-grad-flame)" }}>
            Recommended
          </span>
          <p className="text-[12px] font-extrabold uppercase tracking-[0.14em] text-[var(--dc-muted)]">Assisted filing</p>
          <p className="mt-2 text-[2rem] font-black text-[var(--dc-blue-deep)]">
            {price ? `₹${price.toLocaleString("en-IN")}` : "Ask us"}
          </p>
          <ul className="mt-3 space-y-2 text-[13.5px]">
            {["Eligibility & name-match check", "Form filled with you on the official portal", "Acknowledgement + WhatsApp tracking", "Training & loan stage guidance"].map((t) => (
              <li key={t} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />{t}</li>
            ))}
          </ul>
          <div className="mt-5">
            <ServiceCta href={ctx.applyUrl} label="Start my application" variant="solid" />
          </div>
        </ServiceCard>
      </div>
      <p className="mx-auto mt-6 max-w-3xl text-center text-[11.5px] leading-relaxed text-[var(--dc-muted)]">{COMPLIANCE_NOTE}</p>
    </ServiceSection>
  );
}

/* ── Safety ──────────────────────────────────────────────────────────────── */

function Safety() {
  return (
    <ServiceSection id="safety" eyebrow="Stay safe" title="Avoid fake CM KAMAL websites & fraud">
      <ServiceCard className="mx-auto max-w-3xl p-6" interactive={false}>
        <ul className="space-y-3">
          {SAFETY_TIPS.map((t) => (
            <li key={t} className="flex gap-3 text-[14px]">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" /> {t}
            </li>
          ))}
        </ul>
      </ServiceCard>
    </ServiceSection>
  );
}

/* ── FAQ (native details: crawlable, no JS needed) ───────────────────────── */

function Faq() {
  return (
    <ServiceSection id="faq" surface="cream" eyebrow="FAQ" title="CM KAMAL Yojana — frequently asked questions">
      <div className="mx-auto max-w-3xl space-y-3">
        {FAQS.map((f, i) => (
          <details key={f.question} className="lg-card group p-0 [&_summary::-webkit-details-marker]:hidden" open={i === 0}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 text-[15px] font-extrabold">
              <h3>{f.question}</h3>
              <ChevronDown className="h-5 w-5 shrink-0 text-[var(--dc-blue-mid)] transition-transform duration-300 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <p className="px-5 pb-5 text-[14px] leading-relaxed text-[var(--dc-muted)]">{f.answer}</p>
          </details>
        ))}
      </div>
    </ServiceSection>
  );
}

/* ── Final CTA ───────────────────────────────────────────────────────────── */

function FinalCta({ ctx }: { ctx: Ctx }) {
  return (
    <section className="px-[var(--mobile-page-gutter)] py-12 sm:px-6 md:px-8">
      <div
        className="dc-ambient relative mx-auto max-w-[var(--dc-max)] overflow-hidden rounded-[2rem] px-6 py-12 text-center text-white sm:px-12"
        style={{ background: "var(--dc-grad-blue)" }}
      >
        <div className="dc-orb dc-orb-flame lg-drift-slow -right-24 -top-24 h-72 w-72 opacity-50" aria-hidden="true" />
        <ShieldCheck className="relative mx-auto h-10 w-10 text-[#ffc58a]" aria-hidden="true" />
        <h2 className="relative mt-4 text-balance text-[1.7rem] font-extrabold tracking-[-0.02em] sm:text-[2.4rem]">
          Don&apos;t miss the deadline. Apply correctly, the first time.
        </h2>
        <p className="relative mx-auto mt-3 max-w-xl text-[14.5px] text-white/75">
          Share your name and mobile — our team calls you, checks documents and files your CM KAMAL form.
        </p>
        <div className="relative mt-7 flex flex-wrap justify-center gap-3">
          <ServiceCta href={ctx.applyUrl} label="Apply with help" variant="primary" />
          <ServiceCta href={`tel:${ctx.phone}`} label="Call us" variant="ghostDark" external />
        </div>
      </div>
    </section>
  );
}

/* ── Sticky mobile CTA ───────────────────────────────────────────────────── */

function StickyCta({ ctx, price }: { ctx: Ctx; price: number | null }) {
  const hidden = useChromeHiddenOnScroll();
  return (
    <div
      data-hidden={hidden ? "true" : undefined}
      className="dc-chrome-slide-down fixed inset-x-0 z-[49] px-3 print:hidden md:hidden"
      style={{ bottom: 0, paddingBottom: "calc(var(--bottom-nav-height) + env(safe-area-inset-bottom) + 0.5rem)" }}
      role="region"
      aria-label="Apply for CM KAMAL Yojana assistance"
    >
      <div className="dc-tabbar mx-auto flex max-w-md items-center gap-2 p-2">
        <span className="min-w-0 pl-1.5">
          <span className="block text-[9.5px] font-extrabold uppercase tracking-[0.12em] text-[var(--dc-muted)]">CM KAMAL</span>
          <span className="block text-[15px] font-extrabold leading-none text-[var(--dc-ink)]">
            {price ? `₹${price.toLocaleString("en-IN")}` : "₹20,000 grant"}
          </span>
        </span>
        <a href={`tel:${ctx.phone}`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--dc-blue-mid)] active:scale-95" aria-label="Call support">
          <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
        </a>
        <a href={ctx.whatsappUrl} target="_blank" rel="noopener noreferrer" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--dc-flame)] active:scale-95" aria-label="Ask on WhatsApp">
          <WhatsAppIcon className="h-[18px] w-[18px]" />
        </a>
        <Link
          href={ctx.applyUrl}
          className="flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-[12.5px] font-extrabold text-white active:scale-[0.98]"
          style={{ background: "var(--dc-grad-flame)" }}
        >
          <span className="truncate">Apply now</span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
