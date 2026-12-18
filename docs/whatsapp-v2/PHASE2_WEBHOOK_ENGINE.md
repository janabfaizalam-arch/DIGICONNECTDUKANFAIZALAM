# WhatsApp V2 — Phase 2: Cloud API & webhook engine

Status: code complete and tested in this branch. **Both migrations applied to production on 2026-12-11** (owner
approved; live versions `20261211045912`, `20261211050148`, repo files renamed to match). New runtime paths are
off until `WHATSAPP_WEBHOOK_QUEUE=on`.

## 1. Live schema check (read-only, 2026-12-11)

Run against Supabase project `oqcudhmnsmqwlfzlrvfw` with `information_schema`, `pg_indexes`, `pg_policies`,
`pg_proc` and the migration history. No writes.

| Finding | Impact | Action in this phase |
|---|---|---|
| `20261118120000_whatsapp_shared_inbox.sql` is **not** in the live migration history; the Shared Inbox tables were created another way. | Repo ≠ production. | `20261211045912_whatsapp_inbox_schema_reconcile.sql` adds the production columns to repo-built databases; a no-op on production. |
| Live `whatsapp_conversations` has `last_message_preview`, `lead_id`, `tags`; **no `last_message`**. | **Bug:** Inbox search filtered on `last_message` → PostgREST error → search returned an error. **Bug:** agent replies wrote `last_message` → update failed silently → conversation preview/time did not move after a staff reply. | Fixed (`conversation-columns.ts`, `inbox-ops.ts`, `inbox-send.ts`). |
| Live `increment_whatsapp_conversation_unread` writes `last_message_preview` (repo version writes `last_message`). | Inbound path already worked through a fallback. | Untouched. |
| Live RLS on WA tables: admin + `profiles.role in (super_admin, admin, staff)`; `whatsapp_messages` admin only. | Matches the 3-role model. | None. |
| 35 repo migrations have no live entry with the same version; 15 live versions have no repo file (mostly the same migrations applied through the dashboard/MCP under a new timestamp). | Version drift makes `supabase db push` unsafe. | Documented. Apply V2 migrations one by one, by name, after review. |
| Live volume: 34 conversations, 53 inbound messages (52 in the last 7 days), last inbound 2026-12-10. Outbox: 0 pending. | Inbox is live and in use. | Webhook behaviour kept identical with the flag off. |

## 2. What changed

| File | Change |
|---|---|
| `src/lib/whatsapp/webhook-handler.ts` (new) | The webhook's processing (statuses → outbox + inbox events; inbound → CRM lead + Shared Inbox), moved out of the route unchanged so the route and the retry cron share it. Allowed phone-number IDs: env `META_WHATSAPP_ALLOWED_PHONE_NUMBER_IDS` (comma separated), defaulting to the two IDs previously hard-coded. |
| `src/lib/whatsapp/webhook-queue.ts` (new) | Durable inbound queue: persist → process → finish (owner-checked), backoff 30 s → 1 h, 8 attempts, then `dead` + critical `crm_ops_alerts` row. Purges processed rows after 30 days. |
| `src/app/api/webhooks/meta-whatsapp/route.ts` | Uses the handler. Flag off: identical responses (500 on a storage failure so Meta redelivers). Flag on: payload stored first; 200 once stored; duplicates (byte-identical body) acknowledged without re-processing; if the store itself is down it processes inline and keeps the old 500 behaviour. Logs counts and reason codes only. |
| `src/app/api/cron/whatsapp-webhook-events/route.ts` (new) + `vercel.json` | Retry cron every 5 min, Bearer `COMMS_CRON_SECRET`/`CRON_SECRET`. Returns `skipped: queue_disabled` without touching the DB while the flag is off. |
| `src/lib/whatsapp/meta-cloud.ts` | `MetaInboundMessage.replyId` (button/list/quick-reply id). New builders `buildMetaButtonsPayload`, `buildMetaListPayload`, `buildMetaFlowPayload` enforcing Meta's limits (`MetaPayloadError`). |
| `src/lib/whatsapp/inbox-storage.ts` | Stores `reply_id` in `whatsapp_messages.raw_metadata` (for the Phase 3 bot). |
| `src/lib/whatsapp/conversation-columns.ts` (new), `inbox-send.ts`, `inbox-ops.ts` | Drift bug fixes above. Inbox search also strips PostgREST filter characters `, ( ) . : *` from the query. |
| `src/test/fake-supabase.ts` | Unique key for `whatsapp_webhook_events.payload_sha256`; `lt`/`gt` compare ISO timestamps as text (was numeric only). |
| `supabase/migrations/20261211045912_whatsapp_inbox_schema_reconcile.sql` | Additive, no-op on production. |
| `supabase/migrations/20261211050148_whatsapp_webhook_events.sql` | New table + `claim_whatsapp_webhook_events` RPC (service_role only, `search_path ''`, `for update skip locked`). RLS: admin select only. |

