-- DECA Stage 6 | 0018 | chat, quotation builder, scheduling, job photos, review replies, notifications
-- Reuses the existing tables. Adds three columns, tightens three write policies, and adds the functions the screens call.
-- Safe to run more than once.

-- ---------- chat: columns ----------
alter table public.messages add column if not exists event text;                 -- set on system messages only: request, quote, scheduled ...
alter table public.messages alter column created_at set default clock_timestamp();
alter table public.message_attachments add column if not exists file_name text;
create index if not exists messages_sender_idx on public.messages(sender_id, created_at desc);
create index if not exists message_attachments_msg_idx on public.message_attachments(message_id);

-- People may write plain text only. System messages, booking cards and files go through the functions below.
drop policy if exists msg_insert on public.messages;
create policy msg_insert on public.messages for insert with check (sender_id = auth.uid() and kind = 'text' and event is null and booking_id is null and quotation_id is null
  and public.is_conversation_participant(conversation_id)
  and exists (select 1 from public.conversations c where c.id = conversation_id and c.blocked_by is null));
drop policy if exists att_insert on public.message_attachments;
revoke insert, update, delete on public.message_attachments from authenticated;
-- Change requests: only through request_change / respond_change_request, which check the amounts and the other party.
drop policy if exists changereq_insert on public.booking_change_requests;
revoke insert, update, delete on public.booking_change_requests from authenticated;
-- Job notes: plain notes may be added directly; photos and completion evidence only through the functions, which check the files.
drop policy if exists jobupd_insert on public.job_updates;
create policy jobupd_insert on public.job_updates for insert with check (author_id = auth.uid() and not is_completion_evidence and cardinality(media_paths) = 0 and exists
  (select 1 from public.bookings b where b.id = booking_id and public.owns_professional(b.professional_id) and b.status in ('scheduled','in_progress','awaiting_customer_confirmation')));

-- The time of a message is set by the database, never by the sender.
create or replace function public.stamp_message() returns trigger language plpgsql as $$
begin if not public.is_privileged() then new.created_at := clock_timestamp(); new.deleted_at := null; end if; return new; end $$;
drop trigger if exists messages_stamp on public.messages;
create trigger messages_stamp before insert on public.messages for each row execute function public.stamp_message();

