-- DECA Stage 8 | 0020 | admin dashboard: accounts, problem cases, reports, moderation, statistics, access log
-- Adds to what exists. Nothing is deleted, and every earlier access policy stays in force.

-- ---------- helpers ----------
create or replace function public._admin_only() returns void language plpgsql stable security definer set search_path = public as $$
begin if not public.is_admin() then raise exception 'administrators only'; end if; end $$;
create or replace function public._like(p text) returns text language sql immutable as $$
  select case when nullif(trim(coalesce(p, '')), '') is null then null else '%' || replace(replace(replace(left(trim(p), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%' end $$;
create or replace function public._log(p_action text, p_type text, p_id text, p_data jsonb default null) returns void language sql security definer set search_path = public as $$
  insert into public.admin_audit_logs(actor_id, action, entity_type, entity_id, after_data) values (auth.uid(), p_action, p_type, p_id, p_data) $$;

-- ---------- accounts ----------
-- An administrator's role or status can be changed only by a super admin. (Before, any admin could demote a super admin.)
create or replace function public.protect_profile_columns() returns trigger language plpgsql as $$
begin
  if not public.is_privileged() then
    if new.role is distinct from old.role then raise exception 'role can only be changed by an administrator'; end if;
    if new.status is distinct from old.status then raise exception 'status can only be changed by an administrator'; end if;
    if new.id is distinct from old.id then raise exception 'id is immutable'; end if;
    if new.phone is distinct from old.phone then new.phone_verified_at := null; end if;
  end if;
  if new.role in ('admin','super_admin') and new.role is distinct from old.role and not (public.is_super_admin() or public.is_service_role()) then
    raise exception 'only a super admin can grant administrator roles';
  end if;
  if old.role in ('admin','super_admin') and (new.role is distinct from old.role or new.status is distinct from old.status or new.deleted_at is distinct from old.deleted_at)
     and not (public.is_super_admin() or public.is_service_role()) then raise exception 'only a super admin can change an administrator account'; end if;
  return new;
end $$;

create or replace function public.admin_set_account_status(p_user uuid, p_active boolean, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare u public.profiles;
begin
  perform public._admin_only(); select * into u from public.profiles where id = p_user for update;
  if u.id is null then raise exception 'account not found'; end if;
  if u.id = auth.uid() then raise exception 'you cannot change your own account here'; end if;
  if u.role in ('admin','super_admin') and not public.is_super_admin() then raise exception 'only a super admin can change an administrator account'; end if;
  if char_length(trim(coalesce(p_reason, ''))) not between 5 and 500 then raise exception 'give a reason'; end if;
  if (u.status = 'active') = p_active then raise exception 'nothing to change'; end if;
  update public.profiles set status = case when p_active then 'active'::public.account_status else 'suspended' end where id = u.id;
  perform public._log(case when p_active then 'reinstate' else 'suspend' end, 'profiles', u.id::text, jsonb_build_object('reason', trim(p_reason)));
  if p_active then perform public.notify(u.id, 'account', 'Your account is active again', null, '{}'); end if;
end $$;
create or replace function public.admin_set_team_role(p_user uuid, p_admin boolean) returns void language plpgsql security definer set search_path = public as $$
declare u public.profiles;
begin
  if not public.is_super_admin() then raise exception 'only a super admin can change the team'; end if;
  select * into u from public.profiles where id = p_user for update;
  if u.id is null then raise exception 'account not found'; end if;
  if u.role = 'super_admin' or u.id = auth.uid() then raise exception 'a super admin cannot be changed here'; end if;
  if p_admin then
    if u.role <> 'customer' or u.status <> 'active' then raise exception 'choose an active customer account'; end if;
    if exists (select 1 from public.bookings where customer_id = u.id) then raise exception 'this account has bookings; use a separate account for administration'; end if;
    update public.profiles set role = 'admin' where id = u.id;
  else
    if u.role <> 'admin' then raise exception 'this person is not an administrator'; end if;
    update public.profiles set role = 'customer' where id = u.id; insert into public.customer_profiles(user_id) values (u.id) on conflict do nothing;
  end if;
end $$;

-- A suspended person may still hold a sign-in that has not expired. These stop it being used to act.
drop policy if exists msg_active_only on public.messages;
create policy msg_active_only on public.messages as restrictive for insert with check (public.current_user_role() is not null);
create or replace function public.transition_booking(p_booking uuid, p_to public.booking_status, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare b public.bookings; a public.booking_actor;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null then raise exception 'booking not found'; end if;
  if not public.is_service_role() and public.current_user_role() is null then raise exception 'this account is not active'; end if;
  if public.is_service_role() then a := 'system';
  elsif public.is_admin() then a := 'admin';
  elsif b.customer_id = auth.uid() then a := 'customer';
  elsif public.owns_professional(b.professional_id) then a := 'professional';
  else raise exception 'not a participant in this booking'; end if;
  if a = 'admin' and b.status = 'disputed' then raise exception 'decide the problem case instead'; end if;
  if a = 'admin' and char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'give a reason'; end if;
  perform public._apply_booking_transition(p_booking, p_to, a, auth.uid(), p_note);
end $$;

-- ---------- problem cases ----------
create table if not exists public.dispute_messages (
  id uuid primary key default gen_random_uuid(), dispute_id uuid not null references public.disputes(id) on delete cascade, author_id uuid not null references public.profiles(id),
  audience text not null check (audience in ('all','customer','professional','admin')), body text not null check (char_length(body) between 1 and 2000), created_at timestamptz not null default now());
create index if not exists dispute_messages_idx on public.dispute_messages(dispute_id, created_at);
alter table public.dispute_messages enable row level security;
revoke all on public.dispute_messages from anon, authenticated; grant select on public.dispute_messages to authenticated;
drop policy if exists dmsg_read on public.dispute_messages;
create policy dmsg_read on public.dispute_messages for select to authenticated using (public.is_admin() or exists (select 1 from public.disputes d where d.id = dispute_id and (
  (audience in ('all','customer') and d.customer_id = auth.uid()) or (audience in ('all','professional') and public.owns_professional(d.professional_id)))));
revoke insert, update, delete on public.dispute_evidence from authenticated;     -- added only through reply_dispute, which checks the file
create unique index if not exists dispute_evidence_path on public.dispute_evidence(storage_path);

create or replace function public.raise_dispute(p_booking uuid, p_reason text, p_description text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bookings; did uuid; a public.booking_actor;
begin
  select * into b from public.bookings where id = p_booking for update;
  if b.id is null or not public.is_booking_participant(p_booking) then raise exception 'booking not found'; end if;
  if public.current_user_role() is null then raise exception 'this account is not active'; end if;
  if exists (select 1 from public.disputes where booking_id = b.id and status not in ('resolved','rejected')) then raise exception 'DECA is already looking at a problem on this booking'; end if;
  a := case when b.customer_id = auth.uid() then 'customer' else 'professional' end;
  insert into public.disputes(booking_id, raised_by, customer_id, professional_id, reason, description)
    values (b.id, auth.uid(), b.customer_id, b.professional_id, left(p_reason, 200), left(p_description, 2000)) returning id into did;
  if a = 'customer' and b.status <> 'disputed' then
    perform public._apply_booking_transition(b.id, 'disputed', 'customer', auth.uid(), p_reason);
  end if;
  return did;
end $$;

create or replace function public.reply_dispute(p_dispute uuid, p_message text, p_paths text[] default '{}') returns void language plpgsql security definer set search_path = public as $$
declare d public.disputes; side text; pth text; me uuid := auth.uid();
begin
  select * into d from public.disputes where id = p_dispute for update;
  if d.id is null or not public.is_dispute_participant(p_dispute) or public.current_user_role() is null then raise exception 'case not found'; end if;
  if d.status in ('resolved','rejected') then raise exception 'this case is closed'; end if;
  if char_length(trim(coalesce(p_message, ''))) > 2000 or (char_length(trim(coalesce(p_message, ''))) = 0 and cardinality(coalesce(p_paths, '{}')) = 0) then raise exception 'write a message or add a photo'; end if;
  if cardinality(coalesce(p_paths, '{}')) > 8 or (select count(*) from public.dispute_evidence where dispute_id = d.id and uploaded_by = me) + cardinality(coalesce(p_paths, '{}')) > 30 then raise exception 'too many photos'; end if;
  if (select count(*) from public.dispute_messages where dispute_id = d.id and author_id = me and created_at > now() - interval '1 hour') >= 20 then raise exception 'please wait a while before sending more'; end if;
  side := case when d.customer_id = me then 'customer' else 'professional' end;
  foreach pth in array coalesce(p_paths, '{}') loop
    if pth not like d.id::text || '/' || me::text || '/%' or not exists (select 1 from storage.objects where bucket_id = 'dispute-evidence' and name = pth) then raise exception 'One of the photos did not upload. Please try again.'; end if;
    insert into public.dispute_evidence(dispute_id, uploaded_by, storage_path) values (d.id, me, pth); end loop;
  insert into public.dispute_messages(dispute_id, author_id, audience, body) values (d.id, me, side, coalesce(nullif(trim(p_message), ''), 'Photos added'));
  if d.status = (case side when 'customer' then 'awaiting_customer_response' else 'awaiting_professional_response' end)::public.dispute_status then
    update public.disputes set status = 'under_review' where id = d.id; end if;
  if d.assigned_admin_id is not null then perform public.notify(d.assigned_admin_id, 'dispute', 'New reply on ' || d.reference, left(p_message, 80), jsonb_build_object('dispute_id', d.id));
  else perform public.notify_admins('dispute', 'New reply on ' || d.reference, left(p_message, 80), jsonb_build_object('dispute_id', d.id)); end if;
end $$;

create or replace function public.admin_case_step(p_dispute uuid, p_step text, p_body text default null) returns void language plpgsql security definer set search_path = public as $$
declare d public.disputes; pro uuid; txt text := nullif(left(trim(coalesce(p_body, '')), 2000), ''); j jsonb;
begin
  perform public._admin_only(); select * into d from public.disputes where id = p_dispute for update;
  if d.id is null then raise exception 'case not found'; end if;
  if p_step = 'note' then if txt is null then raise exception 'write the note'; end if; insert into public.dispute_messages(dispute_id, author_id, audience, body) values (d.id, auth.uid(), 'admin', txt); return; end if;
  if d.status in ('resolved','rejected') then raise exception 'this case is closed'; end if;
  select user_id into pro from public.professional_profiles where id = d.professional_id; j := jsonb_build_object('booking_id', d.booking_id, 'dispute_id', d.id);
  if p_step = 'take' then update public.disputes set assigned_admin_id = auth.uid(), status = case when status = 'submitted' then 'under_review'::public.dispute_status else status end where id = d.id; return; end if;
  if p_step not in ('ask_customer','ask_professional','propose') then raise exception 'unknown step'; end if;
  if txt is null or char_length(txt) < 5 then raise exception 'write the message'; end if;
  insert into public.dispute_messages(dispute_id, author_id, audience, body) values (d.id, auth.uid(), case p_step when 'ask_customer' then 'customer' when 'ask_professional' then 'professional' else 'all' end, txt);
  update public.disputes set assigned_admin_id = coalesce(assigned_admin_id, auth.uid()), status = (case p_step when 'ask_customer' then 'awaiting_customer_response' when 'ask_professional' then 'awaiting_professional_response' else 'resolution_proposed' end)::public.dispute_status where id = d.id;
  if p_step <> 'ask_professional' then perform public.notify(d.customer_id, 'dispute', case p_step when 'propose' then 'DECA suggested a way forward' else 'DECA needs your answer' end, left(txt, 80), j); end if;
  if p_step <> 'ask_customer' then perform public.notify(pro, 'dispute', case p_step when 'propose' then 'DECA suggested a way forward' else 'DECA needs your answer' end, left(txt, 80), j); end if;
end $$;

-- The final decision: closes the case, moves the booking, and queues any refund (sent from Payments).
create or replace function public.admin_decide_case(p_dispute uuid, p_outcome text, p_notes text, p_refund_minor bigint default null) returns bigint language plpgsql security definer set search_path = public as $$
declare d public.disputes; b public.bookings; t public.payment_transactions; pro uuid; avail bigint := 0; want bigint := 0; take bigint; j jsonb; target public.booking_status;
begin
  perform public._admin_only(); select * into d from public.disputes where id = p_dispute;
  if d.id is null then raise exception 'case not found'; end if;
  select * into b from public.bookings where id = d.booking_id for update; select * into d from public.disputes where id = p_dispute for update;     -- booking first, as everywhere else
  if d.status in ('resolved','rejected') then raise exception 'this case is closed'; end if;
  if char_length(trim(coalesce(p_notes, ''))) not between 10 and 2000 then raise exception 'explain the decision; both sides will read it'; end if;
  if p_outcome not in ('complete','continue','cancel','partial_refund','not_upheld') then raise exception 'choose a decision'; end if;
  select coalesce(sum(x.amount_minor - coalesce((select sum(r.amount_minor) from public.refunds r where r.transaction_id = x.id and r.status <> 'rejected'), 0)), 0) into avail
    from public.payment_transactions x where x.booking_id = b.id and x.status in ('succeeded','partially_refunded');
  if p_outcome in ('cancel','partial_refund') and exists (select 1 from public.refunds where booking_id = b.id and status in ('requested','approved','processing')) then raise exception 'finish the refund already open on this booking in Payments first'; end if;
  if p_outcome = 'partial_refund' then want := coalesce(p_refund_minor, 0); if want <= 0 or want > avail then raise exception 'the refund must be more than zero and not more than what was paid'; end if;
  elsif p_outcome = 'cancel' then want := avail; end if;
  for t in select * from public.payment_transactions where booking_id = b.id and status in ('succeeded','partially_refunded') order by created_at desc loop
    exit when want <= 0;
    take := least(want, t.amount_minor - coalesce((select sum(amount_minor) from public.refunds where transaction_id = t.id and status <> 'rejected'), 0));
    if take > 0 then insert into public.refunds(transaction_id, booking_id, amount_minor, reason, status, approved_by) values (t.id, b.id, take, 'Decision on ' || d.reference, 'approved', auth.uid()); want := want - take; end if;
  end loop;
  if b.status = 'disputed' then
    target := case p_outcome when 'cancel' then 'cancelled' when 'continue' then 'in_progress' when 'not_upheld' then case when b.completed_at is null then 'in_progress' else 'completed' end else 'completed' end::public.booking_status;
    perform public._apply_booking_transition(b.id, target, 'admin', auth.uid(), d.reference || ' decided'); end if;
  update public.disputes set status = case when p_outcome = 'not_upheld' then 'rejected'::public.dispute_status else 'resolved' end, resolution_type = p_outcome, resolution_notes = trim(p_notes), resolved_at = now(), assigned_admin_id = coalesce(assigned_admin_id, auth.uid()),
         refund_amount_minor = case p_outcome when 'cancel' then avail when 'partial_refund' then p_refund_minor else 0 end where id = d.id;
  select user_id into pro from public.professional_profiles where id = d.professional_id; j := jsonb_build_object('booking_id', b.id, 'dispute_id', d.id);
  perform public.notify(d.customer_id, 'dispute', 'DECA has decided on ' || d.reference, left(trim(p_notes), 80), j); perform public.notify(pro, 'dispute', 'DECA has decided on ' || d.reference, left(trim(p_notes), 80), j);
  return case p_outcome when 'cancel' then avail when 'partial_refund' then p_refund_minor else 0 end;
end $$;

-- ---------- reported chats and reviews ----------
create table if not exists public.conversation_reports (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.conversations(id) on delete cascade, reporter_id uuid references public.profiles(id), reason text not null,
  status text not null default 'open' check (status in ('open','upheld','dismissed')), note text, handled_by uuid references public.profiles(id), handled_at timestamptz, created_at timestamptz not null default now());
create index if not exists conversation_reports_idx on public.conversation_reports(status, created_at);
alter table public.conversation_reports enable row level security;
revoke all on public.conversation_reports from anon, authenticated; grant select on public.conversation_reports to authenticated;
drop policy if exists creports_admin on public.conversation_reports;
create policy creports_admin on public.conversation_reports for select to authenticated using (public.is_admin());
insert into public.conversation_reports(conversation_id, reason, created_at)
  select c.id, coalesce((select n.body from public.notifications n where n.type = 'report' and n.data ->> 'conversation_id' = c.id::text order by n.created_at desc limit 1), 'Reported before Stage 8'), c.reported_at
    from public.conversations c where c.reported_at is not null and not exists (select 1 from public.conversation_reports r where r.conversation_id = c.id);

create or replace function public.report_conversation(p_conversation uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_conversation_participant(p_conversation) then raise exception 'conversation not found'; end if;
  update public.conversations set reported_at = now() where id = p_conversation;
  update public.conversation_reports set reason = left(reason || ' | ' || coalesce(p_reason, ''), 1000) where conversation_id = p_conversation and reporter_id = auth.uid() and status = 'open';
  if not found then insert into public.conversation_reports(conversation_id, reporter_id, reason) values (p_conversation, auth.uid(), left(coalesce(nullif(trim(p_reason), ''), 'No reason given'), 500)); end if;
  perform public.notify_admins('report', 'Conversation reported', left(coalesce(p_reason, ''), 200), jsonb_build_object('conversation_id', p_conversation));
end $$;
create or replace function public.report_review(p_review uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare r public.reviews;
begin
  select * into r from public.reviews where id = p_review;
  if r.id is null or not public.owns_professional(r.professional_id) or public.current_user_role() is null then raise exception 'review not found'; end if;
  if char_length(trim(coalesce(p_reason, ''))) not between 5 and 500 then raise exception 'say what is wrong with the review'; end if;
  if exists (select 1 from public.review_reports where review_id = r.id and reporter_id = auth.uid()) then raise exception 'you have already reported this review'; end if;
  insert into public.review_reports(review_id, reporter_id, reason) values (r.id, auth.uid(), trim(p_reason));       -- the review stays public until DECA decides
  perform public.notify_admins('report', 'Review reported', left(p_reason, 200), jsonb_build_object('review_id', r.id));
end $$;
create or replace function public.admin_moderate_review(p_review uuid, p_hide boolean, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare r public.reviews; pro uuid; rep record;
begin
  perform public._admin_only(); select * into r from public.reviews where id = p_review for update; if r.id is null then raise exception 'review not found'; end if;
  if p_hide and char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'give a reason'; end if;
  update public.reviews set status = case when p_hide then 'hidden' else 'published' end where id = r.id and status is distinct from case when p_hide then 'hidden' else 'published' end;
  perform public._log(case when p_hide then 'hide' else 'keep' end, 'reviews', r.id::text, jsonb_build_object('reason', nullif(trim(p_note), '')));
  for rep in update public.review_reports set status = case when p_hide then 'upheld' else 'dismissed' end where review_id = r.id and status = 'open' returning reporter_id loop
    perform public.notify(rep.reporter_id, 'review', case when p_hide then 'DECA removed the review you reported' else 'DECA kept the review you reported' end, null, '{}'); end loop;
  if p_hide and r.status <> 'hidden' then perform public.notify(r.customer_id, 'review', 'Your review was removed', left(trim(p_note), 120), jsonb_build_object('booking_id', r.booking_id)); end if;
end $$;
-- Reading a private chat is recorded with who did it and why.
create or replace function public.admin_open_chat(p_conversation uuid, p_why text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  perform public._admin_only(); select * into c from public.conversations where id = p_conversation; if c.id is null then return null; end if;
  if not (exists (select 1 from public.conversation_reports where conversation_id = c.id) or exists (select 1 from public.disputes d join public.bookings b on b.id = d.booking_id where b.conversation_id = c.id)) then raise exception 'chats can be opened only when one was reported or has a problem case'; end if;
  perform public._log('open_chat', 'conversations', c.id::text, jsonb_build_object('reason', left(p_why, 200)));
  return jsonb_build_object('id', c.id, 'customer_id', c.customer_id, 'customer', (select full_name from public.profiles where id = c.customer_id), 'professional', (select display_name from public.professional_profiles where id = c.professional_id),
    'professional_user', (select user_id from public.professional_profiles where id = c.professional_id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender_id', m.sender_id, 'kind', to_jsonb(m) ->> 'kind', 'body', m.body, 'created_at', m.created_at, 'files', (select count(*) from public.message_attachments a where a.message_id = m.id)) order by m.created_at)
       from (select * from public.messages where conversation_id = c.id order by created_at desc limit 300) m), '[]'::jsonb));
end $$;
create or replace function public.admin_close_chat_report(p_report uuid, p_upheld boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare r public.conversation_reports;
begin
  perform public._admin_only(); if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'write what you decided'; end if;
  update public.conversation_reports set status = case when p_upheld then 'upheld' else 'dismissed' end, note = left(trim(p_note), 500), handled_by = auth.uid(), handled_at = now() where id = p_report and status = 'open' returning * into r;
  if r.id is null then raise exception 'this report was already handled'; end if;
  perform public._log(case when p_upheld then 'uphold' else 'dismiss' end, 'conversation_reports', r.id::text, jsonb_build_object('note', trim(p_note)));
  if r.reporter_id is not null then perform public.notify(r.reporter_id, 'report', 'DECA has looked at your report', 'Thank you for telling us.', '{}'); end if;
end $$;
create or replace function public.admin_log_document(p_document uuid) returns text language plpgsql security definer set search_path = public as $$
declare p text;
begin perform public._admin_only(); select storage_path into p from public.professional_documents where id = p_document; if p is null then raise exception 'document not found'; end if;
  perform public._log('open_document', 'professional_documents', p_document::text, null); return p; end $$;

-- ---------- lists ----------
create or replace function public.admin_people(p_role text default 'customer', p_status text default null, p_query text default null, p_limit int default 25, p_offset int default 0)
returns table (id uuid, full_name text, email text, phone text, role public.user_role, status public.account_status, created_at timestamptz, bookings bigint, cases bigint, display_name text, verification public.verification_status, total_count bigint) language plpgsql stable security definer set search_path = public as $$
declare q text := public._like(p_query);
begin perform public._admin_only();
  return query select u.id, u.full_name, u.email, u.phone, u.role, u.status, u.created_at, (select count(*) from public.bookings b where b.customer_id = u.id or b.professional_id = p.id), (select count(*) from public.disputes d where d.customer_id = u.id or d.professional_id = p.id), p.display_name, p.verification_status, count(*) over ()
    from public.profiles u left join public.professional_profiles p on p.user_id = u.id
   where u.deleted_at is null and (case p_role when 'professional' then u.role = 'professional' when 'team' then u.role in ('admin','super_admin') when 'customer' then u.role = 'customer' else true end)
     and (p_status is null or u.status::text = p_status) and (q is null or u.full_name ilike q or u.email ilike q or u.phone ilike q or p.display_name ilike q)
   order by u.created_at desc, u.id limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end $$;
create or replace function public.admin_bookings(p_status text default null, p_query text default null, p_person uuid default null, p_limit int default 25, p_offset int default 0)
returns table (id uuid, reference text, title text, status public.booking_status, customer text, professional text, agreed_minor bigint, paid_minor bigint, currency text, created_at timestamptz, total_count bigint) language plpgsql stable security definer set search_path = public as $$
declare q text := public._like(p_query);
begin perform public._admin_only();
  return query select b.id, b.reference, b.title, b.status, c.full_name, p.display_name, b.agreed_amount_minor + b.approved_changes_minor, (public._booking_due(b.id)).service_paid, b.currency::text, b.created_at, count(*) over ()
    from public.bookings b join public.profiles c on c.id = b.customer_id join public.professional_profiles p on p.id = b.professional_id
   where (case coalesce(p_status, 'all') when 'all' then true when 'active' then b.status not in ('completed','cancelled','refunded') else b.status::text = p_status end)
     and (p_person is null or b.customer_id = p_person or p.user_id = p_person) and (q is null or b.reference ilike q or b.title ilike q or c.full_name ilike q or c.email ilike q or p.display_name ilike q)
   order by b.created_at desc, b.id limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end $$;

-- ---------- statistics ----------
create or replace function public.admin_queue() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin perform public._admin_only();
  return jsonb_build_object('verification', (select count(*) from public.professional_profiles where deleted_at is null and verification_status in ('submitted','under_review')),
    'cases', (select count(*) from public.disputes where status not in ('resolved','rejected')), 'refunds', (select count(*) from public.refunds where status in ('requested','approved')),
    'payments', (select count(*) from public.payment_transactions where problem is not null), 'reports', (select count(*) from public.conversation_reports where status = 'open') + (select count(distinct review_id) from public.review_reports where status = 'open'));
end $$;
create or replace function public.admin_stats(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f timestamptz; u timestamptz; unit text; j jsonb;
begin
  perform public._admin_only(); if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 1100 then raise exception 'choose valid dates'; end if;
  f := p_from::timestamp at time zone 'Africa/Lagos'; u := (p_to + 1)::timestamp at time zone 'Africa/Lagos'; unit := case when p_to - p_from <= 31 then 'day' when p_to - p_from <= 190 then 'week' else 'month' end;
  select jsonb_build_object('unit', unit,
    'customers', (select count(*) from public.profiles where role = 'customer' and deleted_at is null), 'professionals', (select count(*) from public.professional_profiles where deleted_at is null),
    'approved', (select count(*) from public.professional_profiles where deleted_at is null and verification_status = 'approved'), 'demo', (select count(*) from public.professional_profiles where display_name like '[DEMO]%'),
    'active_bookings', (select count(*) from public.bookings where status not in ('completed','cancelled','refunded')), 'owed_minor', (select coalesce(sum(case when direction = 'credit' then amount_minor else -amount_minor end), 0) from public.ledger_entries where account = 'professional_payable'),
    'new_customers', (select count(*) from public.profiles where role = 'customer' and created_at >= f and created_at < u), 'new_professionals', (select count(*) from public.profiles where role = 'professional' and created_at >= f and created_at < u),
    'completed', (select count(distinct booking_id) from public.booking_events where to_status = 'completed' and created_at >= f and created_at < u), 'cancelled', (select count(*) from public.booking_events where to_status = 'cancelled' and created_at >= f and created_at < u),
    'cases', (select count(*) from public.disputes where created_at >= f and created_at < u),
    'paid_minor', (select coalesce(sum(amount_minor), 0) from public.payment_transactions where status in ('succeeded','partially_refunded','refunded') and paid_at >= f and paid_at < u),
    'refunded_minor', (select coalesce(sum(amount_minor), 0) from public.refunds where status = 'completed' and completed_at >= f and completed_at < u),
    'commission_minor', (select coalesce(sum(case when direction = 'credit' then amount_minor else -amount_minor end), 0) from public.ledger_entries where account = 'platform_commission' and created_at >= f and created_at < u),
    'fee_minor', (select coalesce(sum(case when direction = 'credit' then amount_minor else -amount_minor end), 0) from public.ledger_entries where account = 'service_fee' and created_at >= f and created_at < u),
    'test_money', exists (select 1 from public.payment_transactions where is_sandbox and status in ('succeeded','partially_refunded','refunded') and paid_at >= f and paid_at < u)) into j;
  return j || jsonb_build_object(
    -- of the requests opened in these dates
    'requests', (select count(*) from public.bookings where created_at >= f and created_at < u), 'agreed', (select count(*) from public.bookings where created_at >= f and created_at < u and agreed_amount_minor is not null),
    'finished', (select count(*) from public.bookings where created_at >= f and created_at < u and completed_at is not null),
    'quotes_sent', (select count(*) from public.quotations where sent_at >= f and sent_at < u), 'quotes_accepted', (select count(*) from public.quotations where sent_at >= f and sent_at < u and status = 'accepted'),
    'quote_hours', (select round((percentile_cont(0.5) within group (order by extract(epoch from x.first_quote - b.created_at) / 3600))::numeric, 1) from public.bookings b join lateral (select min(sent_at) first_quote from public.quotations q where q.booking_id = b.id) x on x.first_quote is not null where b.created_at >= f and b.created_at < u),
    'active_customers', (select count(distinct customer_id) from public.bookings where created_at >= f and created_at < u), 'repeat_customers', (select count(*) from (select customer_id from public.bookings where completed_at is not null group by 1 having count(*) >= 2) r), 'served_customers', (select count(distinct customer_id) from public.bookings where completed_at is not null),
    'rating', (select round(avg(rating_overall)::numeric, 1) from public.reviews where status = 'published' and created_at >= f and created_at < u),
    'categories', coalesce((select jsonb_agg(x) from (select coalesce(c.name, 'No category') as name, count(*) as n from public.bookings b join public.professional_profiles p on p.id = b.professional_id left join public.professional_services s on s.id = b.service_id left join public.service_categories c on c.id = coalesce(s.category_id, p.primary_category_id) where b.created_at >= f and b.created_at < u group by 1 order by 2 desc, 1 limit 8) x), '[]'),
    'series', (select jsonb_agg(jsonb_build_object('at', to_char(g, 'YYYY-MM-DD'),
        'requests', (select count(*) from public.bookings where created_at >= s.a and created_at < s.z), 'completed', (select count(distinct booking_id) from public.booking_events where to_status = 'completed' and created_at >= s.a and created_at < s.z),
        'signups', (select count(*) from public.profiles where role in ('customer','professional') and created_at >= s.a and created_at < s.z),
        'paid_minor', (select coalesce(sum(amount_minor), 0) from public.payment_transactions where status in ('succeeded','partially_refunded','refunded') and paid_at >= s.a and paid_at < s.z)) order by g)
      from generate_series(date_trunc(unit, p_from::timestamp), p_to::timestamp, ('1 ' || unit)::interval) g cross join lateral (select greatest(g at time zone 'Africa/Lagos', f) a, least((g + ('1 ' || unit)::interval) at time zone 'Africa/Lagos', u) z) s));
end $$;

-- ---------- settings and audit ----------
create or replace function public.admin_set_featured(p_professional uuid, p_until date) returns void language plpgsql security definer set search_path = public as $$
declare p public.professional_profiles;
begin
  perform public._admin_only(); select * into p from public.professional_profiles where id = p_professional for update;
  if p.id is null or (p_until is not null and p.verification_status <> 'approved') then raise exception 'only approved professionals can be sponsored'; end if;
  if p_until is not null and p_until < current_date then raise exception 'choose a date in the future'; end if;
  update public.professional_profiles set is_featured = p_until is not null, featured_until = case when p_until is null then null else (p_until + 1)::timestamp at time zone 'Africa/Lagos' end where id = p.id;
end $$;
drop trigger if exists audit_locations on public.locations;
create trigger audit_locations after insert or update or delete on public.locations for each row execute function public.audit_row_change();
create index if not exists audit_entity_idx on public.admin_audit_logs(entity_type, entity_id, id desc);

do $$ declare f text; begin
  foreach f in array array['_log(text,text,text,jsonb)','_like(text)','_admin_only()'] loop execute format('revoke all on function public.%s from public, anon, authenticated', f); end loop;
  foreach f in array array['admin_set_account_status(uuid,boolean,text)','admin_set_team_role(uuid,boolean)','reply_dispute(uuid,text,text[])','admin_case_step(uuid,text,text)','admin_decide_case(uuid,text,text,bigint)','raise_dispute(uuid,text,text)','transition_booking(uuid,public.booking_status,text)',
    'report_conversation(uuid,text)','report_review(uuid,text)','admin_moderate_review(uuid,boolean,text)','admin_open_chat(uuid,text)','admin_close_chat_report(uuid,boolean,text)','admin_log_document(uuid)','admin_people(text,text,text,int,int)','admin_bookings(text,text,uuid,int,int)','admin_queue()','admin_stats(date,date)','admin_set_featured(uuid,date)']
  loop execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated, service_role', f); end loop;
end $$;
