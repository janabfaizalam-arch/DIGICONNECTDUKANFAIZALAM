import type { Metadata } from "next";

import { buildCmKamalMetadata, CmKamalPage } from "@/components/services/cm-kamal/cm-kamal-page";

/**
 * Dedicated landing page for CM KAMAL Yojana (UP). Takes precedence over the
 * generic `/services/[slug]` template for this slug, which the WhatsApp
 * journey, the service sheet and the apply flow already use.
 */
export const revalidate = 3600;

export function generateMetadata(): Promise<Metadata> {
  return buildCmKamalMetadata();
}

export default function Page() {
  return <CmKamalPage />;
}
