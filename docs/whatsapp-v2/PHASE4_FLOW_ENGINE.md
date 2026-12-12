# WhatsApp V2 — Phase 4: Flow engine

Status: code complete and tested. Migration `20261212060206_whatsapp_flows.sql` **applied to live on 2026-12-12** (both tables empty, RLS on, admin read policy, anon has no select, authenticated has no insert).
No Flow definitions are seeded yet; which services get Flows first is still an open decision (Phase 5).
Nothing changes in production until a definition is published and staff send it: the existing
Customer Support Flow (`1616611156369254`) keeps working through its current parser.

## 1. How a Flow runs

```mermaid
sequenceDiagram
  participant Staff as Staff (inbox)
  participant API as /api/admin/whatsapp-inbox/conversations/[id]/flow
  participant DB as Supabase
  participant Meta as WhatsApp
  participant EP as /api/whatsapp/flows/endpoint
  participant WH as /api/webhooks/meta-whatsapp

  Staff->>API: POST { flowKey }
  API->>DB: published definition; opt-out check
  API->>DB: insert whatsapp_flow_sessions (256-bit flow_token)
  API->>Meta: interactive flow message (flow_action=data_exchange)
  Meta->>EP: INIT (signed, encrypted)
  EP->>DB: session → in_progress
  EP-->>Meta: first screen + options (encrypted)
  Meta->>EP: data_exchange per screen
  EP->>EP: validate fields, mask identity numbers, route
  EP-->>Meta: next screen | same screen + error_messages | SUCCESS {flow_token}
  Meta->>WH: nfm_reply { flow_token }
  WH->>DB: session answers → lead via lead_field_map (existing syncFlowResponseToCrm)
```

## 2. Files

| File | What |
|---|---|
| `supabase/migrations/20261212060206_whatsapp_flows.sql` | `whatsapp_flow_definitions` (versioned, one published per key), `whatsapp_flow_sessions` (unique flow_token, masked answers, no phone/doc columns). RLS admin read; writes service_role only. Rollback block in the header. |
| `src/lib/whatsapp/flows/crypto.ts` | RSA-OAEP-SHA256 key unwrap, AES-128-GCM decrypt (tag appended), response encrypt with flipped IV, PEM loader (escaped `\n`, passphrase). |
| `src/lib/whatsapp/flows/definition.ts` | Config schema + `validateFlowConfig`, `validateScreenData` (text, long_text, phone, email, pincode, number, date, choice, multi_choice, boolean), routing, masking, `mapAnswersToLead`. No upload field type: documents never go through a Flow. |
| `src/lib/whatsapp/flows/engine.ts` | `handleFlowRequest`: ping, client-error ack, INIT, BACK, data_exchange, completion; 427 for unknown/expired/used tokens. Pure (deps injected). |
| `src/lib/whatsapp/flows/store.ts` | Supabase deps; service catalogue options (10-min cache). |
| `src/lib/whatsapp/flows/send.ts` | `sendFlowToConversation`: session + interactive Flow message, opt-out check, failure marks session failed. |
| `src/lib/whatsapp/flows/submission.ts` | `nfm_reply` → session → lead fields. Unknown token → `null` → legacy parser. |
| `src/lib/whatsapp/session-send.ts` | Shared "record in `whatsapp_messages`, then send" helper (bot now uses it too; behaviour unchanged). |
| `src/app/api/whatsapp/flows/endpoint/route.ts` | The Flow data endpoint (`endpoint_uri`). |
| `src/app/api/admin/whatsapp-inbox/conversations/[id]/flow/route.ts` | Staff: send a published Flow into a chat. |
| `src/app/api/admin/whatsapp/flows/route.ts` | Staff: list definitions with a config check. |
| `src/lib/whatsapp/inbox-storage.ts`, `inbox-flow.ts` | Registry lookup before the legacy parser; `attribution` passed to CRM. |

## 3. API contracts

### `POST /api/whatsapp/flows/endpoint` (Meta → us)
- Header `X-Hub-Signature-256: sha256=<HMAC-SHA256(raw body, META_APP_SECRET)>`.
- Body `{ encrypted_flow_data, encrypted_aes_key, initial_vector }` (base64).
- Responses: `200 text/plain` base64 encrypted JSON · `421` cannot decrypt (Meta re-fetches the public key) ·
  `427 {error_msg}` token unknown/expired/used · `432` bad signature · `400` bad request/unknown screen ·
  `413` body > 64 KB · `503` key/secret not configured or DB down · `500` engine error.
- Decrypted responses: ping `{data:{status:"active"}}`; screen `{screen, data}` where data has static `data`,
  `<field>_options` lists, `answers` (if `includeAnswers`), and on errors `error_message` + `error_messages{field:msg}`;
  final `{screen:"SUCCESS", data:{extension_message_response:{params:{flow_token}}}}` — only the token, answers stay server-side.

