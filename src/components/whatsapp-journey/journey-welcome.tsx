"use client";

import { LazyMotion, domAnimation, m, useReducedMotion } from "framer-motion";
import { ArrowRight, CreditCard, FileUp, Loader2, LockKeyhole, UserRoundCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { JourneyLang } from "@/lib/whatsapp/journey-core";

type Copy = Record<JourneyLang, string>;
const t = (lang: JourneyLang, c: Copy) => c[lang] ?? c.hinglish;

const STEPS: Array<{ icon: typeof UserRoundCheck; title: Copy; note: Copy }> = [
  {
    icon: UserRoundCheck,
    title: { hinglish: "Details check karein", hi: "विवरण जाँचें", en: "Check your details" },
    note: { hinglish: "Naam aur mobile pehle se bhare hain", hi: "नाम और मोबाइल पहले से भरे हैं", en: "Name and mobile are pre-filled" },
  },
  {
    icon: FileUp,
    title: { hinglish: "Documents upload", hi: "दस्तावेज़ अपलोड", en: "Upload documents" },
    note: { hinglish: "Phone se photo bhi chalegi", hi: "फ़ोन से फ़ोटो भी चलेगी", en: "A phone photo works" },
  },
  {
    icon: CreditCard,
    title: { hinglish: "Fee pay karein", hi: "शुल्क भरें", en: "Pay the fee" },
    note: { hinglish: "UPI, card — Razorpay se surakshit", hi: "UPI, कार्ड — Razorpay से सुरक्षित", en: "UPI or card, secured by Razorpay" },
  },
];

/** How long the welcome shows before continuing on its own. */
const AUTO_CONTINUE_MS = 2400;

/**
 * The first screen a customer sees after tapping their WhatsApp link.
 *
 * It greets them by name, shows the three steps ahead, and continues by
 * itself — a crawler that previews the link runs no script and submits
 * nothing, so it cannot use the one-time sign-in. The button is there for
 * anyone who does not want to wait, and for browsers without JavaScript.
 */
export function JourneyWelcome({
  token,
  firstName,
  serviceTitle,
  lang,
}: {
  token: string;
  firstName: string;
  serviceTitle: string;
  lang: JourneyLang;
}) {
  const reduce = useReducedMotion();
  const formRef = useRef<HTMLFormElement>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setSubmitting(true);
      formRef.current?.requestSubmit();
    }, AUTO_CONTINUE_MS);
    return () => window.clearTimeout(id);
  }, []);

  const rise = (delay: number) =>
    reduce
      ? { initial: false as const }
      : {
          initial: { opacity: 0, y: 14 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

  const greeting = firstName
    ? t(lang, { hinglish: `Namaste, ${firstName} ji`, hi: `नमस्ते, ${firstName} जी`, en: `Hello, ${firstName}` })
    : t(lang, { hinglish: "Namaste", hi: "नमस्ते", en: "Hello" });

  return (
    <LazyMotion features={domAnimation} strict>
      <main className="dc-journey-shell grid min-h-[100svh] place-items-center px-5 py-10" lang={lang === "en" ? "en" : "hi"}>
        <section className="dc-journey-card w-full max-w-md" aria-labelledby="journey-title">
          <m.p {...rise(0)} className="text-[12px] font-extrabold uppercase tracking-[0.18em] text-[var(--dc-blue-mid)]">
            DigiConnect Dukan · WhatsApp
          </m.p>
          <m.h1
            {...rise(0.06)}
            id="journey-title"
            className="mt-3 text-[2rem] font-extrabold leading-[1.08] tracking-[-0.035em] text-[var(--dc-ink)]"
          >
            {greeting}
          </m.h1>
          <m.p {...rise(0.12)} className="mt-2 text-[16px] leading-relaxed text-[var(--dc-muted)]">
            {t(lang, {
              hinglish: "Aapki application taiyaar hai:",
              hi: "आपका आवेदन तैयार है:",
              en: "Your application is ready:",
            })}{" "}
            <strong className="font-bold text-[var(--dc-ink)]">{serviceTitle}</strong>
          </m.p>

          <ol className="mt-7 space-y-2.5" aria-label={t(lang, { hinglish: "Aage ke steps", hi: "अगले चरण", en: "Next steps" })}>
            {STEPS.map((step, i) => {
              const Icon = step.icon;
              return (
                <m.li
                  key={i}
                  {...rise(0.2 + i * 0.08)}
                  className="flex items-center gap-3.5 rounded-2xl bg-white/70 px-4 py-3 ring-1 ring-black/[0.05]"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--dc-blue-soft)] text-[var(--dc-blue-deep)]">
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-bold text-[var(--dc-ink)]">{t(lang, step.title)}</span>
                    <span className="block text-[13px] text-[var(--dc-muted)]">{t(lang, step.note)}</span>
                  </span>
                </m.li>
              );
            })}
          </ol>

          <form
            ref={formRef}
            method="post"
            action="/api/whatsapp-journey/open"
            className="mt-8"
            onSubmit={() => setSubmitting(true)}
          >
            <input type="hidden" name="token" value={token} />
            <button
              type="submit"
              disabled={submitting}
              className="dc-journey-cta relative inline-flex min-h-[52px] w-full items-center justify-center gap-2 overflow-hidden rounded-full px-6 text-[16px] font-bold text-white disabled:cursor-progress"
            >
              {/* A quiet fill shows the auto-continue; static when motion is reduced. */}
              {!reduce && !submitting ? (
                <m.span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 bg-white/15"
                  initial={{ width: "0%" }}
                  animate={{ width: "100%" }}
                  transition={{ duration: AUTO_CONTINUE_MS / 1000, ease: "linear" }}
                />
              ) : null}
              <span className="relative inline-flex items-center gap-2">
                {submitting ? <Loader2 aria-hidden="true" className="size-5 animate-spin" /> : null}
                {submitting
                  ? t(lang, { hinglish: "Khul raha hai…", hi: "खुल रहा है…", en: "Opening…" })
                  : t(lang, { hinglish: "Aage badhein", hi: "आगे बढ़ें", en: "Continue" })}
                {!submitting ? <ArrowRight aria-hidden="true" className="size-5" /> : null}
              </span>
            </button>
          </form>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-[12.5px] text-[var(--dc-muted)]">
            <LockKeyhole aria-hidden="true" className="size-3.5" />
            {t(lang, {
              hinglish: "Ye link sirf aapke WhatsApp number ke liye hai",
              hi: "यह लिंक सिर्फ़ आपके WhatsApp नंबर के लिए है",
              en: "This link is only for your WhatsApp number",
            })}
          </p>
          <p className="sr-only" aria-live="polite">
            {submitting ? t(lang, { hinglish: "Application khul rahi hai", hi: "आवेदन खुल रहा है", en: "Opening your application" }) : ""}
          </p>
        </section>
      </main>
    </LazyMotion>
  );
}
