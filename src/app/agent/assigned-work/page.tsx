import { redirect } from "next/navigation";

// There is no assignment step any more: the owner handles every application
// directly, so old "Assigned Work" links land on the applications list.
export default function AgentAssignedWorkPage() {
  redirect("/dc-partner/applications");
}
