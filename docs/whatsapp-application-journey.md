# WhatsApp → website application journey

A customer starts on WhatsApp and finishes on the existing `/apply/<service>` page.
Nothing here replaces the CRM, the Shared Inbox, Razorpay or the status automation;
it connects them.

## Flow

1. Customer messages the business number. The webhook (`/api/webhooks/meta-whatsapp`)
   stores it in the CRM and the Shared Inbox, then runs the bot (`src/lib/whatsapp/vle-bot.ts`).
2. Bot menu has **Service ke liye apply** and **Application status** (plus the DC Partner options).
   Typing "passport banwana hai", "मुझे वोटर कार्ड के लिए आवेदन करना है" or "I want to apply for…"
   also works. Replies follow the customer's language: Hinglish, Hindi or English.
3. Bot asks for the service (list from the live `services` catalog, `cta_type = apply`), then the name.
4. `createJourneyLink` (`src/lib/whatsapp/journey.ts`): the open CRM lead for the number moves to
   **service_selected**, and a personal link `https://<site>/w/<token>` is sent as a WhatsApp button.
   Only the SHA-256 hash of the token is stored (`whatsapp_journey_links`).
5. `/w/<token>` greets the customer and continues (POST) to `/api/whatsapp-journey/open`, which signs
   them in **once, within 48 hours**, then opens `/apply/<service>?wj=<id>` with name and mobile pre-filled.
   - No account for the number → a customer account is created (internal login email
     `wa-<mobile>@customers.rnos.invalid`; no mail is ever sent to it).
   - Admin / partner / agent accounts are never signed in from a link → normal login.
   - After the one-time sign-in, the link still works for 7 days but asks for login.
   - Link previews (GET) cannot use the sign-in: it needs the POST from the page.
6. Existing flow: details → documents → Razorpay → `/api/verify-payment` (HMAC signature + amount check)
   and the Razorpay webhook → `settleApplicationPayment`.
7. Settlement now also calls `onApplicationsPaid`: journey → **paid**, lead → **won**
   (`converted_application_id`), admin notification, and optional auto-assignment.
8. Customer WhatsApp updates: existing `payment_success` + status-change automation.
   Bot keyword **status** answers with the latest applications for the number; **link** resends a fresh link.

## Environment

| Variable | Needed | Purpose |
| --- | --- | --- |
| `META_WHATSAPP_ACCESS_TOKEN`, `META_WHATSAPP_PHONE_NUMBER_ID`, `META_WHATSAPP_WABA_ID` | yes (existing) | Sending |
| `META_APP_SECRET`, `META_WHATSAPP_WEBHOOK_VERIFY_TOKEN` | yes (existing) | Webhook signature / handshake |
| `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes (existing) | DB + sign-in |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | yes (existing) | Payment |
| `NEXT_PUBLIC_SITE_URL` | yes | Domain used in the WhatsApp link (default `https://www.rnos.in`) |
| `WHATSAPP_VLE_BOT` | optional | `off` disables the bot |
| `APPLICATION_AUTO_ASSIGN` | optional | `on` = assign paid applications to the least busy active agent |
| `APPLICATION_AUTO_ASSIGN_AGENT_IDS` | optional | Comma-separated agent user ids to assign to (overrides the pool) |

## Meta configuration

- Webhook URL `https://<site>/api/webhooks/meta-whatsapp`, fields **messages** subscribed.
- Interactive `list` and `cta_url` messages are free-form (24-hour window after the customer writes),
  so no new template is needed for the journey.
- Status updates outside 24 hours use the existing approved templates.

## Go-live checklist

1. Apply migration `supabase/migrations/20261213100000_whatsapp_journey_links.sql`.
2. Deploy; confirm the env table above on Vercel (Preview first, then Production).
3. From a test phone: `hi` → *Service ke liye apply* → service → name → tap the link →
   form → test payment → check CRM lead = won, admin notification, WhatsApp payment message.
4. Send `status` and `link` to the bot.
