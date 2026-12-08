import { NextResponse } from "next/server";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { selectPartnerAudience } from "@/lib/whatsapp/partner-daily-broadcast";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * A list the operator can pick instead of typing one.
 *
 * Reaching every DC partner used to mean pasting 98 numbers in by hand, with
 * their names beside them if the message was to be personal — which is most
 * of why the broadcast screen was unusable. The list the panel already holds
 * is the list they were copying.
 *
 * Returned in the same `number, name` shape the composer's box accepts, so
 * what arrives is editable text rather than a hidden selection: the operator
 * can still delete a row, and can see exactly who is about to be written to.
 *
 * Built with the same function the 9am run uses, so the count shown here is
 * the count that run reaches.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !isAdminRole(await getCurrentUserRole(user))) {
    return NextResponse.json({ ok: false, error: "Admin access required." }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ ok: false, error: "Service unavailable." }, { status: 503 });

  const { data, error } = await supabase
    .from("agency_partners")
    .select("id, full_name, mobile, whatsapp, status")
    .eq("status", "active");

  if (error) {
    return NextResponse.json({ ok: false, error: `Partners could not be read: ${error.message}` }, { status: 500 });
  }

  const audience = selectPartnerAudience(data ?? []);

  return NextResponse.json({
    ok: true,
    audiences: [
      {
        id: "dc-partners",
        label: "All DC Partners",
        count: audience.recipients.length,
        rows: audience.recipients.map((recipient) => `${recipient.local}, ${recipient.name}`).join("\n"),
        // Said plainly rather than hidden, so a missing partner has a reason.
        setAside: {
          noNumber: audience.unreachable,
          noName: audience.unnamed,
          duplicate: audience.duplicates,
        },
      },
    ],
  });
}
