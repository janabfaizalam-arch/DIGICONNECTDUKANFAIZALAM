"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { m, useInView, useReducedMotion, useScroll, useSpring } from "framer-motion";
import { FileCheck2, MessageCircle } from "lucide-react";

import { useChromeHiddenOnScroll } from "@/lib/ui/use-chrome-visibility";

/**
 * The CM KAMAL page's moving parts, kept in one small client file.
 *
 * Everything here renders inside `MotionRoot` (LazyMotion, `strict`), so every
 * animated element is `m.*`, never `motion.*` — the contract test beside this
 * file checks it. Everything also respects `prefers-reduced-motion`: the
 * page reads the same with all of it switched off.
 *
 * The "3D" is CSS perspective on drawn SVG, not WebGL. A phone on shop wifi
 * gets the same page without a megabyte of scene graph.
 */

/* ─────────────────────────────────────────────────────────────────────────
   Reading progress
   ───────────────────────────────────────────────────────────────────────── */

export function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const reduced = useReducedMotion();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 28, mass: 0.3 });

  return (
    <m.div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px] origin-left"
      style={{
        scaleX: reduced ? scrollYProgress : scaleX,
        background: "linear-gradient(90deg, var(--ck-lotus), var(--ck-saffron))",
      }}
    />
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Pointer tilt
   ───────────────────────────────────────────────────────────────────────── */

/**
 * A card that leans toward the pointer.
 *
 * Only for a fine pointer (a mouse) and only without reduced motion: on a
 * phone a tilt that follows the finger reads as the page sliding. The angle is
 * written to two CSS variables, so React never re-renders on pointer move.
 */
