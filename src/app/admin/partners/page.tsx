import { redirect } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/admin-shell";
import { AdminScreenDirectory } from "@/components/admin/admin-screen-directory";
import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * The front door to the partner side.
 *
 * A directory and nothing else, deliberately. Every screen it lists already
 * existed and already worked; what was missing was a place that says what is
 * in it. The Customer / Partners-&-Staff switcher this page used to anchor is
 * gone — the nav is one list now — so it is a directory of the two partner
 * sections rather than the home of a workspace you had to be inside.
 */
export default async function AdminPartnersHomePage() {
  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);

  if (!user) redirect("/admin/login");
  if (!isAdminRole(role)) redirect("/admin/login");

  return (
    <div>
      <AdminPageHeader
        eyebrow="DC Partners"
        title="Partner screens"
        description="DC Partners, what they earn, and where your branches are — every partner screen on one page. The whole panel is in the sidebar; press Ctrl+K to jump to any screen by name."
      />
      <AdminScreenDirectory groupIds={["partners", "earnings"]} label="Partner" />
    </div>
  );
}
