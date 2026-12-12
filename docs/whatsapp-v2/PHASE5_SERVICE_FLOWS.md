# Phase 5 — Service Flows (PAN, ITR)

Status: code and tests done (2026-12-12). **No database migration.** Nothing is
installed live: each Flow needs its Flow id from WhatsApp Manager first.
Access stays admin-only (owner decision).

## What it does

```
admin ──GET /api/admin/whatsapp/flows/<key>/json──▶ Flow JSON ──paste──▶ WhatsApp Manager (validate, publish, copy Flow id)
admin ──POST /api/admin/whatsapp/flows {key, metaFlowId, publish}──▶ whatsapp_flow_definitions (new version)
customer taps "PAN Card" / writes "ITR file karna hai"
  └─ bot (if WHATSAPP_BOT_ENABLED=on) ─ published Flow for that service? ─ yes ─▶ sendFlowToConversation (Phase 4)
                                                                        └ no / send failed ─▶ text reply as before
staff in the inbox ──POST /conversations/<id>/flow {flowKey}──▶ same Flow (Phase 4)
Flow endpoint (Phase 4) validates every screen with the same config ─▶ CRM lead on completion
```

## Files

| File | Purpose |
|---|---|
| `src/lib/whatsapp/flows/catalog.ts` | Built-in Flow definitions `pan_card_apply`, `itr_filing` |
| `src/lib/whatsapp/flows/flow-json.ts` | `buildMetaFlowJson(config)` → Meta Flow JSON 7.1 |
| `src/lib/whatsapp/flows/definition.ts` | Stricter checks: screen ids letters/underscore only, ≤10 route branches, label/helper/title/footer lengths, `requireTrue` consent |
| `src/lib/whatsapp/flows/engine.ts` | Always sends `error_messages` (declared by the generated JSON) |
| `src/app/api/admin/whatsapp/flows/route.ts` | `POST` install/publish; `GET` now also lists the catalog |
| `src/app/api/admin/whatsapp/flows/[key]/json/route.ts` | Flow JSON download |
| `src/lib/whatsapp/bot/engine.ts` | Sends the published service Flow instead of the service text |

## The two Flows

**`pan_card_apply`** (service `pan-card`)
- REQUEST: request type (new / correction / reprint), full name, father's name, date of birth, mobile, email (optional)
- CORRECTION (only for "correction"): what to correct (checkboxes), details (optional)
- ADDRESS: city, pincode, call time, consent (must be ticked)

**`itr_filing`** (service `itr-filing`, ₹499 live)
- BASICS: full name, mobile, email (optional), assessment year, income sources
- DETAILS: Form 16 yes/no, income range, notes (optional)
- CONTACT: city, pincode, call time, consent (must be ticked)

Lead mapping: name, city, pincode, email and a fixed service name ("PAN Card" /
"ITR Filing"). The message is the answers summary (Phase 4 behaviour).

Never collected: documents, the PAN or Aadhaar number, bank details, passwords.
Helper texts tell the customer not to type them; the existing masking
(Phase 4) still applies to any field whose name looks like an identity number.

## API contracts (admin session, `isAdminRole`)

`POST /api/admin/whatsapp/flows` — 20/min
```json
{ "key": "itr_filing", "metaFlowId": "1234567890", "publish": true }
```
- 200 `{ ok, id, key, version, status: "draft"|"published", serviceActive, warning }`
- 400 non-numeric `metaFlowId` · 403 not admin · 404 unknown key · 500 save/publish failed (a failed publish leaves the new row as draft)
- Publishing archives the previous published version of the key first (one published version per key, enforced by a unique index).
- `warning` is set when the service is not active in `services` (PAN today).

`GET /api/admin/whatsapp/flows/<key>/json[?download=1]` — 60/min
- 200 Flow JSON (`application/json`; with `download=1` as `<key>.flow.json`) · 403 · 404

`GET /api/admin/whatsapp/flows` — now also returns `catalog: [{ key, name, serviceSlug }]`.

## Generated Flow JSON

- `version: "7.1"`, `routing_model` with every forward route, terminal screens marked `terminal` and `success`.
- No `data_api_version` / endpoint in the JSON: set the endpoint
  (`https://www.rnos.in/api/whatsapp/flows/endpoint`) in WhatsApp Manager or via the Flows API.
- Each screen: a Form named `form` with `"error-messages": "${data.error_messages}"`, one Footer sending
  `data_exchange` with `${form.<field>}` for every field, and data declarations with `__example__`.
- Components: TextInput (text/phone/email/number), TextArea, DatePicker, RadioButtonsGroup (≤5 fixed options),
  Dropdown (more options or runtime lists), CheckboxGroup, OptIn.
- **Validate in the WhatsApp Manager Flow editor before publishing.** The generator follows the documented
  rules and the tests check them, but only Meta's validator is authoritative.

## Rollout

1. Phase 4 setup is a prerequisite (key pair, `WHATSAPP_FLOW_PRIVATE_KEY`, endpoint URL).
2. Download `/api/admin/whatsapp/flows/itr_filing/json`, create a Flow in WhatsApp Manager, paste it, set the endpoint, fix anything the validator reports, publish, copy the Flow id.
3. `POST /api/admin/whatsapp/flows` with that id and `publish: true`.
4. Test from the inbox ("send form") to a test number; check the CRM lead.
5. Bot use is automatic once a Flow is published and the bot is on (`WHATSAPP_BOT_ENABLED=on`, optionally `WHATSAPP_BOT_TEST_NUMBERS`).
6. PAN: same steps, but `pan-card` is not in the live services catalogue, so the bot will not offer it; staff can still send it from the inbox. Re-enable the service first if PAN should be offered.

## Rollback

- Stop a Flow: `update whatsapp_flow_definitions set status = 'archived' where key = '<key>' and status = 'published';` — the bot and inbox fall back to text immediately; open sessions finish or expire.
- Code: revert the Phase 5 commit. No schema change to undo.

## Test report (2026-12-12)

| Suite | Result |
|---|---|
| `flows/catalog.test.ts` (catalog, limits, Flow JSON) | 13 passed |
| `api/admin/whatsapp/flows/flows-admin.test.ts` | 8 passed |
| `bot/engine.test.ts` (+4 service Flow tests) | passed |
| WhatsApp + admin WhatsApp + inbox suites | 39 files, 472 tests passed |
| `npm run type-check` | clean |
| `npm run lint` | 0 errors (pre-existing warnings elsewhere) |

Not tested here: Meta's Flow JSON validator and a real device run (need the
WhatsApp Manager account).

## Pending

- Install and publish both Flows (owner: Flow ids from WhatsApp Manager).
- Decide on PAN in the services catalogue.
- More services (GST, Passport, …) — add entries to `catalog.ts`.
- Admin UI for install/publish (Phase 9 Flow Builder); today it is API-only.
