import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { sendFlowToConversation } from "@/lib/whatsapp/flows/send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({ flowKey: z.string().regex(/^[a-z0-9][a-z0-9_]{1,62}$/) });

/** Staff: send the published version of a Flow (by key) into this conversation. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rate = checkRateLimit(`admin-inbox-flow:${getClientIp(request)}`, 30, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);
  if (!user || !isAdminRole(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid conversation ID" }, { status: 400 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Invalid flowKey" }, { status: 400 });

  const result = await sendFlowToConversation({
    flowKey: parsed.data.flowKey,
    conversationId: id,
    requestedBy: `staff:${user.id}`,
  });
  if (!result.ok) return NextResponse.json({ ok: false, error: result.reason }, { status: result.status });
  return NextResponse.json({ ok: true, sessionId: result.sessionId, messageId: result.messageId });
}
