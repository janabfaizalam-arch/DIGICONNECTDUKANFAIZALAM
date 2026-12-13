import type { Metadata } from "next";

import { AuthScene } from "@/components/auth/ui";
import { CustomerEmailLoginFlow } from "@/components/auth/customer-email-login-flow";
import { getSafeNext } from "@/lib/safe-next";

export const metadata: Metadata = { title: "Sign in" };

export default async function CustomerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; redirect?: string }>;
}) {
  const { error, redirect } = await searchParams;
  // Only a path on this site; "/" means "no preference" (the dashboard).
  const next = getSafeNext(redirect ?? null);

  return (
    <AuthScene eyebrow="Customer Access">
      <CustomerEmailLoginFlow initialError={error} redirectTo={next === "/" ? undefined : next} />
    </AuthScene>
  );
}
