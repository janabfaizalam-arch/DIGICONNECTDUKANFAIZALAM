"use client";

import { useEffect, useRef, useState } from "react";
import { m, useScroll } from "framer-motion";

import { KAMAL_STEPS } from "./content";
import { KamalMotion } from "./motion";
import { ChatBubbles, PhoneFrame } from "./phone-mockup";

/**
 * "How it works": a sticky phone on the left whose screen cross-fades to the
 * chat of whichever step is in the middle of the viewport, with a thin line
 * that fills as the reader goes.
 *
 * The steps are ordinary headings and paragraphs, so with motion off or with
 * a screen reader the section reads as a numbered list. Every phone is
 * `aria-hidden`. On phones there is no sticky column: each step carries its
 * own small phone inline.
 */
export function StepStory() {
  const containerRef = useRef<HTMLOListElement>(null);
  const stepRefs = useRef<Array<HTMLLIElement | null>>([]);
  const [active, setActive] = useState(0);

  const { scrollYProgress } = useScroll({ target: containerRef, offset: ["start center", "end center"] });

  /*
    The active step is the one whose text sits nearest the middle of the
    screen. Measured on scroll (rAF-throttled, passive) rather than with an
    IntersectionObserver band, because the tall step rows overlap the band at
    their edges and would switch the phone early.
  */
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const middle = window.innerHeight * 0.5;
      let best = 0;
      let bestDistance = Number.POSITIVE_INFINITY;
      stepRefs.current.forEach((node, index) => {
        const text = node?.querySelector("[data-step-text]") ?? node;
        if (!text) return;
        const rect = text.getBoundingClientRect();
        const distance = Math.abs(rect.top + rect.height / 2 - middle);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      });
      setActive(best);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <KamalMotion>
      <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-16">
        {/* Desktop sticky phone */}
        <div className="hidden md:block" aria-hidden="true">
          <div className="sticky top-28">
            <PhoneFrame glass>
              <div className="relative h-full w-full">
                {KAMAL_STEPS.map((step, index) => (
                  <m.div
                    key={step.id}
                    className="absolute inset-0 flex flex-col justify-end gap-2"
                    initial={false}
                    animate={{ opacity: active === index ? 1 : 0, y: active === index ? 0 : 12 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <ChatBubbles lines={step.chat} />
                  </m.div>
                ))}
              </div>
            </PhoneFrame>
          </div>
        </div>

        <div className="relative">
          {/* Progress line */}
          <div aria-hidden="true" className="absolute bottom-6 left-[1.2rem] top-6 w-0.5 rounded-full bg-slate-200">
            <m.div
              className="h-full w-full origin-top rounded-full"
              style={{ scaleY: scrollYProgress, background: "var(--dc-grad-flame)" }}
            />
          </div>

          <ol ref={containerRef} className="relative space-y-10 md:space-y-0">
            {KAMAL_STEPS.map((step, index) => (
              <li
                key={step.id}
                ref={(node) => {
                  stepRefs.current[index] = node;
                }}
                className="relative pl-14 md:flex md:min-h-[55vh] md:flex-col md:justify-center"
              >
                <span
                  aria-hidden="true"
                  className={`absolute left-0 top-0 flex h-10 w-10 items-center justify-center rounded-full text-base font-black ring-4 ring-white transition-colors duration-300 md:top-1/2 md:-translate-y-1/2 ${
                    active >= index ? "bg-[var(--dc-flame)] text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {index + 1}
                </span>
                <div data-step-text>
                  <h3 className="text-xl font-bold text-[var(--dc-ink)] sm:text-2xl">
                    <span className="sr-only">चरण {index + 1}: </span>
                    {step.title}
                  </h3>
                  <p className="mt-1 text-sm font-medium text-slate-600" lang="en">
                    {step.english}
                  </p>
                  <p className="mt-3 max-w-md text-[17px] text-slate-700">{step.body}</p>
                </div>

                {/* Phone inline, phones only */}
                <div className="mt-6 md:hidden" aria-hidden="true">
                  <PhoneFrame compact>
                    <ChatBubbles lines={step.chat} />
                  </PhoneFrame>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </KamalMotion>
  );
}