create or replace function public.limit_messages() returns trigger language plpgsql as $$
begin
  if new.kind = 'text' and (select count(*) from public.messages where sender_id = new.sender_id and kind = 'text' and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'You are sending messages too quickly. Please wait a moment.'; end if;
  return new;
end $$;

-- Booking steps already create their own notification, so system messages do not create a second one.
create or replace function public.notify_new_message() returns trigger language plpgsql security definer set search_path = public as $$
declare other uuid;
begin
  if new.kind <> 'text' then return null; end if;
  select user_id into other from public.conversation_participants where conversation_id = new.conversation_id and user_id <> new.sender_id limit 1;
  if other is not null and not exists (select 1 from public.notifications where user_id = other and type = 'message' and read_at is null and data ->> 'conversation_id' = new.conversation_id::text) then
    perform public.notify(other, 'message', 'New message', left(coalesce(nullif(new.body, ''), 'Sent a file'), 80), jsonb_build_object('conversation_id', new.conversation_id));
  end if;
  return null;
end $$;

-- ---------- booking steps appear in the chat ----------
create or replace function public.post_system_message(p_conversation uuid, p_sender uuid, p_event text, p_body text, p_booking uuid, p_quotation uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.messages(conversation_id, sender_id, kind, event, body, booking_id, quotation_id)
  select p_conversation, p_sender, 'system', p_event, left(p_body, 1000), p_booking, p_quotation where p_conversation is not null and p_sender is not null $$;
revoke all on function public.post_system_message(uuid,uuid,text,text,uuid,uuid) from public, anon, authenticated;

create or replace function public.booking_event_to_chat() returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings; pro uuid; qid uuid; ev text; txt text; why text := case when coalesce(trim(new.note), '') = '' then '' else '. Reason: ' || new.note end;
begin
  select * into b from public.bookings where id = new.booking_id;
  if b.conversation_id is null then return null; end if;
  select user_id into pro from public.professional_profiles where id = b.professional_id;
  case new.to_status
    when 'quotation_requested' then
      if new.from_status is null and new.actor_role = 'professional' then return null;   -- opened from the chat: the quotation card says it all
      elsif new.from_status is null then ev := 'request'; txt := 'New request: ' || b.title;
      elsif new.actor_role = 'system' then ev := 'withdrawn'; txt := 'Quotation withdrawn: ' || b.title;
      else ev := 'declined'; txt := 'Quotation declined: ' || b.title || why; end if;
    when 'awaiting_approval' then
      ev := 'quote'; txt := 'Quotation sent: ' || b.title;
      select id into qid from public.quotations where booking_id = b.id and status = 'sent' order by version desc limit 1;
    when 'confirmed' then ev := 'approved'; txt := 'Quotation approved: ' || b.title;
    when 'awaiting_payment' then ev := 'payment'; txt := 'Payment needed: ' || b.title;
    when 'payment_secured' then ev := 'payment'; txt := 'Payment received: ' || b.title;
    when 'scheduled' then ev := 'scheduled'; txt := 'Job scheduled' || coalesce(' for ' || to_char(b.scheduled_start at time zone 'Africa/Lagos', 'FMDy DD FMMon YYYY, HH24:MI'), '') || ': ' || b.title;
    when 'in_progress' then
      if new.from_status = 'awaiting_customer_confirmation' then ev := 'reopened'; txt := 'Not finished yet: ' || b.title || why;
      else ev := 'started'; txt := 'Work started: ' || b.title; end if;
    when 'awaiting_customer_confirmation' then ev := 'finished'; txt := 'Work finished, waiting for the customer to confirm: ' || b.title;
    when 'completed' then ev := 'completed'; txt := 'Job completed: ' || b.title;
    when 'cancelled' then ev := 'cancelled'; txt := 'Cancelled: ' || b.title || why;
    when 'disputed' then ev := 'disputed'; txt := 'Problem reported to DECA: ' || b.title;
    when 'refunded' then ev := 'payment'; txt := 'Refunded: ' || b.title;
    else return null;
  end case;
  perform public.post_system_message(b.conversation_id, coalesce(new.actor_id, case when new.to_status = 'awaiting_approval' then pro else b.customer_id end), ev, txt, b.id, qid);
  return null;
end $$;
drop trigger if exists booking_events_chat on public.booking_events;
create trigger booking_events_chat after insert on public.booking_events for each row execute function public.booking_event_to_chat();

create or replace function public.change_request_to_chat() returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings; amt text;
begin
  select * into b from public.bookings where id = new.booking_id;
  amt := case when new.amount_delta_minor = 0 then '' else ' (' || case when new.amount_delta_minor > 0 then '+' else '-' end || '₦' || regexp_replace(to_char(abs(new.amount_delta_minor) / 100.0, 'FM999,999,999,990.00'), '\.00$', '') || ')' end;
  if tg_op = 'INSERT' then
    perform public.post_system_message(b.conversation_id, new.requested_by, 'change', 'Change requested: ' || new.description || amt, b.id);
  elsif new.status is distinct from old.status and new.status in ('approved','rejected') then
    perform public.post_system_message(b.conversation_id, coalesce(auth.uid(), b.customer_id), 'change', 'Change ' || case when new.status = 'approved' then 'accepted: ' else 'declined: ' end || new.description || amt, b.id);
    perform public.notify(new.requested_by, 'booking', case when new.status = 'approved' then 'Your change was accepted' else 'Your change was declined' end, left(new.description, 80), jsonb_build_object('booking_id', b.id));
  end if;
  return null;
end $$;
drop trigger if exists change_requests_chat on public.booking_change_requests;
create trigger change_requests_chat after insert or update on public.booking_change_requests for each row execute function public.change_request_to_chat();

create or replace function public.job_update_to_chat() returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  if new.is_completion_evidence then return null; end if;   -- completion posts its own step
  select * into b from public.bookings where id = new.booking_id;
  perform public.post_system_message(b.conversation_id, new.author_id, 'update', 'Progress update: ' || coalesce(nullif(trim(new.message), ''), 'photos added'), b.id);
  perform public.notify(b.customer_id, 'booking', 'Progress update', left(coalesce(nullif(trim(new.message), ''), b.title), 80), jsonb_build_object('booking_id', b.id));
  return null;
end $$;
drop trigger if exists job_updates_chat on public.job_updates;
create trigger job_updates_chat after insert on public.job_updates for each row execute function public.job_update_to_chat();

-- Notifications: a job opened from the chat does not notify the professional about their own action; a withdrawn quotation tells the customer.
create or replace function public.notify_booking_event() returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings; pro_user uuid; cust uuid; actor uuid := new.actor_id; d jsonb;
begin
  select * into b from public.bookings where id = new.booking_id;
  select user_id into pro_user from public.professional_profiles where id = b.professional_id;
  cust := b.customer_id; d := jsonb_build_object('booking_id', b.id, 'reference', b.reference);
  case new.to_status
    when 'quotation_requested' then
      if new.from_status is null then if actor is distinct from pro_user then perform public.notify(pro_user, 'enquiry', 'New enquiry', b.title, d); end if;
      elsif new.actor_role = 'system' then perform public.notify(cust, 'quotation', 'Quotation withdrawn', b.title, d);
      else perform public.notify(pro_user, 'enquiry', 'Quotation declined', b.title, d); end if;
    when 'awaiting_approval' then perform public.notify(cust, 'quotation', 'Quotation received', b.title, d);
    when 'confirmed' then perform public.notify(pro_user, 'booking', 'Quotation approved: booking confirmed', b.title, d);
    when 'awaiting_payment' then perform public.notify(cust, 'payment', 'Payment needed to confirm your booking', b.title, d);
    when 'payment_secured' then perform public.notify(pro_user, 'payment', 'Payment received', b.title, d); perform public.notify(cust, 'payment', 'Payment received', b.title, d);
    when 'scheduled' then perform public.notify(cust, 'booking', 'Your booking is scheduled', b.title, d);
    when 'in_progress' then
      if new.from_status = 'awaiting_customer_confirmation' then perform public.notify(pro_user, 'booking', 'The customer says the job is not finished', b.title, d);
      else perform public.notify(cust, 'booking', 'Work has started', b.title, d); end if;
    when 'awaiting_customer_confirmation' then perform public.notify(cust, 'booking', 'Please confirm the job is complete', b.title, d);
    when 'completed' then perform public.notify(pro_user, 'booking', 'Job completed', b.title, d); perform public.notify(cust, 'booking', 'Job completed: leave a review', b.title, d);
    when 'cancelled' then
      if actor is distinct from cust then perform public.notify(cust, 'booking', 'Booking cancelled', b.title, d); end if;
      if actor is distinct from pro_user then perform public.notify(pro_user, 'booking', 'Booking cancelled', b.title, d); end if;
    when 'disputed' then perform public.notify(cust, 'dispute', 'A dispute was opened', b.title, d); perform public.notify(pro_user, 'dispute', 'A dispute was opened', b.title, d); perform public.notify_admins('dispute', 'Disputed booking', b.reference, d);
    when 'refunded' then perform public.notify(cust, 'payment', 'Your refund was processed', b.title, d);
    else null;
  end case;
  return null;
end $$;

-- ---------- chat functions ----------
create or replace function public.display_name_of(p_user uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce(pp.display_name, nullif(split_part(trim(u.full_name), ' ', 1) || case when position(' ' in trim(u.full_name)) > 0 then ' ' || left(regexp_replace(trim(u.full_name), '^.*\s', ''), 1) || '.' else '' end, ''), 'DECA user')
    from public.profiles u left join public.professional_profiles pp on pp.user_id = u.id where u.id = p_user $$;
revoke all on function public.display_name_of(uuid) from public, anon, authenticated;

create or replace function public.start_conversation(p_professional uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if public.current_user_role() is distinct from 'customer' then raise exception 'customer account required'; end if;
  select id into cid from public.conversations where customer_id = auth.uid() and professional_id = p_professional;
  if cid is not null then return cid; end if;
  if not public.is_pro_public(p_professional) then raise exception 'professional is not available'; end if;
  if (select count(*) from public.conversations where customer_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'you have started many chats today; please try again tomorrow'; end if;
  insert into public.conversations(customer_id, professional_id) values (auth.uid(), p_professional)
    on conflict (customer_id, professional_id) do update set last_message_at = public.conversations.last_message_at returning id into cid;
  return cid;
end $$;

-- p_id is made by the sender's device, so a retry after a dropped connection never sends the message twice.
create or replace function public.send_message(p_id uuid, p_conversation uuid, p_body text, p_files jsonb default '[]') returns void
language plpgsql security definer set search_path = public as $$
declare c public.conversations; f jsonb; pth text; done int; txt text := trim(coalesce(p_body, ''));
begin
  if public.current_user_role() is null or not public.is_conversation_participant(p_conversation) then raise exception 'conversation not found'; end if;
  select * into c from public.conversations where id = p_conversation;
  if c.blocked_by is not null then raise exception 'This conversation is blocked, so messages cannot be sent.'; end if;
  if jsonb_typeof(coalesce(p_files, '[]')) <> 'array' or jsonb_array_length(coalesce(p_files, '[]')) > 5 then raise exception 'You can send up to 5 files at a time.'; end if;
  if txt = '' and jsonb_array_length(coalesce(p_files, '[]')) = 0 then raise exception 'Write a message first.'; end if;
  if char_length(txt) > 4000 then raise exception 'That message is too long.'; end if;
  for f in select * from jsonb_array_elements(coalesce(p_files, '[]')) loop
    pth := f ->> 'path';
    if pth is null or pth not like p_conversation::text || '/' || auth.uid()::text || '/%' or pth like '%..%'
       or not exists (select 1 from storage.objects where bucket_id = 'message-attachments' and name = pth) then raise exception 'One of the files did not upload. Please try again.'; end if;
    if coalesce(f ->> 'mime', '') not in ('image/jpeg','image/png','image/webp','application/pdf') then raise exception 'Only photos and PDF files can be sent.'; end if;
  end loop;
  insert into public.messages(id, conversation_id, sender_id, body) values (p_id, p_conversation, auth.uid(), txt) on conflict (id) do nothing;
  get diagnostics done = row_count;
  if done = 0 then
    if not exists (select 1 from public.messages where id = p_id and sender_id = auth.uid() and conversation_id = p_conversation) then raise exception 'That message could not be sent.'; end if;
    return;
  end if;
  insert into public.message_attachments(message_id, storage_path, mime_type, size_bytes, file_name)
    select p_id, x ->> 'path', x ->> 'mime', nullif(x ->> 'size', '')::bigint, left(x ->> 'name', 120) from jsonb_array_elements(coalesce(p_files, '[]')) x;
end $$;

create or replace function public.conversation_header(p_conversation uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.conversations; other uuid; pp public.professional_profiles;
begin
  if not public.is_conversation_participant(p_conversation) then return null; end if;
  select * into c from public.conversations where id = p_conversation;
  select * into pp from public.professional_profiles where id = c.professional_id;
  other := case when c.customer_id = auth.uid() then pp.user_id else c.customer_id end;
  return jsonb_build_object('id', c.id, 'i_am', case when c.customer_id = auth.uid() then 'customer' else 'professional' end,
    'name', public.display_name_of(other), 'avatar_path', (select avatar_path from public.profiles where id = other),
    'slug', case when c.customer_id = auth.uid() and public.is_pro_public(pp.id) then pp.slug end,
    'read_at', (select last_read_at from public.conversation_participants where conversation_id = c.id and user_id = other),
    'blocked', case when c.blocked_by is null then null when c.blocked_by = auth.uid() then 'me' else 'them' end,
    'has_customer_message', exists (select 1 from public.messages m where m.conversation_id = c.id and m.sender_id = c.customer_id),
    'jobs', coalesce((select jsonb_agg(j order by j ->> 'created_at' desc) from (select jsonb_build_object('id', b.id, 'title', b.title, 'status', b.status, 'reference', b.reference, 'created_at', b.created_at) j
                        from public.bookings b where b.conversation_id = c.id and b.status not in ('completed','cancelled','refunded') order by b.created_at desc limit 5) s), '[]'::jsonb));
end $$;

create or replace function public.conversation_messages(p_conversation uuid, p_before timestamptz default null, p_limit int default 40) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_conversation_participant(p_conversation) then return null; end if;
  return coalesce((select jsonb_agg(x.j order by x.created_at, x.id) from (
    select m.id, m.created_at, jsonb_build_object('id', m.id, 'mine', m.sender_id = auth.uid(), 'kind', m.kind, 'event', m.event, 'body', m.body, 'created_at', m.created_at, 'booking_id', m.booking_id,
      'files', coalesce((select jsonb_agg(jsonb_build_object('path', a.storage_path, 'mime', a.mime_type, 'name', a.file_name) order by a.storage_path) from public.message_attachments a where a.message_id = m.id), '[]'::jsonb),
      'job', case when m.event in ('request','quote') then (select jsonb_build_object('title', b.title, 'description', b.description, 'status', b.status, 'place', public.location_label(b.location_id)) from public.bookings b where b.id = m.booking_id) end,
      'quote', case when m.quotation_id is not null then (select jsonb_build_object('id', q.id, 'number', q.number, 'status', q.status, 'total_minor', q.total_minor, 'currency', q.currency, 'valid_until', q.valid_until) from public.quotations q where q.id = m.quotation_id) end) j
      from public.messages m where m.conversation_id = p_conversation and m.deleted_at is null and (p_before is null or m.created_at < p_before)
     order by m.created_at desc, m.id desc limit least(greatest(coalesce(p_limit, 40), 1), 100)) x), '[]'::jsonb);
end $$;

-- "Effurun, Uvwie, Delta" for any location.
create or replace function public.location_label(p_location uuid) returns text language sql stable security definer set search_path = public as $$
  with recursive up as (select id, parent_id, name, level, 1 as n from public.locations where id = p_location
    union all select l.id, l.parent_id, l.name, l.level, up.n + 1 from public.locations l join up on l.id = up.parent_id)
  select string_agg(name, ', ' order by n) from up where level <> 'country' $$;
revoke all on function public.location_label(uuid) from public;
grant execute on function public.location_label(uuid) to anon, authenticated, service_role;

create or replace function public.inbox() returns table (id uuid, name text, avatar_path text, preview text, preview_mine boolean, last_at timestamptz, unread bigint, blocked boolean)
language sql stable security definer set search_path = public as $$
  select c.id, public.display_name_of(o.user_id), (select p.avatar_path from public.profiles p where p.id = o.user_id),
         case when l.id is null then null when l.body <> '' then left(l.body, 90) else 'Sent a file' end, l.sender_id = auth.uid(), coalesce(l.created_at, c.created_at),
         (select count(*) from public.messages m where m.conversation_id = c.id and m.sender_id <> auth.uid() and m.deleted_at is null and (me.last_read_at is null or m.created_at > me.last_read_at)),
         c.blocked_by is not null
    from public.conversations c
    join public.conversation_participants me on me.conversation_id = c.id and me.user_id = auth.uid()
    join public.conversation_participants o on o.conversation_id = c.id and o.user_id <> auth.uid()
    left join lateral (select m.id, m.body, m.sender_id, m.created_at from public.messages m where m.conversation_id = c.id and m.deleted_at is null order by m.created_at desc limit 1) l on true
   where l.id is not null or c.customer_id = auth.uid()      -- a professional sees a chat once something has been said in it
   order by 6 desc limit 100 $$;

create or replace function public.mark_conversation_read(p_conversation uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.conversation_participants set last_read_at = clock_timestamp() where conversation_id = p_conversation and user_id = auth.uid();
  update public.notifications set read_at = now() where user_id = auth.uid() and type = 'message' and read_at is null and data ->> 'conversation_id' = p_conversation::text;
end $$;

create or replace function public.unread_counts() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'messages', (select count(*) from public.conversation_participants cp join public.messages m on m.conversation_id = cp.conversation_id
                  where cp.user_id = auth.uid() and m.sender_id <> auth.uid() and m.deleted_at is null and (cp.last_read_at is null or m.created_at > cp.last_read_at)),
    'notifications', (select count(*) from public.notifications where user_id = auth.uid() and read_at is null and type <> 'message')) $$;

create or replace function public.set_conversation_block(p_conversation uuid, p_block boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  if not public.is_conversation_participant(p_conversation) then raise exception 'conversation not found'; end if;
  select * into c from public.conversations where id = p_conversation for update;
  if p_block and c.blocked_by is null then update public.conversations set blocked_by = auth.uid() where id = c.id;
  elsif not p_block and c.blocked_by = auth.uid() then update public.conversations set blocked_by = null where id = c.id;
  elsif not p_block and c.blocked_by is not null then raise exception 'only the person who blocked can unblock'; end if;
end $$;

-- A blocked pair cannot open new jobs with each other.
create or replace function public.guard_blocked_booking() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.conversations where id = new.conversation_id and blocked_by is not null) then raise exception 'this conversation is blocked, so a new request cannot be sent'; end if;
  return new;
end $$;
drop trigger if exists bookings_blocked_guard on public.bookings;
create trigger bookings_blocked_guard before insert on public.bookings for each row execute function public.guard_blocked_booking();

-- ---------- quotation builder ----------
-- For an open request (p_booking), or straight from a chat the customer has written in (p_conversation with a job title).
create or replace function public.save_quotation(p_booking uuid, p_conversation uuid, p_title text, p_details jsonb, p_items jsonb, p_send boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bookings; c public.conversations; pid uuid; qid uuid; prev uuid; v int; i jsonb; days int; total numeric := 0; qty numeric; price numeric;
begin
  select id into pid from public.professional_profiles where user_id = auth.uid() and deleted_at is null;
  if pid is null or public.current_user_role() is distinct from 'professional' then raise exception 'professional account required'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'add between 1 and 30 items'; end if;
  for i in select * from jsonb_array_elements(p_items) loop
    if coalesce(i ->> 'kind', '') not in ('labour','material','additional','discount') then raise exception 'choose a type for every item'; end if;
    if char_length(trim(coalesce(i ->> 'description', ''))) not between 1 and 200 then raise exception 'describe every item'; end if;
    qty := (i ->> 'quantity')::numeric; price := (i ->> 'unit_price_minor')::numeric;
    if qty is null or qty <= 0 or qty > 9999 then raise exception 'check the quantities'; end if;
    if price is null or price < 0 or price > 100000000000 or price <> trunc(price) then raise exception 'check the prices'; end if;
    total := total + case when i ->> 'kind' = 'discount' then -1 else 1 end * round(qty * price);
  end loop;
  if total <= 0 then raise exception 'the total must be more than zero'; end if;

  if p_booking is not null then
    select * into b from public.bookings where id = p_booking and professional_id = pid for update;
    if b.id is null then raise exception 'request not found'; end if;
    if b.status <> 'quotation_requested' then raise exception 'this request is not waiting for a quotation'; end if;
  else
    select * into c from public.conversations where id = p_conversation and professional_id = pid for update;
    if c.id is null then raise exception 'conversation not found'; end if;
    if c.blocked_by is not null then raise exception 'this conversation is blocked'; end if;
    if not exists (select 1 from public.messages where conversation_id = c.id and sender_id = c.customer_id) then raise exception 'wait for the customer to write first'; end if;
    if char_length(trim(coalesce(p_title, ''))) not between 3 and 120 then raise exception 'give the job a short title'; end if;
    if (select count(*) from public.bookings where conversation_id = c.id and status in ('quotation_requested','awaiting_approval')) >= 3 then raise exception 'there are already open requests with this customer'; end if;
    insert into public.bookings(customer_id, professional_id, conversation_id, status, title) values (c.customer_id, pid, c.id, 'quotation_requested', trim(p_title)) returning * into b;
    insert into public.booking_events(booking_id, actor_id, actor_role, from_status, to_status) values (b.id, auth.uid(), 'professional', null, 'quotation_requested');
  end if;

  days := least(greatest(coalesce((p_details ->> 'valid_days')::int, 7), 1), 60);
  select id into qid from public.quotations where booking_id = b.id and status = 'draft' order by version desc limit 1;
  if qid is null then
    select id, version into prev, v from public.quotations where booking_id = b.id order by version desc limit 1;
    insert into public.quotations(booking_id, professional_id, customer_id, version, parent_quotation_id) values (b.id, pid, b.customer_id, coalesce(v, 0) + 1, prev) returning id into qid;
  end if;
  update public.quotations set job_description = b.title, scope_of_work = nullif(left(trim(p_details ->> 'scope_of_work'), 3000), ''), terms = nullif(left(trim(p_details ->> 'terms'), 2000), ''),
         valid_until = now() + make_interval(days => days), proposed_start = (nullif(p_details ->> 'proposed_start', ''))::timestamptz, estimated_completion_on = (nullif(p_details ->> 'estimated_completion_on', ''))::date
   where id = qid;
  delete from public.quotation_items where quotation_id = qid;
  insert into public.quotation_items(quotation_id, kind, description, quantity, unit_price_minor)
    select qid, x ->> 'kind', trim(x ->> 'description'), (x ->> 'quantity')::numeric, (x ->> 'unit_price_minor')::bigint from jsonb_array_elements(p_items) x;
  if p_send then perform public.send_quotation(qid); end if;
  return jsonb_build_object('booking_id', b.id, 'quotation_id', qid, 'conversation_id', b.conversation_id);
end $$;

-- A sent quotation can be taken back and corrected until the customer answers. The old one is kept as history.
insert into public.booking_transitions(from_status, to_status, actor) values ('awaiting_approval','quotation_requested','system') on conflict do nothing;
create or replace function public.withdraw_quotation(p_quotation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.quotations;
begin
  select * into q from public.quotations where id = p_quotation for update;
  if q.id is null or not public.owns_professional(q.professional_id) then raise exception 'quotation not found'; end if;
  if q.status <> 'sent' then raise exception 'only a quotation that is waiting for an answer can be withdrawn'; end if;
  perform public.internal_flag_on();
  update public.quotations set status = 'withdrawn', responded_at = now() where id = q.id;
  perform public._apply_booking_transition(q.booking_id, 'quotation_requested', 'system', auth.uid(), 'withdrawn');
end $$;

-- ---------- scheduling and job photos ----------
create or replace function public.schedule_job(p_booking uuid, p_start timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_booking for update;
  if b.id is null or not public.owns_professional(b.professional_id) then raise exception 'job not found'; end if;
  if p_start is null or p_start < now() - interval '1 hour' or p_start > now() + interval '1 year' then raise exception 'choose a date and time in the next 12 months'; end if;
  if b.status not in ('confirmed','payment_secured','scheduled') then raise exception 'this job cannot be scheduled now'; end if;
  update public.bookings set scheduled_start = p_start where id = b.id;
  if b.status = 'scheduled' then
    perform public.post_system_message(b.conversation_id, auth.uid(), 'scheduled', 'New time: ' || to_char(p_start at time zone 'Africa/Lagos', 'FMDy DD FMMon YYYY, HH24:MI') || ': ' || b.title, b.id);
    perform public.notify(b.customer_id, 'booking', 'Your booking was moved to a new time', b.title, jsonb_build_object('booking_id', b.id));
  else perform public._apply_booking_transition(b.id, 'scheduled', 'professional', auth.uid(), null); end if;
end $$;

create or replace function public.post_job_update(p_booking uuid, p_message text, p_paths text[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; pth text;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not public.owns_professional(b.professional_id) then raise exception 'job not found'; end if;
  if b.status not in ('scheduled','in_progress','awaiting_customer_confirmation') then raise exception 'updates can be added while a job is scheduled or in progress'; end if;
  if coalesce(trim(p_message), '') = '' and cardinality(coalesce(p_paths, '{}')) = 0 then raise exception 'write an update or add a photo'; end if;
  if cardinality(coalesce(p_paths, '{}')) > 8 then raise exception 'add up to 8 photos at a time'; end if;
  foreach pth in array coalesce(p_paths, '{}') loop
    if pth not like p_booking::text || '/' || auth.uid()::text || '/%' or pth like '%..%' then raise exception 'invalid photo'; end if;
  end loop;
  insert into public.job_updates(booking_id, author_id, message, media_paths) values (p_booking, auth.uid(), left(trim(p_message), 1000), coalesce(p_paths, '{}'));
end $$;

-- ---------- reviews: one short public reply ----------
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'review_responses_length') then
    alter table public.review_responses add constraint review_responses_length check (char_length(trim(body)) between 2 and 1000) not valid; end if;
end $$;

-- ---------- privileges ----------
do $$ declare f text; begin
  foreach f in array array['start_conversation(uuid)','send_message(uuid,uuid,text,jsonb)','conversation_header(uuid)','conversation_messages(uuid,timestamptz,int)','inbox()','mark_conversation_read(uuid)','unread_counts()',
    'set_conversation_block(uuid,boolean)','save_quotation(uuid,uuid,text,jsonb,jsonb,boolean)','withdraw_quotation(uuid)','schedule_job(uuid,timestamptz)','post_job_update(uuid,text,text[])']
  loop execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated, service_role', f); end loop;
end $$;

-- ---------- live updates (Supabase Realtime). Row level security decides who receives each change. ----------
do $$ declare t text; begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['messages','conversation_participants','notifications'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t); end if;
    end loop;
  end if;
end $$;

-- ---------- requests made before this update also show a card in their chat ----------
do $$ begin
  perform set_config('deca.internal', '1', true);
  insert into public.messages(conversation_id, sender_id, kind, event, body, booking_id, created_at)
  select b.conversation_id, b.customer_id, 'system', 'request', 'New request: ' || b.title, b.id, b.created_at from public.bookings b
   where b.conversation_id is not null and not exists (select 1 from public.messages m where m.booking_id = b.id)
     and not exists (select 1 from public.booking_events e where e.booking_id = b.id and e.from_status is null and e.actor_role = 'professional');
  update public.conversations c set last_message_at = greatest(c.created_at, (select max(m.created_at) from public.messages m where m.conversation_id = c.id))
   where exists (select 1 from public.messages m where m.conversation_id = c.id);
  perform set_config('deca.internal', '', true);
end $$;
