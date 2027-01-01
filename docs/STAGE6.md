# Stage 6: chat, quotations, jobs, reviews and locations

**Status: implemented and tested locally against real Postgres rules and a real PostgREST API. Sign-in, file storage and live updates were small local stand-ins, so they still need one test on your own Supabase project.**

| Part | What it does |
|---|---|
| Chat | One chat per customer and professional. Live messages, Sent and Read ticks, unread counts, photos and PDFs, retry after a lost connection, earlier messages, report, block. Booking steps appear in the same chat |
| Quotations | Built from a request or straight from a chat: labour, materials, extra charges, discounts, dates, terms. Drafts stay private. A sent quotation can be withdrawn and corrected until the customer answers |
| Jobs | Set and move the date, progress updates with photos, finish with a note or photos, customer confirms or says what is not finished, agreed price changes |
| Reviews | Completed jobs only; one public reply per review |
| Notifications | A list on both sides with unread counts. In the app only: no email, SMS or phone alerts yet |
| Locations | State, then city or local government, then area. All 774 local governments; areas for well-known places only |

## Security
- Chat, quotations, scheduling and changes go through database functions that check who is asking. Outsiders get nothing.
- People can write plain text messages only. Booking cards come from real booking events, so nobody can fake "Quotation approved".
- Tightened: direct inserts of message files, change requests and job photos are no longer possible; the functions check each file first.
- Chat files and job photos are private. Links last one hour and only work for the two people in the job (and DECA administrators).
- The other person sees a first name and initial or the business name. Phone numbers and emails are never sent to the chat.
- Live updates follow the same rules. If the live connection drops, the chat checks every three seconds while open.

## Changing the location list
Edit `supabase/data/nigeria-locations.json`, run `node scripts/build-locations.mjs`, then run the new section of `supabase/seed.sql` in Supabase.

## Known limits
- Payment is Stage 7. An approved job shows the agreed amount and says payment is not active.
- The chat does not detect phone numbers typed into messages.
- No typing indicator, voice notes or message deletion.
