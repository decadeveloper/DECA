-- DECA Stage 7 | 0019 | payments: checkout records, server confirmation, ledger, commission, refunds, payout details
-- Test money only. Live payments and payouts stay refused by the database until a super admin enables them.
-- Nothing here claims that DECA holds money in escrow. Safe to run more than once.

-- ---------- payment record: extra facts ----------
alter table public.payment_transactions
  add column if not exists service_fee_minor bigint not null default 0,      -- DECA customer fee inside amount_minor
  add column if not exists commission_bps int,                               -- rate agreed when payment started; null = no rate was set
  add column if not exists commission_rule text,
  add column if not exists provider_fee_minor bigint not null default 0,
  add column if not exists channel text,
  add column if not exists settled_at timestamptz,                           -- when commission and the professional's share were worked out
  add column if not exists problem text;                                     -- needs a person to look at it
create unique index if not exists payment_one_open_per_booking on public.payment_transactions(booking_id) where status in ('initiated','pending');
create index if not exists payment_tx_pro_idx on public.payment_transactions(professional_id, created_at desc);
create index if not exists payment_tx_customer_idx on public.payment_transactions(customer_id, created_at desc);

-- The checkout link is for the customer only, so it is not stored where the professional could read it.
create table if not exists public.payment_checkouts (transaction_id uuid primary key references public.payment_transactions(id) on delete cascade, url text not null, created_at timestamptz not null default now());
alter table public.payment_checkouts enable row level security;
revoke all on public.payment_checkouts from anon, authenticated;
grant all on public.payment_checkouts to service_role;

alter table public.refunds add column if not exists note text, add column if not exists problem text, add column if not exists attempt int not null default 0, add column if not exists sent_at timestamptz, add column if not exists completed_at timestamptz;
create unique index if not exists refunds_one_open_per_tx on public.refunds(transaction_id) where status in ('requested','approved','processing');
alter table public.commissions add column if not exists reversed_minor bigint not null default 0;

alter table public.ledger_entries add column if not exists entry_group uuid;
alter table public.ledger_entries drop constraint if exists ledger_entries_account_check;
alter table public.ledger_entries add constraint ledger_entries_account_check check (account in ('customer','platform_commission','service_fee','professional_payable','provider_fees','provider_balance','refund_liability'));
create index if not exists ledger_booking_idx on public.ledger_entries(booking_id);
create index if not exists ledger_tx_idx on public.ledger_entries(transaction_id);

-- ---------- guards ----------
create or replace function public.live_payments_enabled() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select value ->> 'live_payments_enabled' from public.platform_settings where key = 'features') = 'true', false) $$;

create or replace function public.guard_payment_transaction() returns trigger language plpgsql as $$
begin
  if new.custody_mode <> 'none' and not public.protected_payments_enabled() then raise exception 'protected payments are disabled: custody_mode must be none'; end if;
  if tg_op = 'INSERT' and not new.is_sandbox and not public.live_payments_enabled() then raise exception 'live payments are disabled: only test payments are accepted'; end if;
  if tg_op = 'UPDATE' then
    if new.amount_minor <> old.amount_minor or new.currency <> old.currency or new.provider_reference <> old.provider_reference
       or new.booking_id <> old.booking_id or new.customer_id <> old.customer_id or new.professional_id <> old.professional_id
       or new.is_sandbox <> old.is_sandbox or new.service_fee_minor <> old.service_fee_minor or new.commission_bps is distinct from old.commission_bps then
      raise exception 'payment identity and amount are immutable'; end if;
    -- A card can be declined, or a checkout left open, and then paid successfully with the same reference.
    if new.status is distinct from old.status and not (
         (old.status in ('initiated','pending') and new.status in ('pending','succeeded','failed','abandoned'))
      or (old.status in ('failed','abandoned') and new.status = 'succeeded')
      or (old.status = 'succeeded' and new.status in ('partially_refunded','refunded'))
      or (old.status = 'partially_refunded' and new.status = 'refunded')) then
      raise exception 'illegal payment status change % to %', old.status, new.status; end if;
  end if;
  return new;
end $$;

-- Payout details are written only by the server after the payment provider has accepted them.
drop policy if exists payout_acct_owner on public.payout_accounts;
create policy payout_acct_owner on public.payout_accounts for select using (public.owns_professional(professional_id));
revoke insert, update, delete on public.payout_accounts from authenticated;

-- A paid job can be confirmed directly as paid, and can still be cancelled (which asks for a refund).
insert into public.booking_transitions(from_status, to_status, actor) values
 ('confirmed','payment_secured','system'), ('payment_secured','cancelled','customer'), ('payment_secured','cancelled','professional'), ('payment_secured','cancelled','admin') on conflict do nothing;

