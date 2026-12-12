# WhatsApp Automation Platform V2 — Phase 1 Audit

Date: 2026-12-11 · Scope: read-only audit of `main` @ `c5480d6`. No production code changed, no migration applied.

> Method: static reading of `src/`, `supabase/migrations/`, `vercel.json`. The live Supabase schema was **not** queried and
> the test suite was **not** run (dependencies are not installed in this container). Both are listed as open items in §8.

---

## 1. Repository audit summary

| Area | Finding |
|---|---|
| Stack | Next.js 15 App Router, React 19, Supabase (`@supabase/ssr`, service-role admin client), Tailwind, Vitest + Playwright, Vercel (8 crons). |
| WhatsApp provider | **Meta Cloud API is already the live provider** (`src/lib/whatsapp/meta-cloud.ts`, Graph `v23.0`). AiSensy is legacy (still the column *default* of `whatsapp_messages.provider`). |
| WhatsApp code size | ~6.5k lines in `src/lib/whatsapp/**`, ~1.2k in `src/lib/communications/**`, plus webhook, inbox APIs and admin UI. Contract/unit tests exist for nearly every module. |
| Maturity | Webhook, signature check, outbox with lease/retry, Shared Inbox with realtime, templates admin, broadcast, OTP, ad attribution, one Flow parser are **already built**. V2 is an *extension*, not a greenfield build. |
| AI | Gemini (`@google/genai`) is used for photo edits and service copy only. **No conversational AI / chatbot exists.** |
| Roles | 3-role model (`admin` / `agency_partner` / `customer`). `staff`, `team`, `employee`, `processor` all collapse to `admin` (`src/lib/crm/permissions-core.ts`). DB: `public.is_admin_role()`. No agent vs. supervisor distinction. |

## 2. Existing architecture

```mermaid
flowchart LR
  Meta[(Meta Cloud API)] -- "POST webhook\nX-Hub-Signature-256" --> WH["/api/webhooks/meta-whatsapp"]
  WH -->|statuses| DS["communications/delivery-status\napplyProviderDeliveryEvent"]
  WH -->|statuses| ISE["inbox-storage\nrecordSharedInboxStatusEvent"]
  WH -->|messages| CRMIN["crm/whatsapp-inbound\nrecordInboundWhatsAppMessage"]
  WH -->|messages| INB["inbox-storage\nrecordInboundInboxMessage"]
  CRMIN --> LEADS[(leads · lead_activities\nlead_ingestion_keys)]
  CRMIN -->|STOP| PREF[(customer_communication_preferences\n+ _history)]
  INB --> CONV[(whatsapp_conversations)]
  INB --> MSG[(whatsapp_messages)]
  INB -->|nfm_reply| FLOW["inbox-flow\nsyncFlowResponseToCrm"] --> LEADS
  INB -->|STOP/START| WCC[(whatsapp_contact_consents)]
  INB --> NOTIF[(admin_notifications)]
  ISE --> EVT[(whatsapp_message_events)]
  DS --> MSG
  DS --> CDE[(communication_delivery_events)]

  subgraph Outbound
    APP["application-notify / walk-in / invoices\nrenewals / partner greeting / broadcast"] --> ENQ["communications/enqueue"] --> MSG
    CRON["cron /api/cron/comms-outbox (every min)"] --> PROC["communications/processor\nclaim_communication_outbox RPC"] --> AD["provider-adapter (meta)"] --> Meta
    ADMIN["Admin Shared Inbox"] --> SEND["inbox-send\n24h window + consent"] -->|direct, synchronous| Meta
  end

  ADMINUI["/admin/whatsapp-inbox · /admin/whatsapp\n/admin/communications"] -->|Supabase realtime| CONV
  AUTO["automation/processor\ncrm_automation_events"] --> ENQ
```

## 3. Existing WhatsApp module inventory

