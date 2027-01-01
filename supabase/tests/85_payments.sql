-- Stage 7: paying, confirmation, duplicates, commission, refunds, ledger balance, access.
do $$
declare cu uuid := '00000000-0000-0000-0000-000000007e01'; cu2 uuid := '00000000-0000-0000-0000-000000007e02'; pr uuid := '00000000-0000-0000-0000-000000007e11'; pr2 uuid := '00000000-0000-0000-0000-000000007e12'; ad uuid := '00000000-0000-0000-0000-000000007ead';
  k uuid; pl uuid; b uuid; b2 uuid; b3 uuid; b4 uuid; qt uuid; j jsonb; j2 jsonb; r text; rf uuid; cr uuid; ref text; ref2 text; n bigint; c jsonb;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into auth.users(id,email,raw_user_meta_data) values (cu,'p1@t','{"role":"customer","full_name":"Ada Eze"}'),(cu2,'p2@t','{"role":"customer","full_name":"Other"}'),(pr,'p11@t','{"role":"professional","full_name":"Pay Pro"}'),(pr2,'p12@t','{"role":"professional","full_name":"Pro Two"}'),(ad,'pa@t','{"role":"customer","full_name":"Boss"}');
  update public.profiles set role = 'super_admin' where id = ad; select id into pl from public.service_categories where slug = 'plumbing';
  insert into public.professional_profiles(user_id,slug,display_name,primary_category_id,verification_status,is_listed) values (pr,'s7-pro','S7 Pro',pl,'approved',true),(pr2,'s7-pro-two','S7 Pro Two',pl,'approved',true);
  select id into k from public.professional_profiles where user_id = pr; insert into public.verification_applications(professional_id,status,submitted_at) select id,'approved',now() from public.professional_profiles where user_id in (pr,pr2);

  -- rates
  perform t.check('rates: only a super admin can set them', t.fails(t.try(pr,'authenticated','select public.set_payment_rates(1000,''{}'',null)')) and t.fails(t.try(ad,'authenticated','select public.set_payment_rates(9000,''{}'',null)')) and t.fails(t.try(ad,'authenticated','select public.set_payment_rates(1000,''{"nope":100}'',null)')));
  r := t.try(ad,'authenticated','select public.set_payment_rates(1000,''{"plumbing":1200}'',200)'); perform t.check('rates: saved', r = 'ok' and (select value ->> 'default_bps' from public.platform_settings where key = 'commission') = '1000');

  -- three agreed jobs of 20,000
  for i in 1..4 loop
    b := t.val(cu,'authenticated', format('select public.request_quotation(%L,null,''Job %s'',''Please fix'')', k, i))::uuid;
    j := t.val(pr,'authenticated', format('select public.save_quotation(%L,null,null,''{}'',''[{"kind":"labour","description":"Work","quantity":1,"unit_price_minor":2000000}]'',true)::text', b))::jsonb;
    perform t.try(cu,'authenticated', format('select public.approve_quotation(%L)', j ->> 'quotation_id'));
    if i = 1 then b2 := b; elsif i = 2 then b3 := b; elsif i = 3 then b4 := b; end if;
  end loop;                                                                              -- b = job 4, b2 = 1, b3 = 2, b4 = 3
  j := t.val(cu,'authenticated', format('select public.booking_payment_summary(%L)::text', b2))::jsonb;
  perform t.check('summary: shows what is due and the service fee', j ->> 'due_minor' = '2000000' and j ->> 'fee_minor' = '40000' and j ->> 'can_pay' = 'true');
  perform t.check('summary: the professional cannot pay and does not see the fee', (t.val(pr,'authenticated', format('select public.booking_payment_summary(%L)::text', b2))::jsonb ->> 'can_pay') = 'false' and (t.val(pr,'authenticated', format('select public.booking_payment_summary(%L)::text', b2))::jsonb ->> 'fee_minor') = '0');
  perform t.check('summary: outsiders get nothing', t.val(cu2,'authenticated', format('select public.booking_payment_summary(%L)::text', b2)) is null);

  -- starting
  perform t.check('start: nobody can call it from the browser', t.fails(t.try(cu,'authenticated', format('select public.begin_payment(%L,%L,''paystack'',true)', b2, cu))) and t.fails(t.try(cu,'authenticated','select public.confirm_payment(''x'',''success'',1,''NGN'',true,now(),0,''card'')')));
  perform t.check('start: the server cannot start it for another customer', t.fails(t.try(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',true)', b2, cu2))));
  perform t.check('start: live money is refused', t.fails(t.try(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',false)', b2, cu))));
  j := t.val(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',true)::text', b2, cu))::jsonb; ref := j ->> 'reference';
  perform t.check('start: amount is the job plus the fee, worked out by the database', j ->> 'amount_minor' = '2040000');
  perform t.try(null,'service_role', format('select public.attach_checkout(%L,''https://checkout.paystack.com/x'')', j ->> 'id'));
  j2 := t.val(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',true)::text', b2, cu))::jsonb;
  perform t.check('start: pressing pay twice reuses the same checkout', j2 ->> 'reference' = ref and j2 ->> 'url' = 'https://checkout.paystack.com/x');
  perform t.check('start: the professional cannot read the checkout link', t.fails(t.try(pr,'authenticated','select url from public.payment_checkouts')));

  -- confirming
  r := t.val(null,'service_role', format('select public.confirm_payment(%L,''success'',100,''NGN'',true,now(),0,''card'')', ref)); perform t.check('confirm: a wrong amount is not accepted and is flagged', r = 'mismatch' and (select status = 'initiated' and problem is not null from public.payment_transactions where provider_reference = ref));
  r := t.val(null,'service_role', format('select public.confirm_payment(%L,''success'',2040000,''NGN'',false,now(),0,''card'')', ref)); perform t.check('confirm: a live result for a test payment is not accepted', r = 'mismatch');
  r := t.val(null,'service_role', format('select public.confirm_payment(%L,''failed'',null,null,true,null,null,null)', ref)); perform t.check('confirm: a declined card is recorded', r = 'failed' and (select status from public.bookings where id = b2) = 'confirmed');
  r := t.val(null,'service_role', format('select public.confirm_payment(%L,''success'',2040000,''NGN'',true,now(),40600,''card'')', ref)); perform t.check('confirm: a second try on the same checkout succeeds', r = 'succeeded' and (select status from public.bookings where id = b2) = 'payment_secured');
  n := (select count(*) from public.ledger_entries where booking_id = b2); r := t.val(null,'service_role', format('select public.confirm_payment(%L,''success'',2040000,''NGN'',true,now(),40600,''card'')', ref));
  perform t.check('confirm: the same news twice changes nothing', r = 'succeeded' and (select count(*) from public.ledger_entries where booking_id = b2) = n and (select count(*) from public.messages where booking_id = b2 and event = 'payment') = 1);
  perform t.check('confirm: unknown references are ignored', t.val(null,'service_role','select public.confirm_payment(''nope'',''success'',1,''NGN'',true,now(),0,''card'')') = 'unknown');
  perform t.check('confirm: both people are told once', (select count(*) from public.notifications where type = 'payment' and data ->> 'booking_id' = b2::text and user_id = cu) = 1 and (select count(*) from public.notifications where type = 'payment' and data ->> 'booking_id' = b2::text and user_id = pr) = 1);
  perform t.check('start: a paid job cannot be paid again', t.fails(t.try(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',true)', b2, cu))));

  -- price changes after payment
  perform t.check('change: the price cannot go down after payment', t.fails(t.try(pr,'authenticated', format('select public.request_change(%L,''Less work'',-500000)', b2))));
  cr := t.val(pr,'authenticated', format('select public.request_change(%L,''Extra pipe'',500000)', b2))::uuid; perform t.try(cu,'authenticated', format('select public.respond_change_request(%L,true)', cr));
  j := t.val(cu,'authenticated', format('select public.booking_payment_summary(%L)::text', b2))::jsonb; perform t.check('change: an accepted increase leaves only the difference to pay', j ->> 'due_minor' = '500000' and j ->> 'can_pay' = 'true');
  j := t.val(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',true)::text', b2, cu))::jsonb; r := t.val(null,'service_role', format('select public.confirm_payment(%L,''success'',510000,''NGN'',true,now(),0,''card'')', j ->> 'reference')); perform t.check('change: the difference is paid', r = 'succeeded');

  -- completion: commission and share
  perform t.check('commission: nothing is recorded before the job is complete', not exists (select 1 from public.commissions where booking_id = b2));
  perform t.try(pr,'authenticated', format('select public.schedule_job(%L, now() + interval ''1 day'')', b2)); perform t.try(pr,'authenticated', format('select public.transition_booking(%L,''in_progress'')', b2)); perform t.try(pr,'authenticated', format('select public.submit_completion(%L,''Done'')', b2)); perform t.try(cu,'authenticated', format('select public.transition_booking(%L,''completed'')', b2));
  perform t.check('commission: 12 percent for plumbing, on the job only and not on the fee', (select sum(amount_minor) from public.commissions where booking_id = b2) = 300000);
  perform t.check('share: the professional is owed the rest', (select sum(case when direction = 'credit' then amount_minor else -amount_minor end) from public.ledger_entries where booking_id = b2 and account = 'professional_payable') = 2200000);
  perform t.check('statement: shows job, commission and share', (select count(*) = 2 and sum(x.s) = 2200000 from (select (v ->> 'share_minor')::bigint s from jsonb_array_elements(t.val(pr,'authenticated','select jsonb_agg(to_jsonb(s))::text from public.professional_statement(null,null) s')::jsonb) v) x));
  perform t.check('statement: another professional sees none of it', t.val(pr2,'authenticated','select count(*)::text from public.professional_statement(null,null)') = '0');

  -- refund after completion
  perform t.check('refund: only the customer who paid can ask', t.fails(t.try(pr,'authenticated', format('select public.request_refund(%L,''please refund'')', b2))) and t.fails(t.try(cu2,'authenticated', format('select public.request_refund(%L,''please refund'')', b2))));
  perform t.check('refund: not more than was paid', t.fails(t.try(cu,'authenticated', format('select public.request_refund(%L,''please refund'',99999999)', b2))));
  perform t.try(cu,'authenticated', format('select public.request_refund(%L,''Small leak came back'',100000)', b2)); select id into rf from public.refunds where booking_id = b2;
  perform t.check('refund: a second request waits for the first', rf is not null and t.fails(t.try(cu,'authenticated', format('select public.request_refund(%L,''please refund again'')', b2))));
  perform t.check('refund: only an administrator decides', t.fails(t.try(cu,'authenticated', format('select public.decide_refund(%L,true)', rf))) and t.fails(t.try(pr,'authenticated', format('select public.decide_refund(%L,true)', rf))));
  perform t.check('refund: nothing can be sent before approval', t.val(null,'service_role', format('select public.claim_refund(%L)::text', rf)) is null);
  perform t.try(ad,'authenticated', format('select public.decide_refund(%L,true,''Goodwill'')', rf)); c := t.val(null,'service_role', format('select public.claim_refund(%L)::text', rf))::jsonb;
  perform t.check('refund: sent once, a second click gets nothing', c ->> 'amount_minor' = '100000' and t.val(null,'service_role', format('select public.claim_refund(%L)::text', rf)) is null);
  r := t.val(null,'service_role', format('select public.finish_refund(%L,''failed'')', c ->> 'reference')); perform t.check('refund: a failure goes back to the administrator', r = 'failed' and (select status = 'approved' and problem is not null from public.refunds where id = rf));
  c := t.val(null,'service_role', format('select public.claim_refund(%L)::text', rf))::jsonb; r := t.val(null,'service_role', format('select public.finish_refund(%L,''processed'',100000)', c ->> 'reference'));
  perform t.check('refund: completes on the next try with a new reference', r = 'completed' and c ->> 'reference' like '%-2');
  perform t.check('refund: commission is taken back in proportion', (select sum(reversed_minor) from public.commissions where booking_id = b2) = 12000 and (select sum(case when direction = 'credit' then amount_minor else -amount_minor end) from public.ledger_entries where booking_id = b2 and account = 'professional_payable') = 2112000);
  r := t.val(null,'service_role', format('select public.finish_refund(%L,''processed'',100000)', c ->> 'reference')); perform t.check('refund: the same news twice changes nothing', r = 'completed' and (select count(*) from public.messages where booking_id = b2 and body like 'Test refund sent%') = 1);

  -- paid twice: an old checkout is paid after a new one
  j := t.val(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',true)::text', b3, cu))::jsonb; ref := j ->> 'reference';
  perform t.val(null,'service_role', format('select public.confirm_payment(%L,''abandoned'',null,null,true,null,null,null)', ref));
  j := t.val(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',true)::text', b3, cu))::jsonb; ref2 := j ->> 'reference';
  perform t.val(null,'service_role', format('select public.confirm_payment(%L,''success'',2040000,''NGN'',true,now(),0,''card'')', ref2)); r := t.val(null,'service_role', format('select public.confirm_payment(%L,''success'',2040000,''NGN'',true,now(),0,''card'')', ref));
  perform t.check('duplicate: the second payment is recorded and its refund is queued in full', r = 'succeeded' and (select count(*) = 1 and max(amount_minor) = 2040000 from public.refunds where booking_id = b3 and status = 'requested'));

  -- cancelling a paid job
  j := t.val(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',true)::text', b4, cu))::jsonb; perform t.val(null,'service_role', format('select public.confirm_payment(%L,''success'',2040000,''NGN'',true,now(),0,''bank'')', j ->> 'reference'));
  r := t.try(cu,'authenticated', format('select public.transition_booking(%L,''cancelled'',''Travelling'')', b4)); select id into rf from public.refunds where booking_id = b4;
  perform t.check('cancel: a paid job can be cancelled and a full refund is queued', r = 'ok' and (select amount_minor from public.refunds where id = rf) = 2040000);
  perform t.try(ad,'authenticated', format('select public.decide_refund(%L,true)', rf)); c := t.val(null,'service_role', format('select public.claim_refund(%L)::text', rf))::jsonb; perform t.val(null,'service_role', format('select public.finish_refund(%L,''processed'',2040000)', c ->> 'reference'));
  perform t.check('cancel: the booking ends as refunded with no commission', (select status from public.bookings where id = b4) = 'refunded' and not exists (select 1 from public.commissions where booking_id = b4));
  -- paid after cancellation
  j := t.val(null,'service_role', format('select public.begin_payment(%L,%L,''paystack'',true)::text', b, cu))::jsonb; perform t.try(cu,'authenticated', format('select public.transition_booking(%L,''cancelled'')', b)); perform t.val(null,'service_role', format('select public.confirm_payment(%L,''success'',2040000,''NGN'',true,now(),0,''card'')', j ->> 'reference'));
  perform t.check('cancel: money that arrives after cancellation is queued for refund', (select count(*) from public.refunds where booking_id = b and status = 'requested') = 1);

  -- books
  perform t.check('ledger: every group of entries balances', not exists (select 1 from public.ledger_entries where entry_group is not null group by entry_group having sum(case when direction = 'debit' then amount_minor else -amount_minor end) <> 0));
  perform t.check('ledger: money at the provider equals payments less fees and refunds', (select sum(case when direction = 'debit' then amount_minor else -amount_minor end) from public.ledger_entries where account = 'provider_balance' and booking_id in (b,b2,b3,b4))
     = (select sum(amount_minor - provider_fee_minor) from public.payment_transactions where booking_id in (b,b2,b3,b4) and verified_at is not null) - (select sum(amount_minor) from public.refunds where booking_id in (b,b2,b3,b4) and status = 'completed'));
  perform t.check('payouts: still refused', t.fails(t.try(null,'service_role', format('insert into public.payouts(professional_id,amount_minor) values (%L,1000)', k))));
  perform t.check('payout details: a professional cannot write them directly', t.fails(t.try(pr,'authenticated', format('insert into public.payout_accounts(professional_id,bank_name,account_name,account_last4,verification_status) values (%L,''x'',''y'',''1234'',''verified'')', k))));
  r := t.try(null,'service_role', format('select public.save_payout_account(%L,''Zenith Bank'',''057'',''PAY PRO'',''0001'',''paystack'',''RCP_x'')', pr)); perform t.check('payout details: saved by the server and visible only to the owner', r = 'ok' and t.val(pr,'authenticated','select account_last4 from public.payout_accounts') = '0001' and t.val(pr2,'authenticated','select count(*)::text from public.payout_accounts') = '0');
  perform t.check('payables: administrators only', t.fails(t.try(pr,'authenticated','select * from public.admin_payables()')) and t.val(ad,'authenticated', format('select owed_minor::text from public.admin_payables() where professional_id = %L', k)) = '2112000');
  -- events
  r := t.val(null,'service_role','select public.open_payment_event(''paystack'',''ev-1'',''charge.success'',''{}'')'); perform t.check('events: new', r = 'new');
  r := t.val(null,'service_role','select public.open_payment_event(''paystack'',''ev-1'',''charge.success'',''{}'')'); perform t.check('events: unfinished ones are tried again', r = 'retry');
  perform t.try(null,'service_role','select public.close_payment_event(''paystack'',''ev-1'')'); perform t.check('events: finished ones are not', t.val(null,'service_role','select public.open_payment_event(''paystack'',''ev-1'',''charge.success'',''{}'')') = 'done');
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true); update public.platform_settings set value = '{"default_bps": null, "by_category": {}}' where key = 'commission'; update public.platform_settings set value = '{"default_bps": null}' where key = 'customer_fee';
end $$;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
do $$ begin if exists (select 1 from t.results where not ok) then raise exception 'database tests failed'; end if; end $$;