### `POST /api/admin/whatsapp-inbox/conversations/{id}/flow` (staff)
Admin roles only; 30/min/IP. Body `{ flowKey }`. → `200 {ok, sessionId, messageId}` ·
`404 flow_not_published | conversation_not_found` · `409 opted_out` · `422 invalid_flow_definition | no_recipient` ·
`502 <meta error code>` (e.g. outside the 24-hour window).

### `GET /api/admin/whatsapp/flows` (staff)
→ `{ ok, flows: [{ id, key, version, name, serviceSlug, metaFlowId, status, updatedAt, valid, problem }] }`.

## 4. Definition format

```json
{
  "firstScreen": "DETAILS",
  "screens": [
    { "id": "DETAILS",
      "fields": [
        { "name": "full_name", "label": "Naam", "type": "text", "required": true, "maxLength": 80 },
        { "name": "applicant_type", "type": "choice", "required": true,
          "options": [{ "id": "self", "title": "Khud ke liye" }, { "id": "other", "title": "Kisi aur ke liye" }] }
      ],
      "next": { "field": "applicant_type", "cases": { "self": "ADDRESS", "other": "OTHER_PERSON" } } },
    { "id": "OTHER_PERSON", "fields": [{ "name": "other_name", "type": "text", "required": true }], "next": "ADDRESS" },
    { "id": "ADDRESS", "fields": [{ "name": "pincode", "type": "pincode", "required": true }], "includeAnswers": true }
  ]
}
```
`lead_field_map`: `{ "name": "full_name", "pincode": "pincode", "service": "=PAN Card" }` (keys: name, service, message, city, email, pincode; `=` = literal).
The Flow JSON built in WhatsApp Manager must use the same screen ids and field names, read dropdowns from
`${data.<field>_options}`, and set the form's `error-messages` to `${data.error_messages}`.

## 5. Security and privacy
- Signature checked before decryption; decryption failure gives no detail to the caller.
- Private key only in env (`WHATSAPP_FLOW_PRIVATE_KEY`, optional `WHATSAPP_FLOW_PRIVATE_KEY_PASSPHRASE`); never in DB, logs or responses.
- flow_token: 32 random bytes (base64url), unique, expires (`session_ttl_minutes`, default 24 h), single use after completion.
- Field names like aadhaar/pan_no/passport_no/otp/pin/cvv/card_number/account_no/ifsc/upi (or `"sensitive": true`) are masked
  to `XXXX…last4` before storage; the inbox message shows validated, masked answers only.
- Logs carry action/event/reason codes only (tested: no token, name or phone in logs).
- Opted-out numbers are not sent Flows. Payments are not part of any Flow.
- Note: a Flow that completes *without* the endpoint puts its answers in `response_json`, which the durable webhook queue
  (Phase 2, if `WHATSAPP_WEBHOOK_QUEUE=on`) keeps for 30 days (admin-read only). Prefer endpoint Flows for identity data.

## 6. Test report
- `flows/crypto.test.ts` 6 · `flows/definition.test.ts` 29 · `flows/engine.test.ts` 11 · `flows/send.test.ts` 3 ·
  `flows/flows-migration.contract.test.ts` 4 · `api/whatsapp/flows/endpoint/route.test.ts` 7 (real RSA keys, full encrypted round trip) ·
  webhook route +3 (registered completion → lead, client-completed answers validated/masked, legacy path untouched).
- WhatsApp/webhook/cron suites: 38 files, 471 tests passed. `tsc` clean, lint clean on changed folders.
- Local PostgreSQL 16: migration applied twice (idempotent); second published version per key rejected; bad key,
  non-numeric meta_flow_id, short token and duplicate token rejected; anon cannot select, authenticated cannot insert, RLS on.

## 7. Rollout
1. ~~Apply `20261212060206_whatsapp_flows.sql`~~ — done 2026-12-12.
2. Generate a key pair (on a trusted machine, never commit it):
   `openssl genrsa -des3 -out flow_private.pem 2048` then `openssl rsa -in flow_private.pem -outform PEM -pubout -out flow_public.pem`.
3. Upload the public key: `POST https://graph.facebook.com/v23.0/{PHONE_NUMBER_ID}/whatsapp_business_encryption` with `business_public_key`.
4. Vercel env: `WHATSAPP_FLOW_PRIVATE_KEY` (PEM, `\n` escapes fine), `WHATSAPP_FLOW_PRIVATE_KEY_PASSPHRASE`; optional `WHATSAPP_FLOWS_DRAFT_MODE=on` for testing unpublished Flows.
5. In WhatsApp Manager set the Flow's endpoint to `https://www.rnos.in/api/whatsapp/flows/endpoint`; the health check should pass.
6. Insert a definition (status `draft`), test with draft mode on a test number, then set `published`.

## 8. Rollback
Unset `WHATSAPP_FLOW_PRIVATE_KEY` (endpoint answers 503) or archive the definition; code reverts with the PR.
Database: the `-- ROLLBACK:` block in the migration (drops the two new tables only).