export function TiltCard({
  children,
  className,
  max = 7,
}: {
  children: ReactNode;
  className?: string;
  max?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const node = ref.current;
    if (!node || reduced) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    let frame = 0;
    const move = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        node.style.setProperty("--ck-rx", `${(-y * max).toFixed(2)}deg`);
        node.style.setProperty("--ck-ry", `${(x * max).toFixed(2)}deg`);
        node.style.setProperty("--ck-gx", `${((x + 0.5) * 100).toFixed(1)}%`);
        node.style.setProperty("--ck-gy", `${((y + 0.5) * 100).toFixed(1)}%`);
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      node.style.setProperty("--ck-rx", "0deg");
      node.style.setProperty("--ck-ry", "0deg");
    };

    node.addEventListener("pointermove", move);
    node.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerleave", leave);
    };
  }, [max, reduced]);

  return (
    <div ref={ref} className={`ck-tilt ${className ?? ""}`}>
      {children}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Count up
   ───────────────────────────────────────────────────────────────────────── */

/**
 * A figure that counts up once, the first time it is seen.
 *
 * The final value is what the server renders and what the first paint shows,
 * so search engines and readers without JavaScript get the real number, never
 * a "0". Indian digit grouping (₹20,000).
 */
export function KamalCountUp({
  value,
  prefix = "",
  suffix = "",
  duration = 1200,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, margin: "-10% 0px" });
  const still = useReducedMotion();
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (still || !seen) return;
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      setShown(Math.round(value * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    setShown(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [seen, still, value, duration]);

  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {shown.toLocaleString("en-IN")}
      {suffix}
    </span>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Steps line that draws itself as you scroll
   ───────────────────────────────────────────────────────────────────────── */

export function DrawnLine({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 80%", "end 55%"] });

  return (
    <div ref={ref} aria-hidden="true" className={className}>
      <div className="absolute inset-0 rounded-full" style={{ background: "var(--ck-line)" }} />
      <m.div
        className="absolute inset-0 origin-top rounded-full"
        style={{
          scaleY: reduced ? 1 : scrollYProgress,
          background: "linear-gradient(180deg, var(--ck-lotus), var(--ck-saffron))",
        }}
      />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Hero lotus
   ───────────────────────────────────────────────────────────────────────── */

/**
 * The hero artwork: a lotus drawn in layered petals, seen in perspective,
 * breathing slowly, with a few coins drifting around it.
 *
 * The pointer moves the whole scene a few degrees (mouse only). Below `sm` the
 * scene is smaller and sits under the headline, so the first screen on a phone
 * is still the title and the button.
 */
export function LotusScene({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const node = ref.current;
    if (!node || reduced) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    let frame = 0;
    const move = (event: PointerEvent) => {
      const x = event.clientX / window.innerWidth - 0.5;
      const y = event.clientY / window.innerHeight - 0.5;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        node.style.setProperty("--ck-px", `${(x * 14).toFixed(2)}deg`);
        node.style.setProperty("--ck-py", `${(-y * 10).toFixed(2)}deg`);
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
    };
  }, [reduced]);

  const outer = [0, 45, 90, 135, 180, 225, 270, 315];
  const inner = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5];

  return (
    <div ref={ref} className={`ck-scene ${className ?? ""}`} aria-hidden="true">
      <div className="ck-scene-tilt">
        <div className="ck-halo" />
        <svg viewBox="-200 -200 400 400" className="ck-lotus" role="presentation">
          <defs>
            <radialGradient id="ck-petal-outer" cx="50%" cy="85%" r="90%">
              <stop offset="0%" stopColor="#fff1f7" />
              <stop offset="45%" stopColor="#f9a8d4" />
              <stop offset="100%" stopColor="#db2777" />
            </radialGradient>
            <radialGradient id="ck-petal-inner" cx="50%" cy="85%" r="90%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="50%" stopColor="#fbcfe8" />
              <stop offset="100%" stopColor="#ec4899" />
            </radialGradient>
            <radialGradient id="ck-core" cx="50%" cy="40%" r="60%">
              <stop offset="0%" stopColor="#fef3c7" />
              <stop offset="60%" stopColor="#fbbf24" />
              <stop offset="100%" stopColor="#d97706" />
            </radialGradient>
            <linearGradient id="ck-leaf" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#34d399" />
              <stop offset="100%" stopColor="#047857" />
            </linearGradient>
          </defs>

          {/* Lily pad, flattened into the plane of the scene. */}
          <ellipse cx="0" cy="70" rx="175" ry="46" fill="url(#ck-leaf)" opacity="0.9" />
          <ellipse cx="0" cy="64" rx="160" ry="38" fill="#10b981" opacity="0.35" />

          <g className="ck-ring ck-ring-outer">
            {outer.map((deg) => (
              <path
                key={deg}
                d="M0 0 C 46 -40 40 -118 0 -150 C -40 -118 -46 -40 0 0 Z"
                fill="url(#ck-petal-outer)"
                stroke="rgba(255,255,255,0.55)"
                strokeWidth="1.2"
                transform={`rotate(${deg}) scale(1 0.62)`}
              />
            ))}
          </g>
          <g className="ck-ring ck-ring-inner">
            {inner.map((deg) => (
              <path
                key={deg}
                d="M0 0 C 34 -30 30 -92 0 -118 C -30 -92 -34 -30 0 0 Z"
                fill="url(#ck-petal-inner)"
                stroke="rgba(255,255,255,0.7)"
                strokeWidth="1"
                transform={`rotate(${deg}) scale(1 0.6)`}
              />
            ))}
          </g>
          <circle cx="0" cy="-4" r="30" fill="url(#ck-core)" />
          <circle cx="0" cy="-8" r="12" fill="#fffbeb" opacity="0.7" />
        </svg>

        {/* Coins: the ₹10,000 instalments, drifting on their own clocks. */}
        <span className="ck-coin ck-coin-1">₹</span>
        <span className="ck-coin ck-coin-2">₹</span>
        <span className="ck-coin ck-coin-3">₹</span>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Phone apply bar
   ───────────────────────────────────────────────────────────────────────── */

/**
 * The apply bar on phones. Sits above the site's tab bar and slides away with
 * the rest of the chrome while reading, like the Labour Card page's bar.
 */
export function KamalStickyBar({
  applyUrl,
  whatsappUrl,
  price,
}: {
  applyUrl: string;
  whatsappUrl: string;
  price: number;
}) {
  const hidden = useChromeHiddenOnScroll();

  return (
    <div
      role="region"
      aria-label="CM KAMAL आवेदन सहायता"
      data-hidden={hidden ? "true" : undefined}
      className="dc-chrome-slide-down fixed inset-x-0 bottom-0 z-[49] px-3 print:hidden lg:hidden"
      style={{ paddingBottom: "calc(var(--bottom-nav-height) + env(safe-area-inset-bottom) + 0.5rem)" }}
    >
      <div
        className="mx-auto flex max-w-md items-center gap-2 rounded-2xl border bg-white/95 p-2 backdrop-blur-xl"
        style={{ borderColor: "var(--ck-border)", boxShadow: "var(--ck-shadow-3)" }}
      >
        <a
          href={applyUrl}
          className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl text-[14px] font-bold text-white"
          style={{
            background: "linear-gradient(135deg, var(--ck-lotus), var(--ck-lotus-deep))",
            boxShadow: "0 10px 24px -12px rgba(190,24,93,0.95)",
          }}
        >
          <FileCheck2 className="h-4.5 w-4.5" aria-hidden="true" />
          फ़ॉर्म भरवाएँ · ₹{price.toLocaleString("en-IN")}
        </a>
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="व्हाट्सएप पर पूछें"
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white"
          style={{ background: "var(--ck-emerald)" }}
        >
          <MessageCircle className="h-5 w-5" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