### 3.1 Library (`src/lib`)
| File | Responsibility | Reuse in V2 |
|---|---|---|
| `whatsapp/meta-cloud.ts` | Config loader, template/text payload builders, `postMetaMessage`, Graph helper, template fetch, identity check, `verifyMetaSignature` (HMAC-SHA256, timing-safe), `parseMetaInboundMessages` (text, button, interactive, nfm_reply, media, location, contacts, reaction, referral), `parseMetaStatusEvents`. | **Core — extend** (interactive list/button/flow send payloads, keep reply IDs). |
| `whatsapp/client.ts` | `sendWhatsAppTemplate`, `sendWhatsAppText`, OTP send, secret redaction, phone masking. In-memory duplicate-send guard. | Reuse; replace in-memory dedupe with DB idempotency for bot sends. |
| `whatsapp/inbox-storage.ts` | Inbound → `whatsapp_conversations` / `whatsapp_messages`, unread RPC, CTWA ad source, Flow submission, STOP/START into `whatsapp_contact_consents`, admin notification; status events → `whatsapp_message_events`. | **Core — extend** (bot hand-off state, routing). |
| `whatsapp/inbox-send.ts` | Agent reply: 24 h service window check, marketing opt-out check, text/template send, persists outbound row. | Reuse for human agent + bot replies. |
| `whatsapp/inbox-ops.ts` | List/filter conversations, detail, messages, update status/assignee, unread count. | Reuse; add `bot`/`handover` filters. |
| `whatsapp/inbox-crm.ts` | Find/search/create/link CRM customer from a conversation. | Reuse. |
| `whatsapp/inbox-flow.ts` | Parses **one** hard-coded Flow (`FLOW_CUSTOMER_SUPPORT_ID = 1616611156369254`) and maps it to a lead. | Generalise into config-driven Flow registry. |
| `whatsapp/inbox-notifications.ts` | Browser chime / notification dedupe (client). | Reuse. |
| `whatsapp/application-notify.ts`, `templates.ts`, `template-registry.ts`, `types.ts` | Application lifecycle template notifications + template matrix. | Reuse. |
| `whatsapp/template-admin.ts`, `template-draft.ts`, `template-status.ts` | Create/delete/list Meta templates, draft validation, status report vs Meta. | Reuse for Phase 8. |
| `whatsapp/broadcast-core.ts`, `broadcast-send.ts`, `partner-daily-broadcast.ts`, `partner-greeting-template.ts` | Broadcast planning (cap 500), consent scopes, partner daily greeting. | Reuse. |
| `whatsapp/ad-source.ts` | Known CTWA ad id → label map. | Reuse. |
| `crm/whatsapp-inbound.ts` | Inbound → lead (open lead timeline or `ingestLead`), idempotent on wamid via `lead_ingestion_keys`, STOP → promotional opt-out. | **Core — the CRM integration point.** |
| `communications/*` | Canonical outbox: `enqueue.ts` (consent gating), `processor.ts` (lease claim, backoff), `provider-adapter.ts`, `delivery-status.ts`, `outbox-ops.ts` (retry/cancel/resend), `drain-now.ts`. | **Core — durable send queue.** |
| `automation/*` | `crm_automation_events` producers (status change, assignment, follow-up due), rules, processor, alerts, daily summary. | Reuse for Phase 8 automation triggers. |
| `whatsapp-automation.ts`, `whatsapp.ts`, `whatsapp-auth.ts` | Legacy notification trigger (`system_events`), wa.me link builders, OTP hash helpers. | Leave as-is. |
| `ai/gemini.ts`, `ai/service-copy.ts` | Gemini client, error classification, redaction, env-selectable text model. | Reuse client pattern for chatbot. |

### 3.2 API routes
- `api/webhooks/meta-whatsapp` (GET verify, POST events) + `route.test.ts`
- `api/admin/whatsapp-inbox/{conversations, conversations/[id], [id]/messages, [id]/customer, media/[id], unread-count, assignees}`
- `api/admin/whatsapp/{templates, broadcast, audiences}`
- `api/admin/communications`, `api/admin/communications/[id]`
- `api/admin/applications/[id]/whatsapp`, `api/admin/invoices/[id]/whatsapp`, `api/admin/crm/walk-in-application/resend-whatsapp`
- `api/admin/diagnostics/otp-*`, `api/auth/*/otp/*`
- Crons: `comms-outbox` (every minute), `partner-daily-greeting`, `renewal-reminders`, `lead-followups-due`*, `automation-events`* (*route exists, not scheduled in `vercel.json`).

### 3.3 Admin UI
- `/admin/whatsapp-inbox` → `components/admin/whatsapp-inbox/*` (list, thread, customer drawer, template picker, realtime hook)
- `/admin/whatsapp`, `/admin/whatsapp/templates`, `/admin/whatsapp/broadcast` → `components/admin/whatsapp/**` (workspace, health report, template manager, broadcast panel)
- `/admin/communications` (outbox ops)

