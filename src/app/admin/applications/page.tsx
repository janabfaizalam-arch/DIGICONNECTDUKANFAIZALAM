import { redirect } from "next/navigation";

import { AdminApplications } from "@/components/portal/admin-applications";
import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { getAdminApplicationRows } from "@/lib/admin-applications";
import { isApplicationViewKey } from "@/lib/admin/application-views";

export const dynamic = "force-dynamic";

export default async function AdminApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    view?: string;
    status?: string;
    payment?: string;
    agent?: string;
    range?: string;
    page?: string;
  }>;
}) {
  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);

  if (!user) {
    redirect("/login");
  }

  if (!isAdminRole(role)) {
    redirect("/dashboard");
  }

  const { q, view, status, payment, agent, range, page } = await searchParams;

  /*
    `?view=` is how the tabs work now. `?status=` is kept because other
    screens still link straight to an exact status — the dashboard's queue
    tiles, mostly — and those links should not break just because the tabs
    above them changed shape.
  */
  const activeView = isApplicationViewKey(view) ? view : "all";

  const {
    rows,
    agents,
    viewCounts,
    filterOptions,
    total,
    page: currentPage,
    pageSize,
  } = await getAdminApplicationRows({
    query: q,
    view: activeView,
    status,
    paymentStatus: payment,
    agent,
    dateRange: range,
    page: Number(page ?? 1),
    pageSize: 25,
  });

  return (
    <AdminApplications
      rows={rows}
      agents={agents}
      viewCounts={viewCounts}
      filterOptions={filterOptions}
      total={total}
      page={currentPage}
      pageSize={pageSize}
      initialSearch={q ?? ""}
      initialView={activeView}
      initialPaymentStatus={payment ?? "all"}
      initialAgentId={agent?.startsWith("agent:") ? agent.slice("agent:".length) : agent === "unassigned" ? "none" : "all"}
      initialDateRange={range ?? "all"}
    />
  );
}
