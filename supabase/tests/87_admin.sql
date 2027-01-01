-- Stage 8: accounts, team, problem cases, reports, moderation, statistics, access log.
do $$
declare cu uuid := '00000000-0000-0000-0000-000000008e01'; cu2 uuid := '00000000-0000-0000-0000-000000008e02'; pr uuid := '00000000-0000-0000-0000-000000008e11'; ad uuid := '00000000-0000-0000-0000-000000008e21'; sa uuid := '00000000-0000-0000-0000-000000008e22'; sp uuid := '00000000-0000-0000-0000-000000008e03';
  k uuid; pl uuid; b uuid[] := '{}'; x uuid; j jsonb; r text; d uuid; rv uuid; cv uuid; pth text; rep uuid; i int; n bigint; ref text;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into auth.users(id,email,raw_user_meta_data) values (cu,'a1@t','{"role":"customer","full_name":"Bola 50%"}'),(cu2,'a2@t','{"role":"customer","full_name":"Other One"}'),(sp,'a3@t','{"role":"customer","full_name":"Spare"}'),(pr,'a11@t','{"role":"professional","full_name":"Case Pro"}'),(ad,'ad8@t','{"role":"customer","full_name":"Ada Admin"}'),(sa,'sa8@t','{"role":"customer","full_name":"Sola Super"}');
  update public.profiles set role = 'super_admin' where id = sa; update public.profiles set role = 'admin' where id = ad; select id into pl from public.service_categories where slug = 'plumbing';
  insert into public.professional_profiles(user_id,slug,display_name,primary_category_id,verification_status,is_listed) values (pr,'s8-pro','S8 Pro',pl,'approved',true) returning id into k; insert into public.verification_applications(professional_id,status,submitted_at) values (k,'approved',now());
  update public.professional_profiles set verification_status = 'approved', is_listed = true where id = k;

  -- access
  perform t.check('admin: every admin function refuses customers and professionals', t.fails(t.try(cu,'authenticated','select public.admin_queue()')) and t.fails(t.try(pr,'authenticated','select * from public.admin_people()')) and t.fails(t.try(cu,'authenticated','select * from public.admin_bookings()'))
    and t.fails(t.try(cu,'authenticated','select public.admin_stats(current_date, current_date)')) and t.fails(t.try(cu,'authenticated', format('select public.admin_set_account_status(%L,false,''because'')', cu2))) and t.fails(t.try(pr,'authenticated', format('select public.admin_set_featured(%L,current_date+5)', k))));
  perform t.check('admin: signed-out visitors are refused', t.fails(t.try(null,'anon','select public.admin_queue()')));
  -- team
  perform t.check('team: an admin cannot add administrators', t.fails(t.try(ad,'authenticated', format('select public.admin_set_team_role(%L,true)', sp))));
  r := t.try(sa,'authenticated', format('select public.admin_set_team_role(%L,true)', sp)); perform t.check('team: a super admin can', r = 'ok' and (select role from public.profiles where id = sp) = 'admin');
  r := t.try(sa,'authenticated', format('select public.admin_set_team_role(%L,false)', sp)); perform t.check('team: and can remove them', r = 'ok' and (select role from public.profiles where id = sp) = 'customer');
  perform t.check('team: an admin cannot demote or suspend a super admin, even directly', t.fails(t.try(ad,'authenticated', format('update public.profiles set role = ''customer'' where id = %L', sa))) and t.fails(t.try(ad,'authenticated', format('update public.profiles set status = ''suspended'' where id = %L', sa))) and t.fails(t.try(ad,'authenticated', format('select public.admin_set_account_status(%L,false,''because'')', sa))));
  perform t.check('team: nobody can suspend themselves', t.fails(t.try(sa,'authenticated', format('select public.admin_set_account_status(%L,false,''because'')', sa))));

  -- bookings: 1 finished, 2 in progress, 3 scheduled
  for i in 1..4 loop
    x := t.val(cu,'authenticated', format('select public.request_quotation(%L,null,''Case job %s'',''Please fix this'')', k, i))::uuid; b := b || x;
    j := t.val(pr,'authenticated', format('select public.save_quotation(%L,null,null,''{}'',''[{"kind":"labour","description":"Work","quantity":1,"unit_price_minor":1000000}]'',true)::text', x))::jsonb;
    perform t.try(cu,'authenticated', format('select public.approve_quotation(%L)', j ->> 'quotation_id'));
    if i <= 3 then
      perform set_config('request.jwt.claims', '{"role":"service_role"}', true); ref := public.begin_payment(x, cu, 'paystack', true) ->> 'reference';
      perform public.confirm_payment(ref, 'success', (select amount_minor from public.payment_transactions where provider_reference = ref), 'NGN', true, now(), 0, 'card'); end if;
    perform t.try(pr,'authenticated', format('select public.transition_booking(%L,''scheduled'')', x));
    if i <= 3 then perform t.try(pr,'authenticated', format('select public.transition_booking(%L,''in_progress'')', x)); end if;
  end loop;
  perform t.try(pr,'authenticated', format('select public.transition_booking(%L,''awaiting_customer_confirmation'')', b[1])); perform t.try(cu,'authenticated', format('select public.transition_booking(%L,''completed'')', b[1]));
  select conversation_id into cv from public.bookings where id = b[1];

  -- cases
  d := t.val(cu,'authenticated', format('select public.raise_dispute(%L,''Poor quality of work'',''It leaks'')', b[2]))::uuid;
  perform t.check('case: opened and the booking is on hold', (select status from public.bookings where id = b[2]) = 'disputed' and (select status from public.disputes where id = d) = 'submitted');
  perform t.check('case: a second one on the same booking is refused', t.fails(t.try(cu,'authenticated', format('select public.raise_dispute(%L,''Other'')', b[2]))));
  r := t.try(ad,'authenticated', format('select public.admin_case_step(%L,''take'')', d)); perform t.check('case: an admin takes it', r = 'ok' and (select assigned_admin_id = ad and status = 'under_review' from public.disputes where id = d));
  perform t.try(ad,'authenticated', format('select public.admin_case_step(%L,''note'',''Looks like the pro is at fault'')', d)); perform t.try(ad,'authenticated', format('select public.admin_case_step(%L,''ask_professional'',''Please explain the leak'')', d));
  perform t.check('case: internal notes stay with administrators', t.val(cu,'authenticated', format('select count(*) from public.dispute_messages where dispute_id = %L', d)) = '0' and t.val(pr,'authenticated', format('select string_agg(body,''|'') from public.dispute_messages where dispute_id = %L', d)) = 'Please explain the leak');
  perform t.check('case: waits for the professional, who is told', (select status from public.disputes where id = d) = 'awaiting_professional_response' and exists (select 1 from public.notifications where user_id = pr and title = 'DECA needs your answer'));
  perform t.check('case: outsiders cannot reply', t.fails(t.try(cu2,'authenticated', format('select public.reply_dispute(%L,''hello'')', d))));
  pth := d::text || '/' || pr::text || '/a.jpg'; perform t.check('case: a photo that was never uploaded is refused', t.fails(t.try(pr,'authenticated', format('select public.reply_dispute(%L,''See photo'',array[%L])', d, pth))));
  insert into storage.objects(bucket_id,name) values ('dispute-evidence', pth); perform t.check('case: someone else''s file path is refused', t.fails(t.try(cu,'authenticated', format('select public.reply_dispute(%L,''Mine'',array[%L])', d, pth))));
  r := t.try(pr,'authenticated', format('select public.reply_dispute(%L,''The seal failed'',array[%L])', d, pth)); perform t.check('case: reply with photo moves it back to review', r = 'ok' and (select status from public.disputes where id = d) = 'under_review' and (select count(*) from public.dispute_evidence where dispute_id = d) = 1);
  perform t.check('case: one side does not read the other side''s message', t.val(cu,'authenticated', format('select count(*) from public.dispute_messages where dispute_id = %L', d)) = '0');
  perform t.check('case: messages and evidence cannot be written directly', t.fails(t.try(cu,'authenticated', format('insert into public.dispute_messages(dispute_id,author_id,audience,body) values (%L,%L,''all'',''x'')', d, cu))) and t.fails(t.try(cu,'authenticated', format('insert into public.dispute_evidence(dispute_id,uploaded_by,storage_path) values (%L,%L,''x'')', d, cu))));
  perform t.check('case: booking cannot be moved around the case', t.fails(t.try(ad,'authenticated', format('select public.transition_booking(%L,''cancelled'',''shortcut here'')', b[2]))));
  perform t.check('case: refund above what was paid is refused', t.fails(t.try(ad,'authenticated', format('select public.admin_decide_case(%L,''partial_refund'',''Half goes back to you'',99999999)', d))));
  perform t.check('case: a decision needs an explanation', t.fails(t.try(ad,'authenticated', format('select public.admin_decide_case(%L,''complete'',''ok'')', d))));
  r := t.try(ad,'authenticated', format('select public.admin_decide_case(%L,''partial_refund'',''The seal failed, so part is refunded'',400000)', d));
  perform t.check('case: partial refund decided', r = 'ok' and (select status from public.disputes where id = d) = 'resolved' and (select status from public.bookings where id = b[2]) = 'completed' and (select amount_minor = 400000 and status = 'approved' from public.refunds where booking_id = b[2]));
  perform t.check('case: earnings wait until the refund is sent', (select settled_at is null from public.payment_transactions where booking_id = b[2]) and (select completed_at is not null from public.bookings where id = b[2]));
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true); j := public.claim_refund((select id from public.refunds where booking_id = b[2])); r := public.finish_refund(j ->> 'reference', 'processed', 400000);
  perform t.check('case: then the rest is shared and the books balance', r = 'completed' and (select settled_at is not null from public.payment_transactions where booking_id = b[2]) and (select sum(case when direction = 'debit' then amount_minor else -amount_minor end) from public.ledger_entries where booking_id = b[2]) = 0);
  perform t.check('case: closed cases take no more replies or decisions', t.fails(t.try(cu,'authenticated', format('select public.reply_dispute(%L,''wait'')', d))) and t.fails(t.try(ad,'authenticated', format('select public.admin_decide_case(%L,''complete'',''Changed my mind here'')', d))));
  d := t.val(cu,'authenticated', format('select public.raise_dispute(%L,''The professional did not show up'')', b[3]))::uuid; r := t.try(ad,'authenticated', format('select public.admin_decide_case(%L,''cancel'',''Nobody came, so you get a refund'')', d));
  perform t.check('case: cancel refunds everything once', r = 'ok' and (select status from public.bookings where id = b[3]) = 'cancelled' and (select count(*) from public.refunds where booking_id = b[3]) = 1 and (select amount_minor from public.refunds where booking_id = b[3]) = (select amount_minor from public.payment_transactions where booking_id = b[3]));
  d := t.val(cu,'authenticated', format('select public.raise_dispute(%L,''Other'',''Late complaint'')', b[1]))::uuid; r := t.try(ad,'authenticated', format('select public.admin_decide_case(%L,''not_upheld'',''The photos show finished work'')', d));
  perform t.check('case: not upheld puts a finished job back to completed', r = 'ok' and (select status from public.disputes where id = d) = 'rejected' and (select status from public.bookings where id = b[1]) = 'completed');
  d := t.val(cu,'authenticated', format('select public.raise_dispute(%L,''Other'')', b[4]))::uuid; r := t.try(ad,'authenticated', format('select public.admin_decide_case(%L,''cancel'',''Cancelled, nothing was paid'')', d)); perform t.check('case: cancelling an unpaid booking creates no refund', r = 'ok' and not exists (select 1 from public.refunds where booking_id = b[4]));

  -- reviews
  perform t.try(cu,'authenticated', format('insert into public.reviews(booking_id,customer_id,professional_id,rating_overall,body) values (%L,%L,%L,1,''Bad words'')', b[1], cu, k)); select id into rv from public.reviews where booking_id = b[1];
  perform t.check('review: only the reviewed professional can report it', t.fails(t.try(cu2,'authenticated', format('select public.report_review(%L,''I do not like it'')', rv))));
  r := t.try(pr,'authenticated', format('select public.report_review(%L,''This is abusive'')', rv)); perform t.check('review: reporting does not hide it', r = 'ok' and (select status from public.reviews where id = rv) = 'published' and t.fails(t.try(pr,'authenticated', format('select public.report_review(%L,''Again please'')', rv))));
  perform t.check('review: the professional cannot hide it', t.fails(t.try(pr,'authenticated', format('select public.admin_moderate_review(%L,true,''Gone now'')', rv))));
  r := t.try(ad,'authenticated', format('select public.admin_moderate_review(%L,true,''Abusive language'')', rv)); perform t.check('review: an admin hides it and the rating updates', r = 'ok' and (select review_count from public.professional_profiles where id = k) = 0 and (select status from public.review_reports where review_id = rv) = 'upheld');
  r := t.try(ad,'authenticated', format('select public.admin_moderate_review(%L,false)', rv)); perform t.check('review: and can bring it back', r = 'ok' and (select review_count from public.professional_profiles where id = k) = 1);

  -- chats
  r := t.try(cu,'authenticated', format('select public.report_conversation(%L,''Rude messages'')', cv)); perform t.try(cu,'authenticated', format('select public.report_conversation(%L,''Still rude'')', cv)); select id into rep from public.conversation_reports where conversation_id = cv and status = 'open';
  perform t.check('chat report: kept as one open report with its reasons', r = 'ok' and (select count(*) from public.conversation_reports where conversation_id = cv) = 1 and (select reason from public.conversation_reports where id = rep) like 'Rude messages%Still rude' and t.val(cu,'authenticated','select count(*) from public.conversation_reports') = '0');
  select count(*) into n from public.admin_audit_logs where action = 'open_chat'; r := t.try(ad,'authenticated', format('select public.admin_open_chat(%L,''Report'')', cv)); perform t.check('chat: opening one is recorded with who and why', r = 'ok' and (select count(*) from public.admin_audit_logs where action = 'open_chat' and actor_id = ad and after_data ->> 'reason' = 'Report') = n + 1);
  perform t.check('chat: participants cannot use the admin reader', t.fails(t.try(cu,'authenticated', format('select public.admin_open_chat(%L,''x'')', cv))));
  r := t.try(ad,'authenticated', format('select public.admin_close_chat_report(%L,true,''Warned the professional'')', rep)); perform t.check('chat report: closed once', r = 'ok' and t.fails(t.try(ad,'authenticated', format('select public.admin_close_chat_report(%L,true,''Warned again'')', rep))));

  -- suspension
  perform t.check('suspend: needs a reason', t.fails(t.try(ad,'authenticated', format('select public.admin_set_account_status(%L,false,'''')', pr))));
  r := t.try(ad,'authenticated', format('select public.admin_set_account_status(%L,false,''Repeated complaints'')', pr)); perform t.check('suspend: hides the professional from the public', r = 'ok' and not (select is_listed from public.professional_profiles where id = k) and not exists (select 1 from public.public_professionals where id = k));
  perform t.check('suspend: an old sign-in can no longer act', t.fails(t.try(pr,'authenticated', format('insert into public.messages(conversation_id,sender_id,body) values (%L,%L,''hi'')', cv, pr))) and t.fails(t.try(pr,'authenticated', format('select public.transition_booking(%L,''cancelled'')', b[1]))));
  r := t.try(ad,'authenticated', format('select public.admin_set_account_status(%L,true,''Appeal accepted'')', pr)); perform t.check('reinstate: back in the listing', r = 'ok' and (select is_listed from public.professional_profiles where id = k));
  perform t.check('suspend: both steps are in the activity log with reasons', (select string_agg(after_data ->> 'reason', ',' order by id) from public.admin_audit_logs where entity_id = pr::text and action in ('suspend','reinstate')) = 'Repeated complaints,Appeal accepted');

  -- lists, statistics, settings
  perform t.check('people: search treats % as text', t.val(ad,'authenticated','select count(*) from public.admin_people(''customer'',null,''50%'')') = '1' and t.val(ad,'authenticated','select count(*) from public.admin_people(''customer'',null,''%'')') = '1');
  perform t.check('bookings: search by customer, professional and status', t.val(ad,'authenticated','select count(*) from public.admin_bookings(null,''S8 Pro'')') = '4' and t.val(ad,'authenticated','select count(*) from public.admin_bookings(''cancelled'',''Bola'')') = '2' and t.val(ad,'authenticated', format('select count(*) from public.admin_bookings(null,null,%L)', pr)) = '4');
  j := t.val(ad,'authenticated','select public.admin_stats(current_date - 1, current_date + 1)::text')::jsonb;
  perform t.check('statistics: match the records', (j ->> 'customers')::int = (select count(*) from public.profiles where role = 'customer' and deleted_at is null) and (j ->> 'owed_minor')::bigint = (select sum(case direction when 'credit' then amount_minor else -amount_minor end) from public.ledger_entries where account = 'professional_payable') and jsonb_array_length(j -> 'series') = 3 and j ->> 'test_money' = 'true' and (select sum((s ->> 'paid_minor')::bigint) from jsonb_array_elements(j -> 'series') s) = (j ->> 'paid_minor')::bigint);
  perform t.check('statistics: a year groups by month; bad dates are refused', t.val(ad,'authenticated','select public.admin_stats(current_date - 364, current_date) ->> ''unit''') = 'month' and t.fails(t.try(ad,'authenticated','select public.admin_stats(current_date, current_date - 1)')));
  r := t.try(ad,'authenticated', format('select public.admin_set_featured(%L,current_date + 7)', k)); perform t.check('sponsored: set with an end date and labelled', r = 'ok' and (select is_sponsored from public.public_professionals where id = k));
  perform t.check('settings: admins can edit categories, customers cannot', t.try(ad,'authenticated','update public.service_categories set description = ''Pipes'' where slug = ''plumbing''') = 'ok' and t.fails(t.try(cu,'authenticated','insert into public.service_categories(slug,name) values (''hack'',''Hack'')')));
  perform t.check('log: nobody can change or delete it', t.fails(t.try(sa,'authenticated','delete from public.admin_audit_logs')) and t.val(cu,'authenticated','select count(*) from public.admin_audit_logs') = '0');
end $$;
select count(*) filter (where ok) passed, count(*) filter (where not ok) failed from t.results;
