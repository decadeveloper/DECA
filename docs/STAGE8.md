# Stage 8: admin dashboard

**Status: implemented and tested locally with real Postgres rules, a real PostgREST API and stand-ins for sign-in, storage and Paystack. Not yet run on your own Supabase project.**

| Section | What it does |
|---|---|
| Overview | Work that is waiting, figures and charts for any dates, how requests turn into jobs |
| Verification | As before |
| People | Search customers, professionals and the team; history; suspend and reinstate; sponsored label |
| Bookings | Search and filter, full detail, cancel or complete with a reason |
| Problems | Cases customers report: photos, questions to either side, internal notes, decision, refund |
| Payments | As Stage 7 |
| Reports | Reported chats and reviews |
| Categories | Categories, subcategories, icons, documents to ask for |
| Settings | DECA team (super admin), states served |
| Activity log | Who did what and when. Cannot be edited |

Figures come from real records. Demonstration profiles and test payments are pointed out on the page.

## Decisions in a problem case
Complete, complete with a part refund, cancel (everything refunded), back to the professional, or not upheld. Refunds are then sent from Payments.

## Known limits
- No two-step sign-in for administrators yet (Stage 9).
- Subscriptions are not managed here, because prices have not been decided and nothing can be bought.
- Searches and profile views are not counted: DECA does not record them yet.
- Payouts are worked out, not sent.
- Suspending someone does not cancel their open bookings. Handle those from Bookings.
