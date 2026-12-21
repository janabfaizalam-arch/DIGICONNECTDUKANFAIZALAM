"use client";

import { useEffect, useRef, useState } from "react";
import {
  LazyMotion,
  MotionConfig,
  animate,
  domAnimation,
  m,
  useInView,
  useReducedMotion,
  useScroll,
  useTransform,
} from "framer-motion";

/**
 * Motion for the CM KAMAL page.
 *
 * Rules kept here, so no section has to remember them:
 *  - only `transform` and `opacity` move;
 *  - `MotionConfig reducedMotion="user"` drops every transform animation when
 *    the visitor asks for less motion, leaving opacity fades;
 *  - `LazyMotion` + `m` ships the small DOM feature set, not the full bundle.
 */
export function KamalMotion({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

const EASE = [0.22, 1, 0.36, 1] as const;

/** Rises in once when scrolled into view. */
export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <KamalMotion>
      <m.div
        className={className}
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.25 }}
        transition={{ duration: 0.6, delay, ease: EASE }}
      >
        {children}
      </m.div>
    </KamalMotion>
  );
}

/**
 * A number that counts up once when seen. The server renders the final value
 * (so crawlers, no-JS and reduced-motion visitors read the real figure); the
 * reset to zero happens only while the number is still off screen.
 */
export function CountUp({ to, prefix = "", locale = "en-IN" }: { to: number; prefix?: string; locale?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();
  const [value, setValue] = useState(to);
  const armed = useRef(false);

  useEffect(() => {
    if (reduce || armed.current || inView) return;
    armed.current = true;
    setValue(0);
  }, [reduce, inView]);

  useEffect(() => {
    if (!inView || reduce || !armed.current) return;
    const controls = animate(0, to, {
      duration: 1.2,
      ease: EASE,
      onUpdate: (latest) => setValue(Math.round(latest)),
    });
    return () => controls.stop();
  }, [inView, reduce, to]);

  return (
    <span ref={ref} className="lc-figure">
      {prefix}
      {value.toLocaleString(locale)}
    </span>
  );
}

/** A checklist whose ticks pop in one by one as it scrolls into view. */
export function TickList({ items }: { items: string[] }) {
  return (
    <KamalMotion>
      <ul className="space-y-3">
        {items.map((item, index) => (
          <li
            key={item}
            className="flex items-start gap-4 rounded-2xl bg-white p-4 shadow-[0_10px_30px_-18px_rgba(0,29,95,0.35)] ring-1 ring-slate-100 sm:p-5"
          >
            <m.span
              aria-hidden="true"
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--dc-blue-bright)] text-white"
              initial={{ scale: 0.4, opacity: 0 }}
              whileInView={{ scale: 1, opacity: 1 }}
              viewport={{ once: true, amount: 1, margin: "0px 0px -18% 0px" }}
              transition={{ type: "spring", stiffness: 380, damping: 22, delay: index * 0.18 }}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={3}>
                <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </m.span>
            <span className="text-[17px] font-semibold text-[var(--dc-ink)] sm:text-lg">{item}</span>
          </li>
        ))}
      </ul>
    </KamalMotion>
  );
}

/**
 * The hero phone: a gentle float plus a fake-3D tilt that relaxes as the page
 * scrolls. CSS perspective and rotate only — no WebGL. The children are server
 * rendered markup; this only adds the transform after hydration.
 */
export function HeroPhone({ children }: { children: React.ReactNode }) {
  const { scrollY } = useScroll();
  const rotateX = useTransform(scrollY, [0, 500], [10, 0]);
  const rotateY = useTransform(scrollY, [0, 500], [-16, 0]);
  const reduce = useReducedMotion();

  return (
    <KamalMotion>
      <div className="[perspective:1200px]">
        <m.div
          style={reduce ? undefined : { rotateX, rotateY, transformStyle: "preserve-3d" }}
          className="will-change-transform"
        >
          <m.div
            animate={reduce ? undefined : { y: [0, -10, 0] }}
            transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
          >
            {children}
          </m.div>
        </m.div>
      </div>
    </KamalMotion>
  );
}