-- ---------- ledger: every entry group must balance ----------
create or replace function public._post_ledger(p_tx uuid, p_booking uuid, p_memo text, p_lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := gen_random_uuid(); bal numeric;
begin
  select coalesce(sum(case when l ->> 1 = 'debit' then (l ->> 2)::bigint else -(l ->> 2)::bigint end), 0) into bal from jsonb_array_elements(p_lines) l;
  if bal <> 0 then raise exception 'ledger entries do not balance: %', p_memo; end if;
  insert into public.ledger_entries(transaction_id, booking_id, account, direction, amount_minor, memo, entry_group)
    select p_tx, p_booking, l ->> 0, l ->> 1, (l ->> 2)::bigint, p_memo, g from jsonb_array_elements(p_lines) l where (l ->> 2)::bigint > 0;
end $$;

create or replace function public._naira(p_minor bigint) returns text language sql immutable as $$
  select '₦' || regexp_replace(to_char(p_minor / 100.0, 'FM999,999,999,990.00'), '\.00$', '') $$;

-- ---------- what is owed on a booking ----------
create or replace function public._booking_due(p_booking uuid, out service_total bigint, out service_paid bigint, out due bigint) language sql stable security definer set search_path = public as $$
  select t.total, t.paid, greatest(0, t.total - t.paid) from (
    select coalesce(b.agreed_amount_minor, 0) + b.approved_changes_minor as total,
           coalesce((select sum(p.amount_minor - p.service_fee_minor) from public.payment_transactions p where p.booking_id = b.id and p.status in ('succeeded','partially_refunded')), 0)::bigint as paid
      from public.bookings b where b.id = p_booking) t $$;
create or replace function public._setting_bps(p_key text, p_field text) returns int language sql stable security definer set search_path = public as $$
  select nullif(value ->> p_field, '')::int from public.platform_settings where key = p_key $$;

-- For the two people in the booking and administrators.
create or replace function public.booking_payment_summary(p_booking uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b public.bookings; d record; fee_bps int; me_customer boolean;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not (public.is_booking_participant(p_booking) or public.is_admin()) then return null; end if;
  me_customer := b.customer_id = auth.uid();
  select * into d from public._booking_due(p_booking); fee_bps := coalesce(public._setting_bps('customer_fee', 'default_bps'), 0);
  return jsonb_build_object('currency', b.currency, 'total_minor', d.service_total, 'paid_minor', d.service_paid, 'due_minor', d.due,
    'fee_minor', case when me_customer then round(d.due * fee_bps / 10000.0)::bigint else 0 end,
    'refunded_minor', coalesce((select sum(r.amount_minor) from public.refunds r where r.booking_id = b.id and r.status = 'completed'), 0),
    'can_pay', me_customer and d.due > 0 and b.agreed_amount_minor is not null and b.status in ('confirmed','awaiting_payment','payment_secured','scheduled','in_progress','awaiting_customer_confirmation','completed'),
    'open_reference', case when me_customer then (select provider_reference from public.payment_transactions where booking_id = b.id and status in ('initiated','pending') limit 1) end,
    'refundable_minor', coalesce((select sum(p.amount_minor - coalesce((select sum(r.amount_minor) from public.refunds r where r.transaction_id = p.id and r.status <> 'rejected'), 0)) from public.payment_transactions p where p.booking_id = b.id and p.status in ('succeeded','partially_refunded')), 0),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'amount_minor', r.amount_minor, 'status', r.status, 'reason', r.reason, 'note', r.note, 'created_at', r.created_at) order by r.created_at desc) from public.refunds r where r.booking_id = b.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'reference', p.provider_reference, 'amount_minor', case when me_customer or public.is_admin() then p.amount_minor else p.amount_minor - p.service_fee_minor end, 'status', p.status, 'is_sandbox', p.is_sandbox, 'paid_at', p.paid_at, 'created_at', p.created_at) order by p.created_at desc)
       from public.payment_transactions p where p.booking_id = b.id and p.status in ('succeeded','partially_refunded','refunded')), '[]'::jsonb));
end $$;

