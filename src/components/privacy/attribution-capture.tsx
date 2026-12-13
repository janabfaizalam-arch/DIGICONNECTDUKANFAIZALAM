"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import { rememberAttribution } from "@/lib/marketing/attribution";

/**
 * Notes the campaign tags of a tagged landing (an ad click, the WhatsApp bot's
 * signup link) so the signup form, a page or two later, can say where the
 * applicant came from. First-party sessionStorage only; see attribution.ts.
 */
export function AttributionCapture() {
  const pathname = usePathname();

  useEffect(() => {
    rememberAttribution();
  }, [pathname]);

  return null;
}
