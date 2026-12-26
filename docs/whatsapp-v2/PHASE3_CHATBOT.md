# WhatsApp V2 — Phase 3: Chatbot, intent detection, AI (Gemini)

Status: code complete and tested. Migration `20261211052104_whatsapp_bot.sql` **applied to live on 2026-12-11** (RLS on; anon has no select, authenticated has no insert; all 35 conversations default to `bot_state=active`). The bot itself stays off until `WHATSAPP_BOT_ENABLED=on`.
Everything is off until `WHATSAPP_BOT_ENABLED=on` (rules) and `WHATSAPP_AI_ENABLED=on` (Gemini).

## 1. How a message flows

```mermaid
flowchart TD
  W[Meta webhook, signature verified] --> S[Stored: CRM lead + Shared Inbox]
  S --> R[200 to Meta]
  R --> B{Bot enabled? test number?}
  B -- no --> X[quiet]
  B -- yes --> Q{Skip?\nSTOP/START · Flow reply · reaction/system\nolder than 15 min · already handled\nhanded over · staff replied < 12 h · 8 bot msgs/h}
  Q -- skip --> L[audit row: skipped + reason]
  Q -- go --> I{Intent}
  I -- tapped id / keywords --> RU[Rule reply: welcome, services list,\nservice detail, status, thanks]
  I -- human / complaint --> H[Handover: bot_state = handed_over]
  I -- unknown --> N{Service named?}
  N -- yes --> RU
  N -- no --> A{AI on and under daily limit?}
  A -- yes --> G[Gemini with masked text + catalogue]
  G -- passes guardrails, confidence ≥ 0.6 --> AR[AI text reply]
  G -- handover / unsure / guardrail --> H
  G -- error --> F
  A -- no --> F[Fallback menu; 2nd miss → handover]
```

## 2. Files

| File | What |
|---|---|
| `src/lib/whatsapp/bot/intents.ts` | Pure intent detection: tapped ids (`menu:*`, `svc:<slug>`), then complaint → human → status → services → thanks → greeting keywords (Hinglish/Hindi/English); `matchServiceByText` for "pan card banwana hai". |
| `src/lib/whatsapp/bot/replies.ts` | Pure reply builders (buttons, list, text). Prices and documents only from the catalogue (`getPublicServices()`, the same data the website shows). |
| `src/lib/whatsapp/bot/guardrails.ts` | `redactPii` (Aadhaar, PAN, phone, email, long numbers) before text goes to Gemini; `checkAiReply` blocks unknown ₹ amounts, foreign links, asking for OTP/PIN/passwords or Aadhaar/PAN/bank numbers, promised outcomes, legal/investment/medical advice, empty or over-long replies. |
| `src/lib/whatsapp/bot/ai-responder.ts` | Gemini call: JSON schema output `{reply, handover, confidence, intent, service_slug}`, temperature 0.2, 9 s timeout, model from `WHATSAPP_AI_MODEL` or the existing picker (`textModel` in `ai/service-copy.ts`, now exported). |
| `src/lib/whatsapp/bot/engine.ts` | Orchestration, idempotency claim, skips, rate limit, AI daily limit, sending (stored in `whatsapp_messages` as `sender_type = bot`), handover state, audit. Never throws. |
| `src/lib/whatsapp/webhook-handler.ts` | Returns `botJobs` for newly stored inbound messages (only when the bot is on). |
| `src/app/api/webhooks/meta-whatsapp/route.ts` | Runs bot jobs with `after()` — after Meta has its 200. |
| `src/lib/whatsapp/webhook-queue.ts` | Cron retries run the bot inline (stale messages are skipped by the bot). |
| `supabase/migrations/20261211052104_whatsapp_bot.sql` | `whatsapp_conversations.bot_state/bot_paused_until/handover_reason/handover_at/bot_context`; `whatsapp_bot_interactions` audit table (unique per inbound wamid, RLS admin read). |

## 3. Configuration