-- ---------- starting a payment (server only; the server passes the signed-in customer) ----------
create or replace function public.begin_payment(p_booking uuid, p_customer uuid, p_provider text, p_sandbox boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bookings; d record; t public.payment_transactions; fee bigint; cat text; rule text; bps int; u text; amt bigint;
begin
  if not public.is_service_role() then raise exception 'service role only'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if b.id is null or b.customer_id <> p_customer then raise exception 'booking not found'; end if;
  if b.agreed_amount_minor is null or b.status not in ('confirmed','awaiting_payment','payment_secured','scheduled','in_progress','awaiting_customer_confirmation','completed') then raise exception 'this booking cannot be paid now'; end if;
  select * into d from public._booking_due(p_booking); if d.due <= 0 then raise exception 'this booking is already paid'; end if;
  fee := round(d.due * coalesce(public._setting_bps('customer_fee', 'default_bps'), 0) / 10000.0); amt := d.due + fee;
  select * into t from public.payment_transactions where booking_id = b.id and status in ('initiated','pending');
  if t.id is not null then
    select url into u from public.payment_checkouts where transaction_id = t.id;
    if u is not null and t.amount_minor = amt and t.is_sandbox = p_sandbox and t.created_at > now() - interval '12 hours' then
      return jsonb_build_object('id', t.id, 'reference', t.provider_reference, 'amount_minor', t.amount_minor, 'currency', t.currency, 'url', u); end if;
    update public.payment_transactions set status = 'abandoned' where id = t.id;
  end if;
  if (select count(*) from public.payment_transactions where customer_id = p_customer and created_at > now() - interval '1 hour') >= 15 then raise exception 'too many payment attempts; please try again in an hour'; end if;
  select c.slug into cat from public.service_categories c where c.id = coalesce((select s.category_id from public.professional_services s where s.id = b.service_id), (select p.primary_category_id from public.professional_profiles p where p.id = b.professional_id));
  select nullif(value -> 'by_category' ->> cat, '')::int into bps from public.platform_settings where key = 'commission';
  if bps is not null then rule := 'category:' || cat; else bps := public._setting_bps('commission', 'default_bps'); rule := case when bps is null then null else 'default' end; end if;
  insert into public.payment_transactions(booking_id, quotation_id, customer_id, professional_id, provider, provider_reference, idempotency_key, amount_minor, currency, is_sandbox, service_fee_minor, commission_bps, commission_rule)
    values (b.id, b.quotation_id, b.customer_id, b.professional_id, p_provider, 'deca-' || replace(gen_random_uuid()::text, '-', ''), gen_random_uuid()::text, amt, b.currency, p_sandbox, fee, bps, rule) returning * into t;
  return jsonb_build_object('id', t.id, 'reference', t.provider_reference, 'amount_minor', t.amount_minor, 'currency', t.currency, 'url', null);
end $$;
create or replace function public.attach_checkout(p_transaction uuid, p_url text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_service_role() then raise exception 'service role only'; end if;
  insert into public.payment_checkouts(transaction_id, url) values (p_transaction, p_url) on conflict (transaction_id) do update set url = excluded.url;
end $$;

-- ---------- commission and the professional's share, once the job is complete ----------
create or replace function public._settle_booking(p_booking uuid) returns void language plpgsql security definer set search_path = public as $$
declare t public.payment_transactions; svc bigint; svc_ref bigint; refunded bigint; fee_left bigint; com bigint;
begin
  if not exists (select 1 from public.bookings where id = p_booking and status = 'completed') then return; end if;
  for t in select * from public.payment_transactions where booking_id = p_booking and settled_at is null and status in ('succeeded','partially_refunded') order by created_at for update loop
    if exists (select 1 from public.refunds where transaction_id = t.id and status in ('requested','approved','processing')) then continue; end if;   -- wait for the decision
    select coalesce(sum(amount_minor), 0) into refunded from public.refunds where transaction_id = t.id and status = 'completed';
    svc := t.amount_minor - t.service_fee_minor; svc_ref := least(refunded, svc); fee_left := t.service_fee_minor - (refunded - svc_ref);
    com := case when t.commission_bps is null then 0 else round((svc - svc_ref) * t.commission_bps / 10000.0) end;
    perform public._post_ledger(t.id, t.booking_id, 'job completed', jsonb_build_array(jsonb_build_array('customer','debit', svc - svc_ref + fee_left), jsonb_build_array('platform_commission','credit', com),
      jsonb_build_array('service_fee','credit', fee_left), jsonb_build_array('professional_payable','credit', svc - svc_ref - com)));
    if t.commission_bps is not null then
      insert into public.commissions(transaction_id, booking_id, rate_bps, rule, amount_minor) values (t.id, t.booking_id, t.commission_bps, jsonb_build_object('rule', t.commission_rule), com) on conflict (transaction_id) do nothing; end if;
    update public.payment_transactions set settled_at = now() where id = t.id;
  end loop;
end $$;

create or replace function public.trg_booking_money() returns trigger language plpgsql security definer set search_path = public as $$
declare t public.payment_transactions; left_over bigint;
begin
  if new.status = 'completed' then perform public._settle_booking(new.id);
  elsif new.status = 'cancelled' then
    for t in select * from public.payment_transactions where booking_id = new.id and status in ('succeeded','partially_refunded') loop
      left_over := t.amount_minor - coalesce((select sum(amount_minor) from public.refunds where transaction_id = t.id and status <> 'rejected'), 0);
      if left_over > 0 and not exists (select 1 from public.refunds where transaction_id = t.id and status in ('requested','approved','processing')) then
        insert into public.refunds(transaction_id, booking_id, amount_minor, reason) values (t.id, new.id, left_over, 'Booking cancelled');
        perform public.notify_admins('refund', 'Refund to review: booking cancelled', new.reference, jsonb_build_object('booking_id', new.id)); end if;
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists bookings_money on public.bookings;
create trigger bookings_money after update of status on public.bookings for each row when (new.status is distinct from old.status and new.status in ('completed','cancelled')) execute function public.trg_booking_money();

-- ---------- recording the provider's answer (server only, after asking the provider directly) ----------
create or replace function public.confirm_payment(p_reference text, p_status text, p_amount bigint, p_currency text, p_sandbox boolean, p_paid_at timestamptz, p_fee bigint, p_channel text) returns text
language plpgsql security definer set search_path = public as $$
declare t public.payment_transactions; b public.bookings; d record; pro uuid; excess bigint; dj jsonb;
begin
  if not public.is_service_role() then raise exception 'service role only'; end if;
  select booking_id into t.booking_id from public.payment_transactions where provider_reference = p_reference;
  if t.booking_id is null then return 'unknown'; end if;
  select * into b from public.bookings where id = t.booking_id for update;              -- same lock order everywhere: booking, then payment
  select * into t from public.payment_transactions where provider_reference = p_reference for update;
  if t.status in ('succeeded','partially_refunded','refunded') then return 'succeeded'; end if;   -- already recorded
  if p_status <> 'success' then
    if p_status in ('failed','abandoned') and t.status in ('initiated','pending') then update public.payment_transactions set status = p_status::public.payment_status where id = t.id;
    elsif p_status not in ('failed','abandoned') and t.status = 'initiated' then update public.payment_transactions set status = 'pending' where id = t.id; end if;
    return case when p_status in ('failed','abandoned') then p_status else 'pending' end;
  end if;
  if p_amount is distinct from t.amount_minor or p_currency is distinct from t.currency::text or p_sandbox is distinct from t.is_sandbox then
    if t.problem is null then
      update public.payment_transactions set problem = format('Provider reported %s %s (%s), expected %s %s', p_amount, p_currency, case when p_sandbox then 'test' else 'live' end, t.amount_minor, t.currency) where id = t.id;
      perform public.notify_admins('payment', 'Payment does not match', t.provider_reference, jsonb_build_object('booking_id', b.id)); end if;
    return 'mismatch';
  end if;
  update public.payment_transactions set status = 'succeeded', verified_at = now(), verified_amount_minor = p_amount, verified_currency = p_currency, paid_at = coalesce(p_paid_at, now()),
         provider_fee_minor = least(greatest(coalesce(p_fee, 0), 0), t.amount_minor), channel = left(p_channel, 40), problem = null where id = t.id returning * into t;
  perform public._post_ledger(t.id, b.id, 'customer payment', jsonb_build_array(jsonb_build_array('provider_balance','debit', t.amount_minor), jsonb_build_array('customer','credit', t.amount_minor)));
  if t.provider_fee_minor > 0 then perform public._post_ledger(t.id, b.id, 'provider fee', jsonb_build_array(jsonb_build_array('provider_fees','debit', t.provider_fee_minor), jsonb_build_array('provider_balance','credit', t.provider_fee_minor))); end if;
  select user_id into pro from public.professional_profiles where id = b.professional_id; dj := jsonb_build_object('booking_id', b.id, 'reference', b.reference);
  perform public.post_system_message(b.conversation_id, b.customer_id, 'payment', case when t.is_sandbox then 'Test payment received: ' else 'Payment received: ' end || public._naira(t.amount_minor - t.service_fee_minor) || ' for ' || b.title, b.id);

  if b.status in ('cancelled','refunded') then                                          -- paid after the booking ended
    insert into public.refunds(transaction_id, booking_id, amount_minor, reason) values (t.id, b.id, t.amount_minor, 'Paid after the booking was cancelled') on conflict do nothing;
    perform public.notify_admins('refund', 'Refund to review: paid after cancellation', b.reference, dj);
  else
    select * into d from public._booking_due(b.id); excess := d.service_paid - d.service_total;
    if excess > 0 then
      insert into public.refunds(transaction_id, booking_id, amount_minor, reason) values (t.id, b.id, case when excess >= t.amount_minor - t.service_fee_minor then t.amount_minor else excess end, 'Paid more than the agreed amount') on conflict do nothing;
      perform public.notify_admins('refund', 'Refund to review: paid more than agreed', b.reference, dj); end if;
    if b.status in ('confirmed','awaiting_payment') and d.due = 0 then perform public._apply_booking_transition(b.id, 'payment_secured', 'system', null, null);
    else perform public.notify(pro, 'payment', 'Payment received', b.title, dj); perform public.notify(b.customer_id, 'payment', 'Payment received', b.title, dj); end if;
    perform public._settle_booking(b.id);
  end if;
  return 'succeeded';
end $$;
create or replace function public.fail_payment_start(p_transaction uuid) returns void language plpgsql security definer set search_path = public as $$
begin if not public.is_service_role() then raise exception 'service role only'; end if; update public.payment_transactions set status = 'failed' where id = p_transaction and status = 'initiated'; end $$;

-- The payment message above already says it with the amount, so the booking step does not repeat it.
drop trigger if exists booking_events_chat on public.booking_events;
create trigger booking_events_chat after insert on public.booking_events for each row when (new.to_status <> 'payment_secured') execute function public.booking_event_to_chat();

-- ---------- refunds ----------
create or replace function public.request_refund(p_booking uuid, p_reason text, p_amount_minor bigint default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; t public.payment_transactions; want bigint; avail bigint; take bigint; total bigint := 0;
begin
  select * into b from public.bookings where id = p_booking for update;
  if b.id is null or b.customer_id <> auth.uid() or public.current_user_role() is distinct from 'customer' then raise exception 'booking not found'; end if;
  if char_length(trim(coalesce(p_reason, ''))) not between 5 and 500 then raise exception 'say why you are asking for a refund'; end if;
  if exists (select 1 from public.refunds where booking_id = b.id and status in ('requested','approved','processing')) then raise exception 'a refund is already being looked at'; end if;
  if (select count(*) from public.refunds where booking_id = b.id and requested_by = auth.uid()) >= 5 then raise exception 'please contact DECA support about this booking'; end if;
  select coalesce(sum(p.amount_minor - coalesce((select sum(r.amount_minor) from public.refunds r where r.transaction_id = p.id and r.status <> 'rejected'), 0)), 0) into total from public.payment_transactions p where p.booking_id = b.id and p.status in ('succeeded','partially_refunded');
  if total <= 0 then raise exception 'there is no payment to refund'; end if;
  want := coalesce(p_amount_minor, total); if want <= 0 or want > total then raise exception 'the refund cannot be more than what was paid'; end if;
  for t in select * from public.payment_transactions where booking_id = b.id and status in ('succeeded','partially_refunded') order by created_at desc loop
    exit when want <= 0;
    avail := t.amount_minor - coalesce((select sum(amount_minor) from public.refunds where transaction_id = t.id and status <> 'rejected'), 0); take := least(avail, want);
    if take > 0 then insert into public.refunds(transaction_id, booking_id, amount_minor, reason, requested_by) values (t.id, b.id, take, trim(p_reason), auth.uid()); want := want - take; end if;
  end loop;
  perform public.notify_admins('refund', 'Refund requested', b.reference, jsonb_build_object('booking_id', b.id));
  perform public.notify((select user_id from public.professional_profiles where id = b.professional_id), 'payment', 'The customer asked for a refund', b.title, jsonb_build_object('booking_id', b.id));
end $$;

create or replace function public.decide_refund(p_refund uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.refunds; cust uuid;
begin
  if not public.is_admin() then raise exception 'administrators only'; end if;
  select * into r from public.refunds where id = p_refund for update;
  if r.id is null then raise exception 'refund not found'; end if;
  if r.status <> 'requested' then raise exception 'this refund was already decided'; end if;
  if not p_approve and char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'give a reason the customer can read'; end if;
  update public.refunds set status = case when p_approve then 'approved'::public.refund_status else 'rejected' end, note = nullif(left(trim(p_note), 500), ''), approved_by = auth.uid() where id = r.id;
  select customer_id into cust from public.bookings where id = r.booking_id;
  perform public.notify(cust, 'payment', case when p_approve then 'Your refund was approved' else 'Your refund was not approved' end, nullif(left(trim(p_note), 80), ''), jsonb_build_object('booking_id', r.booking_id));
  if not p_approve then perform public._settle_booking(r.booking_id); end if;
end $$;

-- Claiming moves an approved refund to processing exactly once, so a double click cannot refund twice.
create or replace function public.claim_refund(p_refund uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.refunds; t public.payment_transactions;
begin
  if not public.is_service_role() then raise exception 'service role only'; end if;
  update public.refunds set status = 'processing', attempt = attempt + 1, sent_at = now(), problem = null, provider_reference = 'deca-rf-' || replace(id::text, '-', '') || '-' || (attempt + 1) where id = p_refund and status = 'approved' returning * into r;
  if r.id is null then return null; end if;
  select * into t from public.payment_transactions where id = r.transaction_id;
  return jsonb_build_object('reference', r.provider_reference, 'transaction_reference', t.provider_reference, 'amount_minor', r.amount_minor, 'currency', t.currency, 'sandbox', t.is_sandbox);
end $$;
create or replace function public.release_refund(p_reference text, p_problem text) returns void language plpgsql security definer set search_path = public as $$
begin if not public.is_service_role() then raise exception 'service role only'; end if; update public.refunds set status = 'approved', problem = left(p_problem, 300) where provider_reference = p_reference and status = 'processing'; end $$;

create or replace function public.finish_refund(p_reference text, p_state text, p_amount bigint default null) returns text
language plpgsql security definer set search_path = public as $$
declare r public.refunds; t public.payment_transactions; b public.bookings; before bigint; after bigint; svc bigint; svc_d bigint; fee_d bigint; com_d bigint; bid uuid;
begin
  if not public.is_service_role() then raise exception 'service role only'; end if;
  select booking_id into bid from public.refunds where provider_reference = p_reference; if bid is null then return 'unknown'; end if;
  select * into b from public.bookings where id = bid for update;
  select * into r from public.refunds where provider_reference = p_reference for update;
  if r.status <> 'processing' then return r.status::text; end if;
  if p_state = 'failed' then
    update public.refunds set status = 'approved', problem = 'Paystack could not complete this refund. Try again, or refund the customer another way.' where id = r.id;
    perform public.notify_admins('refund', 'Refund failed', b.reference, jsonb_build_object('booking_id', b.id)); return 'failed';
  elsif p_state = 'needs-attention' then
    if r.problem is null then update public.refunds set problem = 'Paystack needs the customer''s bank details. Open Refunds in your Paystack dashboard to add them.' where id = r.id;
      perform public.notify_admins('refund', 'Refund needs bank details', b.reference, jsonb_build_object('booking_id', b.id)); end if; return 'needs-attention';
  elsif p_state <> 'processed' then return 'processing'; end if;
  if p_amount is not null and p_amount <> r.amount_minor then
    update public.refunds set problem = format('Paystack reported %s, expected %s. Check your Paystack dashboard.', p_amount, r.amount_minor) where id = r.id; return 'mismatch'; end if;

  select * into t from public.payment_transactions where id = r.transaction_id for update;
  select coalesce(sum(amount_minor), 0) into before from public.refunds where transaction_id = t.id and status = 'completed'; after := before + r.amount_minor;
  update public.refunds set status = 'completed', problem = null, completed_at = now() where id = r.id;
  update public.payment_transactions set status = case when after >= t.amount_minor then 'refunded'::public.payment_status else 'partially_refunded' end where id = t.id;
  if t.settled_at is null then
    perform public._post_ledger(t.id, b.id, 'refund', jsonb_build_array(jsonb_build_array('customer','debit', r.amount_minor), jsonb_build_array('provider_balance','credit', r.amount_minor)));
  else                                                                                  -- already shared out: take it back from each share
    svc := t.amount_minor - t.service_fee_minor; svc_d := least(after, svc) - least(before, svc); fee_d := r.amount_minor - svc_d;
    com_d := case when t.commission_bps is null then 0 else round((svc - least(before, svc)) * t.commission_bps / 10000.0) - round((svc - least(after, svc)) * t.commission_bps / 10000.0) end;
    perform public._post_ledger(t.id, b.id, 'refund after completion', jsonb_build_array(jsonb_build_array('professional_payable','debit', svc_d - com_d), jsonb_build_array('platform_commission','debit', com_d), jsonb_build_array('service_fee','debit', fee_d), jsonb_build_array('provider_balance','credit', r.amount_minor)));
    update public.commissions set reversed_minor = reversed_minor + com_d where transaction_id = t.id;
  end if;
  perform public.post_system_message(b.conversation_id, b.customer_id, 'payment', case when t.is_sandbox then 'Test refund sent: ' else 'Refund sent: ' end || public._naira(r.amount_minor) || ' for ' || b.title, b.id);
  if b.status in ('cancelled','disputed','payment_secured') and not exists (select 1 from public.payment_transactions where booking_id = b.id and status in ('succeeded','partially_refunded')) then
    perform public._apply_booking_transition(b.id, 'refunded', 'system', null, null);
  else perform public.notify(b.customer_id, 'payment', 'Your refund was sent', b.title, jsonb_build_object('booking_id', b.id)); end if;
  perform public._settle_booking(b.id);
  return 'completed';
end $$;

-- ---------- price changes after payment: increases leave a balance to pay; decreases need a refund instead ----------
create or replace function public._price_locked(p_booking uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.payment_transactions where booking_id = p_booking and (status in ('succeeded','partially_refunded') or (status in ('initiated','pending') and created_at > now() - interval '12 hours'))) $$;
create or replace function public.request_change(p_booking uuid, p_description text, p_delta_minor bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bookings; cid uuid;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not public.is_booking_participant(p_booking) then raise exception 'booking not found'; end if;
  if b.status not in ('confirmed','awaiting_payment','payment_secured','scheduled','in_progress') then raise exception 'changes can only be requested before the work is finished'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'describe the change'; end if;
  if coalesce(b.agreed_amount_minor, 0) + b.approved_changes_minor + p_delta_minor <= 0 then raise exception 'the new total must stay above zero'; end if;
  if p_delta_minor < 0 and public._price_locked(p_booking) then raise exception 'this job has been paid, so the price cannot go down; ask for a refund instead'; end if;
  insert into public.booking_change_requests(booking_id, requested_by, description, amount_delta_minor) values (p_booking, auth.uid(), left(p_description, 1000), p_delta_minor) returning id into cid;
  perform public.notify(case when b.customer_id = auth.uid() then (select user_id from public.professional_profiles where id = b.professional_id) else b.customer_id end, 'booking', 'Change requested', left(p_description, 80), jsonb_build_object('booking_id', b.id));
  return cid;
end $$;
create or replace function public.respond_change_request(p_request uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.booking_change_requests; b public.bookings; bid uuid;
begin
  select booking_id into bid from public.booking_change_requests where id = p_request; if bid is null then raise exception 'request not found'; end if;
  select * into b from public.bookings where id = bid for update; select * into r from public.booking_change_requests where id = p_request for update;
  if not public.is_booking_participant(b.id) or r.requested_by = auth.uid() then raise exception 'only the other party can respond'; end if;
  if r.status <> 'pending' then raise exception 'this request was already answered'; end if;
  if p_approve then
    if b.status not in ('confirmed','awaiting_payment','payment_secured','scheduled','in_progress') then raise exception 'changes can no longer be applied'; end if;
    if coalesce(b.agreed_amount_minor, 0) + b.approved_changes_minor + r.amount_delta_minor <= 0 then raise exception 'the new total must stay above zero'; end if;
    if r.amount_delta_minor < 0 and public._price_locked(b.id) then raise exception 'this job has been paid, so the price cannot go down; ask for a refund instead'; end if;
    perform public.internal_flag_on();
    update public.bookings set approved_changes_minor = approved_changes_minor + r.amount_delta_minor where id = b.id;
  end if;
  update public.booking_change_requests set status = case when p_approve then 'approved' else 'rejected' end, responded_at = now() where id = r.id;
end $$;

-- ---------- webhook events: record once, process until done ----------
create or replace function public.open_payment_event(p_provider text, p_event_id text, p_event_type text, p_payload jsonb) returns text language plpgsql security definer set search_path = public as $$
declare done timestamptz;
begin
  if public.record_payment_event(p_provider, p_event_id, p_event_type, true, p_payload) then return 'new'; end if;
  select processed_at into done from public.payment_events where provider = p_provider and provider_event_id = p_event_id;
  return case when done is null then 'retry' else 'done' end;
end $$;
create or replace function public.close_payment_event(p_provider text, p_event_id text, p_reference text default null) returns void language plpgsql security definer set search_path = public as $$
begin if not public.is_service_role() then raise exception 'service role only'; end if;
  update public.payment_events set processed_at = now(), transaction_id = coalesce(transaction_id, (select id from public.payment_transactions where provider_reference = p_reference)) where provider = p_provider and provider_event_id = p_event_id; end $$;
create or replace function public.alert_admins(p_title text, p_body text) returns void language plpgsql security definer set search_path = public as $$
begin if not public.is_service_role() then raise exception 'service role only'; end if; perform public.notify_admins('payment', left(p_title, 120), left(p_body, 200)); end $$;

-- ---------- professional: figures, statement, payout details ----------
create or replace function public.professional_statement(p_from date, p_to date) returns table (paid_on date, reference text, job text, booking_reference text, amount_minor bigint, refunded_minor bigint, commission_minor bigint, share_minor bigint, settled boolean, is_sandbox boolean)
language sql stable security definer set search_path = public as $$
  select (t.paid_at at time zone 'Africa/Lagos')::date, t.provider_reference, b.title, b.reference, t.amount_minor - t.service_fee_minor, least(x.ref, t.amount_minor - t.service_fee_minor), coalesce(c.amount_minor - c.reversed_minor, 0),
         case when t.settled_at is null then 0 else t.amount_minor - t.service_fee_minor - least(x.ref, t.amount_minor - t.service_fee_minor) - coalesce(c.amount_minor - c.reversed_minor, 0) end, t.settled_at is not null, t.is_sandbox
    from public.payment_transactions t join public.bookings b on b.id = t.booking_id left join public.commissions c on c.transaction_id = t.id
    cross join lateral (select coalesce(sum(r.amount_minor), 0)::bigint ref from public.refunds r where r.transaction_id = t.id and r.status = 'completed') x
   where public.owns_professional(t.professional_id) and t.status in ('succeeded','partially_refunded','refunded')
     and (p_from is null or (t.paid_at at time zone 'Africa/Lagos')::date >= p_from) and (p_to is null or (t.paid_at at time zone 'Africa/Lagos')::date <= p_to)
   order by t.paid_at desc limit 1000 $$;
create or replace function public.admin_payables() returns table (professional_id uuid, display_name text, owed_minor bigint, has_account boolean) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'administrators only'; end if;
  return query select p.id, p.display_name, sum(case when l.direction = 'credit' then l.amount_minor else -l.amount_minor end)::bigint, exists (select 1 from public.payout_accounts a where a.professional_id = p.id)
    from public.ledger_entries l join public.bookings b on b.id = l.booking_id join public.professional_profiles p on p.id = b.professional_id where l.account = 'professional_payable' group by p.id, p.display_name having sum(case when l.direction = 'credit' then l.amount_minor else -l.amount_minor end) <> 0 order by 3 desc;
end $$;
create or replace function public.save_payout_account(p_user uuid, p_bank_name text, p_bank_code text, p_account_name text, p_last4 text, p_provider text, p_recipient text) returns void language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if not public.is_service_role() then raise exception 'service role only'; end if;
  select id into pid from public.professional_profiles where user_id = p_user and deleted_at is null; if pid is null then raise exception 'complete your profile first'; end if;
  if p_last4 !~ '^\d{4}$' then raise exception 'invalid account'; end if;
  insert into public.payout_accounts(professional_id, bank_name, bank_code, account_name, account_last4, provider, provider_recipient_code, verification_status) values (pid, p_bank_name, p_bank_code, p_account_name, p_last4, p_provider, p_recipient, 'verified')
    on conflict (professional_id) do update set bank_name = excluded.bank_name, bank_code = excluded.bank_code, account_name = excluded.account_name, account_last4 = excluded.account_last4, provider = excluded.provider, provider_recipient_code = excluded.provider_recipient_code, verification_status = 'verified';
  perform public.notify(p_user, 'payment', 'Your payout account was changed', p_bank_name || ' ending ' || p_last4 || '. If this was not you, contact support@getdeca.com.ng.', '{}');
end $$;

-- Dashboard figures now include agreed price changes and commission that was given back.
create or replace function public.professional_dashboard() returns jsonb
language sql stable set search_path = public as $$
  with me as (select id, rating_avg, review_count, verification_status from public.professional_profiles where user_id = auth.uid() and deleted_at is null),
       bk as (select b.* from public.bookings b join me on me.id = b.professional_id)
  select coalesce((select jsonb_build_object(
    'professional_id', me.id, 'verification_status', me.verification_status, 'rating_avg', me.rating_avg, 'review_count', me.review_count,
    'enquiries_new', (select count(*) from bk where status = 'quotation_requested'),
    'quotations_draft', (select count(*) from public.quotations q where q.professional_id = me.id and q.status = 'draft'),
    'quotations_pending', (select count(*) from public.quotations q where q.professional_id = me.id and q.status = 'sent'),
    'bookings_upcoming', (select count(*) from bk where status in ('confirmed','awaiting_payment','payment_secured','scheduled')),
    'jobs_active', (select count(*) from bk where status in ('in_progress','awaiting_customer_confirmation')),
    'jobs_completed', (select count(*) from bk where status = 'completed'),
    'unread_messages', (select count(*) from public.messages m join public.conversation_participants cp on cp.conversation_id = m.conversation_id and cp.user_id = auth.uid()
                         where m.sender_id <> auth.uid() and m.deleted_at is null and (cp.last_read_at is null or m.created_at > cp.last_read_at)),
    'gross_completed_minor', coalesce((select sum(agreed_amount_minor + approved_changes_minor) from bk where status = 'completed'), 0),
    'commission_minor', coalesce((select sum(c.amount_minor - c.reversed_minor) from public.commissions c join bk on bk.id = c.booking_id), 0),
    'payout_pending_minor', coalesce((select sum(amount_minor) from public.payouts p where p.professional_id = me.id and p.status in ('pending','processing')), 0),
    'payout_paid_minor', coalesce((select sum(amount_minor) from public.payouts p where p.professional_id = me.id and p.status = 'paid'), 0),
    'by_status', coalesce((select jsonb_object_agg(s.status, s.n) from (select status, count(*) n from bk group by status) s), '{}'::jsonb),
    'quotations_sent_total', (select count(*) from public.quotations q where q.professional_id = me.id and q.status <> 'draft')
  ) from me), '{}'::jsonb) $$;

-- ---------- rates (super admin only) ----------
create or replace function public.set_payment_rates(p_commission_bps int, p_by_category jsonb, p_fee_bps int) returns void language plpgsql security definer set search_path = public as $$
declare k text; v jsonb;
begin
  if not public.is_super_admin() then raise exception 'only a super admin can change rates'; end if;
  if p_commission_bps is not null and p_commission_bps not between 0 and 5000 or p_fee_bps is not null and p_fee_bps not between 0 and 2000 then raise exception 'check the percentages'; end if;
  for k, v in select * from jsonb_each(coalesce(p_by_category, '{}')) loop
    if jsonb_typeof(v) <> 'number' or v::text !~ '^\d{1,4}$' or v::text::int > 5000 or not exists (select 1 from public.service_categories where slug = k) then raise exception 'check the category percentages'; end if; end loop;
  update public.platform_settings set value = jsonb_build_object('default_bps', p_commission_bps, 'by_category', coalesce(p_by_category, '{}')), updated_by = auth.uid() where key = 'commission';
  update public.platform_settings set value = jsonb_build_object('default_bps', p_fee_bps), updated_by = auth.uid() where key = 'customer_fee';
end $$;

-- ---------- privileges ----------
do $$ declare f text; begin
  foreach f in array array['_post_ledger(uuid,uuid,text,jsonb)','_naira(bigint)','_booking_due(uuid)','_setting_bps(text,text)','_settle_booking(uuid)','_price_locked(uuid)'] loop execute format('revoke all on function public.%s from public, anon, authenticated', f); end loop;
  foreach f in array array['begin_payment(uuid,uuid,text,boolean)','attach_checkout(uuid,text)','confirm_payment(text,text,bigint,text,boolean,timestamptz,bigint,text)','fail_payment_start(uuid)','claim_refund(uuid)','release_refund(text,text)','finish_refund(text,text,bigint)',
    'open_payment_event(text,text,text,jsonb)','close_payment_event(text,text,text)','alert_admins(text,text)','save_payout_account(uuid,text,text,text,text,text,text)'] loop execute format('revoke all on function public.%s from public, anon, authenticated', f); execute format('grant execute on function public.%s to service_role', f); end loop;
  foreach f in array array['booking_payment_summary(uuid)','request_refund(uuid,text,bigint)','decide_refund(uuid,boolean,text)','request_change(uuid,text,bigint)','respond_change_request(uuid,boolean)','professional_statement(date,date)','admin_payables()','set_payment_rates(int,jsonb,int)'] loop execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated, service_role', f); end loop;
end $$;