## 3. API contracts

### `POST /api/webhooks/meta-whatsapp`
| Case | Flag off | Flag on |
|---|---|---|
| Missing `META_APP_SECRET` | 503 | 503 |
| Bad/missing `X-Hub-Signature-256` | 401 | 401 (nothing stored) |
| Body > 256 KB | 413 | 413 |
| Invalid JSON | 400 | 400 |
| Processed | 200 `{ok, statuses, statusesUpdated, inbound}` | same |
| Inbound could not be stored | 500 (Meta retries) | 200; event `failed`, retried by cron |
| Byte-identical redelivery | processed again (idempotent on wamid) | 200 `{ok:true, duplicate:true}` |
| Event store unavailable | — | processed inline; 500 on failure |

### `GET|POST /api/cron/whatsapp-webhook-events`
`Authorization: Bearer <secret>` required (401 otherwise; secret in the query string is refused). 503 if no secret
is configured. 200 `{ok, skipped:"queue_disabled"}` with the flag off; 200 `{ok, summary:{claimed, processed, failed, dead, purged}}`;
500 when the claim RPC fails.

### `claim_whatsapp_webhook_events(p_batch_size int, p_worker_id text, p_lease_seconds int = 120)`
service_role only. Marks rows at `max_attempts` as `dead`, then claims up to 50 rows that are `failed` and due, or
`processing` with an expired lease; increments `attempts`; returns them.

## 4. Test report

| Suite | Result |
|---|---|
| Baseline before changes (WhatsApp, communications, CRM, webhook, inbox) | 36 files, 452 tests passed |
| New: `webhook-queue.test.ts` (10), `meta-interactive.test.ts` (9), `webhook-queue-migration.contract.test.ts` (5), cron `route.test.ts` (4), webhook `route.test.ts` +6 | all passed |
| Full `npx vitest run` after changes | 244 files passed, 1 skipped; 3,308 tests passed, 33 skipped |
| `npx tsc --noEmit` | clean |
| `next lint` on changed folders | clean |
| Migrations on local PostgreSQL 16 (repo-shaped and production-shaped `whatsapp_conversations`, each applied twice) | applied cleanly and idempotently; claim RPC claimed only due/expired rows, marked maxed rows dead; `anon` denied; bad hash rejected |

Not tested: a real Meta delivery against the queue (needs the migration applied and the flag on in a preview).

## 5. Rollout (each step needs owner approval)

1. Merge this PR. Flag off → production webhook behaves as today; the new cron answers `queue_disabled`. The two Inbox bug fixes take effect.
2. ✅ Done 2026-12-11 — applied `20261211045912_whatsapp_inbox_schema_reconcile.sql` (no-op on production) and `20261211050148_whatsapp_webhook_events.sql`.
3. Optional: set `META_WHATSAPP_ALLOWED_PHONE_NUMBER_IDS` (same two IDs as today, or the real list).
4. Set `WHATSAPP_WEBHOOK_QUEUE=on` in Vercel Preview, send test messages, check `whatsapp_webhook_events`; then Production.
5. Watch `crm_ops_alerts` for `whatsapp_webhook_dead`.

## 6. Rollback

- Runtime: unset `WHATSAPP_WEBHOOK_QUEUE` → old behaviour immediately (no deploy needed beyond the env change/redeploy).
- Code: revert the PR. The Inbox bug fixes would return with it.
- Database: `drop function if exists public.claim_whatsapp_webhook_events(integer, text, integer); drop table if exists public.whatsapp_webhook_events;`
  The reconcile migration must **not** be rolled back on production (its columns pre-date it and hold live data).

## 7. Pending (next phases)

- Phase 3 chatbot (Gemini, per owner decision) will use `replyId` and the interactive builders; sends must check the 24 h window.
- Flow data-exchange endpoint + encryption (Phase 4).
- Decisions still open: which services get Flows first; separate WhatsApp agent/supervisor roles.