## 4. Existing database schema mapping

| Table | Created in | Purpose | Key constraints | RLS |
|---|---|---|---|---|
| `whatsapp_messages` | `20260727120000`, extended `20260805160000`, `20260929090000`, `20261118120000` | **Single store for outbox *and* inbox messages** (application_id, recipient, status, provider, purpose, lead_id, classification, consent_basis, attempts, lease, conversation_id, meta_message_id, direction, message_type, body, media_*, sender_type incl. `bot`, raw_metadata) | unique `idempotency_key` (partial), unique `meta_message_id` (partial) | admin only |
| `whatsapp_conversations` | `20261118120000` | One thread per `wa_id`; status open/pending/resolved/archived; `assigned_to`; `metadata` (ad source) | unique `wa_id` | admin only, realtime |
| `whatsapp_message_events` | `20261118120000` | Idempotent delivery events | unique `(meta_message_id, event_type)` | admin only |
| `whatsapp_contact_consents` | **pre-existing outside migrations**, reconciled by `20261205064500` | per phone + scope (`service`/`marketing`/`all`) consent with evidence | unique `(phone_number, consent_scope)` | admin only |
| `communication_delivery_events` | `20260805160000` | provider event log for outbox | — | admin select |
| `customer_communication_preferences` (+ `_history`, immutable) | `20260805160000` | per-customer promotional/transactional consent | PK `customer_id` | admin |
| `communication_ops_audit` | `20260805160000` | retry/cancel/resend audit | — | admin |
| `leads`, `lead_activities`, `lead_stage_history`, `lead_assignment_history`, `lead_ingestion_keys` | `20260805130000` | Canonical CRM leads, timeline, idempotency | unique ingestion key | admin / scoped |
| `lead_follow_ups` | `20260805150000` | follow-ups | — | — |
| `crm_automation_events`, `crm_automation_executions`, `crm_ops_alerts`, `crm_daily_summaries` | `20260805170000` | automation event bus | — | admin |
| `auth_otps` | `20260702120000` | WhatsApp OTP | — | — |
| `crm_leads` | `20260710000000_v5_enterprise_crm_saas` | **Legacy/parallel** lead table, still read by `api/admin/crm/leads` | — | — |

RPCs: `claim_communication_outbox` (service_role), `increment_whatsapp_conversation_unread` (service_role), `is_admin_role()`.

## 5. CRM integration mapping

| Event | Today | Target V2 |
|---|---|---|
| First inbound message from unknown number | `crm/whatsapp-inbound` → `ingestLead(source:"whatsapp")`, ad attribution `meta_ctwa_ad:<id>` | Keep. Add service/intent from bot to lead `service`. |
| Inbound from number with open lead | `lead_activities` row `whatsapp_inbound` | Keep. |
| Flow submission | `inbox-flow.syncFlowResponseToCrm` → lead (one hard-coded flow) | Generic: Flow definition declares `lead_field_map` per service. |
| Conversation ↔ customer | `whatsapp_conversations.customer_id`, `inbox-crm` link/create | Also store `lead_id` on conversation (column missing today). |
| Opt-out (STOP) | Written to **two** stores: `customer_communication_preferences` (only if customer exists) and `whatsapp_contact_consents` (by phone) | One consent service reading/writing both until consolidated. |
| Outbound consent gate | `enqueue.ts` checks `customer_communication_preferences`; `inbox-send.ts` checks `whatsapp_contact_consents` | Same single consent service for both. |
| Application status → WhatsApp | `application-notify` / automation producers → outbox | Keep. |

## 6. Missing functionality report (gap vs. V2 spec)

