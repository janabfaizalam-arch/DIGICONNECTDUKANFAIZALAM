import { NextResponse } from "next/server";

import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  decryptFlowRequest,
  encryptFlowResponse,
  FlowDecryptError,
  isEncryptedFlowRequest,
  loadFlowPrivateKey,
} from "@/lib/whatsapp/flows/crypto";
import { handleFlowRequest } from "@/lib/whatsapp/flows/engine";
import { supabaseFlowDeps } from "@/lib/whatsapp/flows/store";
import { verifyMetaSignature } from "@/lib/whatsapp/meta-cloud";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * WhatsApp Flows data endpoint (configure this URL as the Flow's endpoint_uri).
 *
 * 1. X-Hub-Signature-256 (HMAC-SHA256 of the raw body with META_APP_SECRET) → 432 if wrong.
 * 2. Decrypt with WHATSAPP_FLOW_PRIVATE_KEY (RSA-OAEP-SHA256 + AES-128-GCM) → 421 if it fails,
 *    so the client re-fetches our public key.
 * 3. The engine answers ping / INIT / BACK / data_exchange; an unknown, expired or used
 *    flow_token → 427 (Meta disables the button).
 * 4. The JSON answer is encrypted with the flipped IV and returned as text/plain.
 *
 * Logs carry the action, event and reason codes only — never answers, tokens or keys.
 * Meta expects an answer within 10 seconds.
 */

const MAX_BODY = 64_000;

function plain(body: string, status = 200) {
  return new NextResponse(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const rate = checkRateLimit(`wa-flow-endpoint:${getClientIp(request)}`, 600, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const appSecret = process.env.META_APP_SECRET?.trim() ?? "";
  const privateKey = loadFlowPrivateKey();
  if (!appSecret || !privateKey) {
    return NextResponse.json({ error: "Flow endpoint not configured." }, { status: 503 });
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  if (!(await verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), appSecret))) {
    console.warn("[wa-flow-endpoint] signature rejected");
    return NextResponse.json({ error: "Invalid signature." }, { status: 432 });
  }

  let envelope: unknown;
  try {
    envelope = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (!isEncryptedFlowRequest(envelope)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  let decrypted;
  try {
    decrypted = decryptFlowRequest(envelope, privateKey);
  } catch (error) {
    const reason = error instanceof FlowDecryptError ? error.message : "unknown";
    console.warn("[wa-flow-endpoint] decrypt failed", { reason });
    return plain("", 421);
  }

  const action = typeof decrypted.body.action === "string" ? decrypted.body.action.slice(0, 20) : "none";
  // A health check needs no database.
  if (action === "ping") {
    return plain(encryptFlowResponse({ data: { status: "active" } }, decrypted.aesKey, decrypted.iv));
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    console.error("[wa-flow-endpoint] database unavailable");
    return plain("", 503);
  }

  let result;
  try {
    result = await handleFlowRequest(decrypted.body, supabaseFlowDeps(supabase));
  } catch (error) {
    console.error("[wa-flow-endpoint] engine failed", { action, error: error instanceof Error ? error.message : "unknown" });
    return plain("", 500);
  }

  if (result.kind === "invalid_token") {
    console.info("[wa-flow-endpoint] token rejected", { action, reason: result.reason });
    return NextResponse.json({ error_msg: "Yeh form ab valid nahi hai. Kripya chat mein naya form maangein." }, { status: 427 });
  }
  if (result.kind === "bad_request") {
    console.warn("[wa-flow-endpoint] bad request", { action, reason: result.reason });
    return plain("", 400);
  }

  console.info("[wa-flow-endpoint] ok", { action, event: result.event });
  return plain(encryptFlowResponse(result.response, decrypted.aesKey, decrypted.iv));
}
