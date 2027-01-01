# Stage 9: testing and security

Run locally with real Postgres rules and a real PostgREST API. Sign-in, file storage, live updates and Paystack were stand-ins. **The live site has not been tested yet: use the checklist below.**

| Check | Result |
|---|---|
| Database rules | 512 of 512 |
| Small code checks | 98 of 98 |
| Chat, quotation, job journey | 44 of 44 |
| Payment journey | 72 of 72 |
| Admin journey | 76 of 76 |
| New person, security, accessibility journey | 91 of 91 |

Accessibility was checked with axe (WCAG 2.1 A and AA) on 49 pages. Automatic tools find only part of the problems, so a person should still try it with a screen reader.

## Changed
- Two-step sign-in for administrators; limits on repeated sign-in, sign-up, reset and uploads
- Darker text colours, so small text is easier to read
- Long professional names no longer push the page wider than a phone
- Friendly pages for errors and for addresses that do not exist
- The system status page is now for administrators only
- Package updates: Next.js, Zod, PostCSS. Removed three unused packages

## Lost phone
Use the spare phone if you added one. Otherwise run `deca_reset_two_step.sql` in Supabase, then sign in and set it up again.

## Live checklist
1. Run `deca_check_setup.sql`. Every line true, except the demo line if demo professionals are loaded.
2. Register a customer with a real email. Does the email arrive, and does its link open app.getdeca.com.ng?
3. Reset that password.
4. Register a professional in another browser. Complete every step, upload a document and submit.
5. Sign in as super admin, set up two-step sign-in, open the document and approve.
6. As the customer: find the professional, chat, send a photo. Do messages appear without refreshing?
7. Request, quote, approve, pay with 4084 0840 8408 4081 (CVV 408). Does the booking say Paid?
8. Close the browser on Paystack's page after paying, on a second booking. Does it turn to Paid within a minute? That proves the webhook.
9. Finish the job, leave a review, report a problem on another booking and decide it.
10. Repeat steps 6 and 7 on a phone using mobile data.
