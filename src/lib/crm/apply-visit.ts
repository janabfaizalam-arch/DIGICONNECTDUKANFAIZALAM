import "server-only";

import { upsertCustomerProfile } from "@/lib/auth/customer-account";
import { ensureCustomerCode } from "@/lib/customerMaster";
import { ingestLead } from "@/lib/crm/leads";
import { isValidLeadMobile, normalizeLeadMobile } from "@/lib/crm/leads-core";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/** Stages a visit to the apply page moves a lead past. Later stages are left alone. */
const EARLY_STAGES = new Set(["new", "contact_attempted", "contacted", "qualified"]);
const CLOSED_STAGES = new Set(["won", "lost"]);

/**
 * A signed-in customer opened the apply page for a service.
 *
 * The office sees them before they pay, or even if they never do: the
 * customer gets a customers row and a Customer ID, and the CRM gets a lead at
 * "service selected" for this service. The open lead for the number is
 * reused, so repeat visits only refresh it.
 *
 * Staff accounts previewing the page are ignored. Best effort: nothing here
 * may stop the page from rendering.
 */
export async function recordApplyVisit(input: {
  userId: string;
  serviceSlug: string;
  serviceTitle: string;
}): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;

  try {
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name, mobile, role, pincode, city, district, state")
      .eq("id", input.userId)
      .maybeSingle();
    if (!profile) return;
    if (String(profile.role ?? "customer").toLowerCase() !== "customer") return;

    const mobile = normalizeLeadMobile(String(profile.mobile ?? ""));
    const name = String(profile.full_name ?? "").trim() || "Customer";

    // A customers row, never overwriting one that exists.
    const { data: customer } = await supabase.from("customers").select("id").eq("id", input.userId).maybeSingle();
    if (!customer) {
      const { data: authUser } = await supabase.auth.admin.getUserById(input.userId);
      const email = String(authUser?.user?.email ?? "");
      await upsertCustomerProfile({
        userId: input.userId,
        fullName: name,
        // The internal WhatsApp login email is not a real address.
        email: email.endsWith(".invalid") ? "" : email,
        mobile: isValidLeadMobile(mobile) ? mobile : String(profile.mobile ?? ""),
        address: "",
        pincode: String(profile.pincode ?? ""),
        city: String(profile.city ?? ""),
        district: String(profile.district ?? ""),
        state: String(profile.state ?? ""),
      });
    }
    await ensureCustomerCode({ customerId: input.userId, mobile, name });

    if (!isValidLeadMobile(mobile)) return;

    const { data: recent } = await supabase
      .from("leads")
      .select("id, pipeline_stage")
      .eq("mobile_normalized", mobile)
      .order("last_activity_at", { ascending: false })
      .limit(5);
    const open = (recent ?? []).find((row) => !CLOSED_STAGES.has(String(row.pipeline_stage ?? "")));

    let leadId = open?.id ? String(open.id) : null;
    if (!leadId) {
      const created = await ingestLead({
        source: "website",
        name,
        mobile,
        service: input.serviceTitle,
        message: `Website: ${input.serviceTitle} ka apply page khola`,
        campaignAttribution: "apply_page",
        externalId: `apply_visit:${input.userId}:${input.serviceSlug}`,
      });
      if (!created.ok) return;
      leadId = created.leadId;
    }

    const now = new Date().toISOString();
    const fromStage = String(open?.pipeline_stage ?? "new");
    const advance = EARLY_STAGES.has(fromStage);
    await supabase
      .from("leads")
      .update({
        service: input.serviceTitle,
        ...(advance ? { pipeline_stage: "service_selected" } : {}),
        last_activity_at: now,
        updated_at: now,
      })
      .eq("id", leadId);
    if (advance) {
      await supabase.from("lead_stage_history").insert({
        lead_id: leadId,
        from_stage: fromStage,
        to_stage: "service_selected",
        changed_by: null,
        changed_by_system: true,
        note: `Apply page: ${input.serviceTitle}`,
        metadata: { source: "apply_page", service_slug: input.serviceSlug },
      });
      await supabase.from("lead_activities").insert({
        lead_id: leadId,
        activity_type: "note",
        body: `Customer ne website par ${input.serviceTitle} ka apply page khola.`,
        actor_role: "system",
        metadata: { source: "apply_page", service_slug: input.serviceSlug },
      });
    }
  } catch (error) {
    console.error("[apply-visit] failed", { message: error instanceof Error ? error.message : "unknown" });
  }
}
