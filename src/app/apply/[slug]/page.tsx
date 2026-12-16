import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { portalServices } from "@/lib/portal-data";
import { REMOVED_SERVICE_SLUGS } from "@/lib/removed-services";
import { getPublicServiceBySlug } from "@/lib/services";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { after } from "next/server";

import { ApplyFlow } from "@/components/apply/apply-flow";
import { ApplyQuickStart } from "@/components/apply/quick-start";
import { recordApplyVisit } from "@/lib/crm/apply-visit";
import { isDocSlotId, type DocSlotId } from "@/components/apply/shared";
import { resolveItrServiceSlug } from "@/lib/itr/constants";
import { getJourneyForApplyPage } from "@/lib/whatsapp/journey";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ services?: string; plan?: string; wj?: string }>;
};

export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return portalServices.map((service) => ({
    slug: service.slug,
  }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const service = await getPublicServiceBySlug(resolveItrServiceSlug(slug));

  if (slug === "pvc-card-printing" || slug === "pvc-card") {
    return {
      title: "PVC Card Print Order | DigiConnect Dukan",
      description: "Order premium PVC card printing online. Convert Aadhaar, PAN, Voter ID, Ayushman, or ABHA card into durable, waterproof, premium PVC smart cards.",
    };
  }

  return {
    title: service ? `Apply for ${service.title} | DigiConnect Dukan` : "Apply | DigiConnect Dukan",
    description: service
      ? `Complete online application form, document upload, secure Razorpay payment, and invoice generation for ${service.title}.`
      : "DigiConnect Dukan application form.",
  };
}

export default async function ApplySlugPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const query = (await searchParams) ?? {};
  const resolvedSlug = resolveItrServiceSlug(slug);
  if (REMOVED_SERVICE_SLUGS.has(resolvedSlug)) notFound();
  const service = await getPublicServiceBySlug(resolvedSlug);

  if (!service || service.ctaType !== "apply") {
    notFound();
  }

  const user = await getCurrentUser();

  if (!user) {
    const back = `/apply/${slug}${query.wj ? `?wj=${encodeURIComponent(query.wj)}` : ""}`;
    // No signup page: name and mobile here, then the form. See guest-apply.ts.
    return <ApplyQuickStart serviceTitle={service.title} loginHref={`/customer/login?redirect=${encodeURIComponent(back)}`} />;
  }

  // The office sees this customer in the CRM from the moment the form opens,
  // paid or not. After the response, so the page never waits on it.
  after(() => recordApplyVisit({ userId: user.id, serviceSlug: resolvedSlug, serviceTitle: service.title }));

  const supabaseAdmin = getSupabaseAdmin();
  let userProfile = null;
  let simpleForm: { defaultState?: string } | null = null;
  let docSlotIds: DocSlotId[] | null = null;

  if (supabaseAdmin) {
    const [{ data }, { data: serviceRow }] = await Promise.all([
      supabaseAdmin.from("profiles").select("full_name, mobile, pincode, city, state").eq("id", user.id).maybeSingle(),
      supabaseAdmin.from("services").select("metadata").eq("slug", resolvedSlug).maybeSingle(),
    ]);
    userProfile = data;
    // A service can ask for the short form: name, mobile and address only.
    const metadata = (serviceRow?.metadata ?? null) as Record<string, unknown> | null;
    if (Array.isArray(metadata?.apply_doc_slots)) {
      docSlotIds = metadata.apply_doc_slots.filter(isDocSlotId);
    }
    if (metadata?.apply_simple_form === true) {
      simpleForm = {
        defaultState: typeof metadata.apply_default_state === "string" ? metadata.apply_default_state : undefined,
      };
    }
  }

  // Arrived from a WhatsApp application link: greet, and pre-fill what the bot
  // was told. Only a journey this signed-in customer opened is honoured.
  const journey = await getJourneyForApplyPage(query.wj, user.id);

  const profileFields = {
    name: journey?.name || userProfile?.full_name || "",
    mobile: userProfile?.mobile || journey?.mobile || "",
    pincode: userProfile?.pincode ?? "",
    city: userProfile?.city ?? "",
    state: userProfile?.state ?? "",
  };

  /*
    Every service is filed through the same flow.

    ITR and the Detailed Project Report each used to open a wizard of their
    own — twelve steps, their own layout, their own validation, their own
    payment call. Their questions are configured against the service now, and
    this one flow asks them, so there is a single form to maintain and a single
    place a question can be added from.
  */
  return (
    <ApplyFlow
      initialServiceSlug={resolvedSlug}
      initialProfileFields={profileFields}
      simpleForm={simpleForm}
      docSlotIds={docSlotIds}
      whatsappJourney={journey ? { firstName: journey.name.split(" ")[0] ?? "", lang: journey.lang } : null}
    />
  );
}
