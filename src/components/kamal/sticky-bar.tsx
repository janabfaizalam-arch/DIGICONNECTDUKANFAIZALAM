"use client";

import { useEffect, useState } from "react";

import { WhatsAppIcon } from "@/components/services/shell";
import { KAMAL_WHATSAPP_URL } from "./content";

/**
 * Phone-only WhatsApp bar. It slides up once the hero has left the screen and
 * goes away again when the hero (or the final CTA band) is back in view, so
 * the button is never shown twice at once. It sits above the site's tab bar
 * via `--bottom-nav-height`, the tab bar's own token.
 *
 * The Meta Pixel `Contact` event is fired by the site-wide listener in
 * src/components/meta-pixel-events.tsx for every wa.me link, so this does not
 * fire it again (that would double count).
 */
export function KamalStickyBar() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const targets = ["kamal-hero", "kamal-final-cta"]
      .map((id) => document.getElementById(id))
      .filter((node): node is HTMLElement => Boolean(node));
    if (!targets.length) return;

    const shown = new Map<Element, boolean>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) shown.set(entry.target, entry.isIntersecting);
      setVisible(![...shown.values()].some(Boolean));
    });
    for (const node of targets) observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      aria-hidden={visible ? undefined : "true"}
      className={`fixed inset-x-0 z-[49] px-3 transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none print:hidden md:hidden ${
        visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0"
      }`}
      style={{ bottom: 0, paddingBottom: "calc(var(--bottom-nav-height) + env(safe-area-inset-bottom) + 0.5rem)" }}
    >
      <a
        href={KAMAL_WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        tabIndex={visible ? undefined : -1}
        className="kamal-wa-btn mx-auto flex min-h-[52px] max-w-md items-center justify-center gap-2.5 rounded-2xl px-5 text-[17px] font-bold text-white shadow-[0_16px_30px_-14px_rgba(10,90,45,0.8)]"
      >
        <WhatsAppIcon className="h-5 w-5" />
        WhatsApp पर फ़ॉर्म भरें
      </a>
    </div>
  );
}