| # | Requirement | Status | Gap |
|---|---|---|---|
| 8 | Webhook signature verification | ✅ Done | HMAC over raw body, timing-safe. Minor: hard-coded phone-number IDs in route; accepts all inbound if `META_WHATSAPP_PHONE_NUMBER_ID` unset. |
| 9 | Idempotent webhook + durable queue | ⚠️ Partial | Idempotent per wamid ✔; outbound outbox durable ✔. **Inbound is processed inline** in the request — no raw-event store, no replay, partial failure (CRM ok / inbox fail) relies on Meta retry. Bot replies would need a durable inbound job queue. |
| 10 | Flow encryption/decryption (data-exchange endpoint) | ❌ Missing | No RSA/AES-GCM endpoint, no Flow private key handling. Only `nfm_reply` completion messages are parsed. |
| 11 | Service-specific configurable Flow definitions | ❌ Missing | One hard-coded flow id (duplicated constant in two files). |
| 3 | Rule-based chatbot / intent detection | ❌ Missing | No keyword/menu engine; interactive reply **IDs are dropped** (only titles kept). |
| 3 | AI responder + guardrails | ❌ Missing | Gemini client exists; no prompt, KB, PII filter, confidence threshold, cost limits. |
| 14 | Human handover | ⚠️ Partial | Inbox, assignment, status exist. No `bot_state`/`handover_reason`, no "pause bot while agent active", no SLA/escalation. |
| 12 | Automatic CRM lead creation | ✅ Done | Extend with service/intent fields. |
| 13 | Consent / opt-out | ⚠️ Partial | Works but split across two tables with different keys; no consent capture on first contact; START only updates one store. |
| 15 | Role-based access + RLS | ⚠️ Partial | RLS admin-only on all WA tables ✔. No granular roles (agent / supervisor / bot-admin); all staff = admin. |
| 8 (Phase) | Template & automation engine | ⚠️ Partial | Template admin + automation events exist; no WhatsApp-specific rule builder (trigger → template). |
| 9 (Phase) | Admin Flow Builder + analytics | ❌ Missing | No UI for flows/bot rules; no bot/inbox analytics (FRT, resolution, deflection). |
| 16 | Tests | ⚠️ Partial | Good unit/contract coverage; no E2E for inbox/bot; RLS integration test exists generally. |
| 17 | Payments disabled | ✅ | No WhatsApp Pay code. Razorpay is separate; V2 will not touch it. |
| — | Media persistence | ⚠️ | Media streamed from Meta on demand; `media_storage_path` unused; Meta media URLs expire (~30 days). |

## 7. File-level implementation plan (proposed, not started)

All new code additive; existing exports kept stable.

**Phase 2 — Cloud API & webhook engine**
- `supabase/migrations/2026121X_whatsapp_v2_inbound_queue.sql` — `whatsapp_webhook_events` (raw, signature-verified payload hash, status, attempts, lease) + `claim_whatsapp_webhook_events` RPC (service_role).
- `src/app/api/webhooks/meta-whatsapp/route.ts` — after verification: persist raw event, then run the existing handlers (unchanged behaviour), mark processed. Remove hard-coded IDs → env `META_WHATSAPP_ALLOWED_PHONE_IDS`.
- `src/lib/whatsapp/webhook-queue.ts` (+ test), `src/app/api/cron/whatsapp-inbound/route.ts` for retries.
- `meta-cloud.ts` — keep `interactiveReplyId`; add `buildMetaInteractivePayload` (buttons, list, flow).

**Phase 3 — Chatbot / intent / AI**
- Migration: `whatsapp_bot_sessions` (conversation_id, state, context jsonb, paused_until, handover_reason), columns `whatsapp_conversations.bot_mode`, `lead_id`.
- `src/lib/whatsapp/bot/{engine.ts, rules.ts, intents.ts, ai-responder.ts, guardrails.ts}` + tests. AI behind feature flag `WHATSAPP_AI_ENABLED`, off by default.

**Phase 4–5 — Flow engine & service flows**
- Migration: `whatsapp_flow_definitions` (service_slug, meta_flow_id, version, screens jsonb, lead_field_map, active), `whatsapp_flow_sessions` (flow_token, conversation_id, data, expires_at).
- `src/app/api/whatsapp/flows/data-exchange/route.ts` — RSA-OAEP(SHA-256) key unwrap + AES-128-GCM decrypt/encrypt, health-check `ping`, signature check.
- `src/lib/whatsapp/flows/{crypto.ts, registry.ts, handlers/*.ts}`; replace hard-coded id in `inbox-flow.ts`/`inbox-storage.ts` with registry lookup (fallback to current constant).

**Phase 6 — CRM**: extend `crm/whatsapp-inbound.ts` + `inbox-flow.ts` to write service/intent; no new lead table.

**Phase 7 — Handover**: `src/lib/whatsapp/handover.ts`; inbox UI badge + "Return to bot" action in `inbox-chat-thread.tsx`; `inbox-ops.ts` filters.

