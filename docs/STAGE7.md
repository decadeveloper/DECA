# Stage 7: payments (test money only)

**Status: implemented and tested locally with real Postgres rules, a real PostgREST API and a stand-in for Paystack. It has not yet run against Paystack's own test service or your Supabase project.**

| Part | What it does |
|---|---|
| Paying | The customer pays from the booking on Paystack's page. The amount always comes from the agreed quotation plus accepted changes |
| Confirming | Our server asks Paystack before anything is marked paid. Webhook, return page, Check payment and the admin check all use the same path, so a payment is recorded once |
| Commission | Percentage set by a super admin, with optional rates per category. The rate is fixed on each payment when it starts and recorded when the job is completed. Cancelled jobs earn none |
| Customer service fee | Optional percentage added on top |
| Refunds | Customer asks, admin decides, Paystack sends. Cancelling a paid booking creates a refund to review |
| Records | Double-entry ledger that only grows, receipts, a downloadable statement for professionals |
| Professionals' share | Worked out and shown. **Not sent.** |

## Set up
1. Supabase: run `deca_update_stage7.sql` in the SQL Editor (Stage 6 first).
2. Vercel, Settings, Environment Variables, as Secret: `PAYSTACK_SECRET_KEY` (starts with `sk_test_`) and `SUPABASE_SECRET_KEY`. Check that `NEXT_PUBLIC_SITE_URL` is your real address. Redeploy.
3. Paystack dashboard, test mode, Settings, API Keys & Webhooks: Webhook URL `https://YOUR-SITE/api/webhooks/paystack`. If Paystack shows a signing secret (`whsec_...`), add it in Vercel as `PAYSTACK_WEBHOOK_SECRET`.
4. Sign in as super admin, open Payments, set the rates.

## Test it
| Card | Result |
|---|---|
| 4084 0840 8408 4081, CVV 408, any future date | Paid |
| 4084 0800 0000 5408, CVV 001 | Declined |

Pay, then try a decline, a refund, and cancelling a paid booking. Bank details in test mode: Zenith Bank, 1000000001.

## Before real money
Live needs all of: legal advice on who may hold customers' money before the job is done, a payout arrangement with a licensed partner, a successful run in Paystack test mode, then `PAYMENTS_LIVE_ENABLED=true` **and** `features.live_payments_enabled` in `platform_settings`. DECA does not hold money in escrow and no screen says it does.

## Known limits
- Payouts are not sent.
- Bank disputes raise an alert in Admin, Payments. Answer them in the Paystack dashboard.
- Refunds started inside the Paystack dashboard are reported but not added to DECA's records. Start refunds in DECA.
- Receipts are shown on screen and can be printed. Paystack emails its own.
- During automated tests the browser logged a page refresh warning (React 418) once or twice. It did not repeat in 180 page loads and nothing failed because of it.