| Env | Default | Meaning |
|---|---|---|
| `WHATSAPP_BOT_ENABLED` | off | `on` enables the rule bot. |
| `WHATSAPP_BOT_TEST_NUMBERS` | empty (all) | Comma-separated wa_ids (e.g. `919876543210`); when set, only these get bot replies. |
| `WHATSAPP_AI_ENABLED` | off | `on` lets Gemini answer what rules cannot (needs `GEMINI_API_KEY`, already set for other features). |
| `WHATSAPP_AI_DAILY_LIMIT` | 200 | Gemini calls per IST day, counted from the audit table. |
| `WHATSAPP_AI_MODEL` | auto | Pin a Gemini model. |

Fixed limits (code constants): staff quiet period 12 h, 8 bot messages per chat per hour, ignore messages older than
15 min, hand over after 2 messages in a row that the bot did not understand, AI confidence ≥ 0.6.

## 3a. Coexistence with the VLE bot (main #221)

`main` added a separate VLE/DC-Partner bot (`src/lib/whatsapp/vle-bot.ts`), on by
default (`WHATSAPP_VLE_BOT=off` turns it off). After merging main into this branch:

- `webhook-handler.ts` calls `runVleBot` inline for each newly stored message, exactly as
  main's route did — production behaviour is unchanged.
- When `WHATSAPP_BOT_ENABLED=on`, the V2 bot runs **instead of** the VLE bot for that
  message, so a customer never gets two replies. Turning the flag off restores the VLE bot.
- `meta-cloud.ts` keeps both main's pass-through `buildMetaInteractivePayload` (used by
  the VLE bot) and the validated buttons/list/Flow builders; `replyId` parsing is shared.
- Merging the two bots' menus/intents into one engine is a Phase 4/5 decision for the owner.

## 4. Safety and privacy

- The Shared Inbox always stores the customer's message before the bot runs; the team sees every bot reply in the
  thread (`sender_type = bot`).
- A person taking over is sticky: `bot_state = handed_over` stops the bot for that chat. Any staff reply also silences
  it for 12 h. Returning a chat to the bot is a Phase 7 item (inbox action); until then it is a DB update.
- Only messages inside the 24 h window are answered (the bot only ever replies to a message just received).
- Gemini receives the masked message and the public catalogue — no customer name, phone, application or document data.
  This is a data transfer to Google; enable `WHATSAPP_AI_ENABLED` only once that is acceptable under the privacy policy.
- Application status is looked up only by the sender's own WhatsApp number (`applications.customer_mobile_normalized`),
  shows service name + status only, at most 3.
- The audit table holds reason codes, intent, source, confidence, model and latency — never message text.

## 5. Test report

| Suite | Tests |
|---|---|
| `bot/intents.test.ts` | 20 |
| `bot/guardrails.test.ts` | 12 |
| `bot/engine.test.ts` (fake DB + Meta API, catalogue and AI injected) | 23 |
| `bot/ai-responder.test.ts` | 7 |
| `bot/bot-migration.contract.test.ts` | 4 |
| webhook `route.test.ts` (+2: bot replies once after the response; off with the flag off) | 30 total |
| Full `npx vitest run` | 249 files passed, 1 skipped; 3,376 tests passed, 33 skipped |
| `tsc --noEmit`, `next lint` (changed folders) | clean |
| Migration on local PostgreSQL 16, applied twice | idempotent; existing rows default to `active`; invalid state rejected; duplicate wamid rejected |

Not tested: real Meta delivery of interactive messages and a real Gemini call (need the migration applied and a test
number with the flags on in Preview).

## 6. Rollout

1. ~~Apply `20261211052104_whatsapp_bot.sql`~~ — done 2026-12-11.
2. Preview: `WHATSAPP_BOT_ENABLED=on`, `WHATSAPP_BOT_TEST_NUMBERS=<owner's number>`. Try: "Hi", Services list → a service,
   "status", "team se baat", gibberish ×2. Check `whatsapp_bot_interactions`.
3. Then `WHATSAPP_AI_ENABLED=on` with the test number; ask document/price questions; confirm handovers on fee questions
   not in the catalogue.
4. Production with the test-number list, then remove the list.

## 7. Rollback

- Runtime: unset `WHATSAPP_BOT_ENABLED` (and/or `WHATSAPP_AI_ENABLED`).
- Database: see the `ROLLBACK` block in the migration (drops the audit table and the five new columns).