**Phase 8 — Templates & automation**: `whatsapp_automation_rules` table; producer in `src/lib/automation/producers/whatsapp-*.ts`; reuse `enqueue.ts`.

**Phase 9 — Admin builder & analytics**: `/admin/whatsapp/flows`, `/admin/whatsapp/bot`, `/admin/whatsapp/analytics`; SQL views for metrics.

**Cross-cutting — consent & RBAC**: `src/lib/whatsapp/consent.ts` (single read/write API over both stores); migration adding `whatsapp_agent`, `whatsapp_supervisor` capabilities via existing `permissions-core.ts` (no new role column until approved).

## 8. Risk assessment and migration plan

| Risk | Severity | Mitigation |
|---|---|---|
| **Schema drift** — `whatsapp_contact_consents` existed in prod before its migration; other tables may too. | High | Before any V2 migration: run `list_tables`/`information_schema` diff against migrations (read-only). Use `if not exists` / guarded `do $$` blocks only. |
| Webhook change breaks live inbound / CRM lead creation | High | Phase 2 keeps handlers identical; raw-event persistence added in front behind `WHATSAPP_WEBHOOK_QUEUE=on` flag; route tests extended first. |
| Bot replying while a human is mid-conversation | High | Bot disabled by default; per-conversation `bot_mode`; any staff reply pauses bot. |
| AI hallucinating fees, eligibility or legal advice | High | Answer only from approved KB, no prices unless from DB, confidence threshold → handover, PII redaction in prompts, audit log of every AI reply. |
| Flow private key exposure | High | Key only in Vercel env (`WHATSAPP_FLOW_PRIVATE_KEY`, encrypted passphrase), never in DB/logs; rotation runbook. |
| Duplicate consent stores disagree | Medium | Single consent service; opt-out wins on conflict; later consolidation migration after approval. |
| Meta 24 h window / template category violations → number quality drop | Medium | Existing `checkServiceWindow` reused for bot; marketing only via approved templates + consent. |
| Coarse RBAC (all staff = admin) exposes customer documents | Medium | Media proxy already admin-gated; add capability checks for new routes; do not send documents via bot. |
| Vercel function timeout on inline processing | Medium | Durable inbound queue + cron drain (Phase 2). |
| Legacy `crm_leads` table still read by `api/admin/crm/leads` | Low | Out of scope; do not write to it. |

**Migration rules for all phases**
1. Additive only (new tables/columns/indexes; nullable or defaulted). No renames/drops of live columns.
2. Each file contains a `-- ROLLBACK:` block (drop new objects only; never delete message history).
3. RLS enabled on every new table; service-role-only RPCs with `set search_path = ''`.
4. Apply order: local → Supabase branch/staging → production, only after user approval per phase.
5. Feature flags gate every new runtime path; flag off = today's behaviour.

## 9. Completed vs pending

| Item | Status |
|---|---|
| Phase 1 audit (this document) | ✅ Done |
| Live DB schema diff vs migrations | ✅ Done (read-only) — see PHASE2_WEBHOOK_ENGINE.md §1 |
| Baseline test run (WhatsApp, communications, CRM, webhook, inbox) | ✅ 36 files / 452 tests passed |
| Phase 2 | ✅ Code + tests; migrations applied live 2026-12-11 — see PHASE2_WEBHOOK_ENGINE.md |
| Phase 3 | ✅ Code + tests; migration applied live 2026-12-11 (bot still off) — see PHASE3_CHATBOT.md |
| Phase 4 | ✅ Flow engine code + tests; migration applied live 2026-12-12; no Flow definitions seeded — see PHASE4_FLOW_ENGINE.md |
| Phase 5 (PAN, ITR) | ✅ Code + tests; no migration; nothing installed live yet (needs Meta Flow ids) — see PHASE5_SERVICE_FLOWS.md |
| Phase 5 (other services) | ⏳ Not started |
| Phases 6–10 | ⏳ Not started |

## 10. Open decisions for the owner
1. ~~AI provider~~ → **Gemini** (owner decision, 2026-12-11).
2. ~~Which services get Flows first~~ → **PAN and ITR** (owner decision, 2026-12-12).
3. ~~Granular WhatsApp roles~~ → **admin-only** for V2 (owner decision, 2026-12-12).
4. PAN is not in the live services catalogue (removed by migration 20260520183000). Re-enable it before publishing the PAN Flow?
4. ~~Live schema inspection~~ → approved and done.
