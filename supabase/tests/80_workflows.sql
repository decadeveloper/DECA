-- Stage 6: chat, quotation builder, scheduling, job photos, change requests, review replies, blocking, locations.
do $$
declare cu uuid := '00000000-0000-0000-0000-000000006e01'; cu2 uuid := '00000000-0000-0000-0000-000000006e02'; pr uuid := '00000000-0000-0000-0000-000000006e11'; pr2 uuid := '00000000-0000-0000-0000-000000006e12';
        k uuid; k2 uuid; cv uuid; m1 uuid := gen_random_uuid(); m2 uuid := gen_random_uuid(); b uuid; b2 uuid; qt uuid; q2 uuid; j jsonb; r text; loc uuid; f text; cr uuid; cv2 uuid;
        items text := '[{"kind":"labour","description":"Fix tap","quantity":1,"unit_price_minor":1500000},{"kind":"material","description":"Washer","quantity":2,"unit_price_minor":100000},{"kind":"discount","description":"Goodwill","quantity":1,"unit_price_minor":50000}]';
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into auth.users(id,email,raw_user_meta_data) values (cu,'e1@t','{"role":"customer","full_name":"Ngozi Obi"}'),(cu2,'e2@t','{"role":"customer","full_name":"Nosy Person"}'),(pr,'e11@t','{"role":"professional","full_name":"Chidi Okeke"}'),(pr2,'e12@t','{"role":"professional","full_name":"Other Pro"}');
  insert into public.professional_profiles(user_id,slug,display_name,verification_status,is_listed) values (pr,'s6-chidi-plumbing','Chidi Plumbing','approved',true),(pr2,'s6-other-pro','Other Pro','approved',true);
  select id into k from public.professional_profiles where user_id = pr; select id into k2 from public.professional_profiles where user_id = pr2;
  insert into public.verification_applications(professional_id,status,submitted_at) values (k,'approved',now()),(k2,'approved',now());

  -- starting and sending
  cv := t.val(cu,'authenticated', format('select public.start_conversation(%L)', k))::uuid;
  perform t.check('chat: a customer can start one with a listed professional', cv is not null);
  perform t.check('chat: starting again returns the same chat', t.val(cu,'authenticated', format('select public.start_conversation(%L)', k)) = cv::text);
  perform t.check('chat: a professional cannot start one', t.fails(t.try(pr2,'authenticated', format('select public.start_conversation(%L)', k))));
  perform t.check('chat: an empty chat does not appear for the professional', t.val(pr,'authenticated','select count(*)::text from public.inbox()') = '0' and t.val(cu,'authenticated','select count(*)::text from public.inbox()') = '1');
  perform t.check('quote: not possible before the customer has written', t.fails(t.try(pr,'authenticated', format('select public.save_quotation(null,%L,''Leaking tap'',''{}'',%L,true)', cv, items))));
  perform t.check('chat: customer sends', t.try(cu,'authenticated', format('select public.send_message(%L,%L,''Hello, my tap is leaking'')', m1, cv)) = 'ok');
  r := t.try(cu,'authenticated', format('select public.send_message(%L,%L,''Hello, my tap is leaking'')', m1, cv));
  perform t.check('chat: sending the same message again does not duplicate it', r = 'ok' and (select count(*) from public.messages where conversation_id = cv) = 1);
  perform t.check('chat: another person cannot reuse a message id', t.fails(t.try(pr,'authenticated', format('select public.send_message(%L,%L,''x'')', m1, cv))));
  perform t.check('chat: an outsider cannot send, read, open or block', t.fails(t.try(cu2,'authenticated', format('select public.send_message(gen_random_uuid(),%L,''x'')', cv)))
     and t.val(cu2,'authenticated', format('select public.conversation_messages(%L)::text', cv)) is null and t.val(cu2,'authenticated', format('select public.conversation_header(%L)::text', cv)) is null
     and t.fails(t.try(cu2,'authenticated', format('select public.set_conversation_block(%L,true)', cv))) and t.val(cu2,'authenticated','select count(*)::text from public.messages') = '0');
  perform t.check('chat: anonymous visitors are refused', t.fails(t.try(null,'anon', format('select public.conversation_messages(%L)', cv))) and t.fails(t.try(null,'anon','select public.inbox()')));
  perform t.check('chat: empty messages are refused', t.fails(t.try(cu,'authenticated', format('select public.send_message(gen_random_uuid(),%L,''   '')', cv))));
  perform t.check('chat: nobody can write a system message or a fake booking card', t.fails(t.try(pr,'authenticated', format('insert into public.messages(conversation_id,sender_id,kind,event,body) values (%L,%L,''system'',''approved'',''Quotation approved'')', cv, pr)))
     and t.fails(t.try(pr,'authenticated', format('insert into public.messages(conversation_id,sender_id,body,event) values (%L,%L,''x'',''quote'')', cv, pr))) and t.fails(t.try(pr,'authenticated', format('select public.post_system_message(%L,%L,''approved'',''x'',null,null)', cv, pr))));
  perform t.try(cu,'authenticated', format('insert into public.messages(conversation_id,sender_id,body,created_at) values (%L,%L,''backdated'',''2020-01-01'')', cv, cu));
  perform t.check('chat: the time of a message cannot be faked', (select created_at > now() - interval '1 hour' from public.messages where body = 'backdated'));

  -- unread, read receipts, notifications
  perform t.check('unread: the professional has two unread messages and one message alert', t.val(pr,'authenticated','select public.unread_counts() ->> ''messages''') = '2' and (select count(*) from public.notifications where user_id = pr and type = 'message') = 1);
  perform t.check('unread: my own messages never count as unread for me', t.val(cu,'authenticated','select public.unread_counts() ->> ''messages''') = '0');
  perform t.try(pr,'authenticated', format('select public.mark_conversation_read(%L)', cv));
  perform t.check('read: opening the chat clears both', t.val(pr,'authenticated','select public.unread_counts() ->> ''messages''') = '0' and not exists (select 1 from public.notifications where user_id = pr and type = 'message' and read_at is null));
  perform t.check('read: the customer can see when it was read', (t.val(cu,'authenticated', format('select public.conversation_header(%L) ->> ''read_at''', cv))) is not null);
  j := t.val(cu,'authenticated', format('select public.conversation_header(%L)::text', cv))::jsonb;
  perform t.check('header: shows the name and public profile only', j ->> 'name' = 'Chidi Plumbing' and j ->> 'slug' = 's6-chidi-plumbing' and j::text not like '%@t%');
  perform t.check('header: the professional sees a masked customer name', t.val(pr,'authenticated', format('select public.conversation_header(%L) ->> ''name''', cv)) = 'Ngozi O.');

  -- files
  f := cv::text || '/' || cu::text || '/photo.jpg';
  perform t.check('files: a file that was never uploaded is refused', t.fails(t.try(cu,'authenticated', format('select public.send_message(%L,%L,'''',%L)', m2, cv, jsonb_build_array(jsonb_build_object('path', f, 'mime', 'image/jpeg', 'name', 'photo.jpg'))))));
  insert into storage.objects(bucket_id,name) values ('message-attachments', f), ('message-attachments', cv::text || '/' || cu::text || '/bad.exe');
  perform t.check('files: a photo can be sent without text', t.try(cu,'authenticated', format('select public.send_message(%L,%L,'''',%L)', m2, cv, jsonb_build_array(jsonb_build_object('path', f, 'mime', 'image/jpeg', 'name', 'photo.jpg', 'size', 1000)))) = 'ok');
  perform t.check('files: other file types are refused', t.fails(t.try(cu,'authenticated', format('select public.send_message(gen_random_uuid(),%L,'''',%L)', cv, jsonb_build_array(jsonb_build_object('path', cv::text || '/' || cu::text || '/bad.exe', 'mime', 'application/x-msdownload'))))));
  perform t.check('files: nobody can send another person''s file path', t.fails(t.try(pr,'authenticated', format('select public.send_message(gen_random_uuid(),%L,'''',%L)', cv, jsonb_build_array(jsonb_build_object('path', f, 'mime', 'image/jpeg'))))));
  perform t.check('files: participants can read them, outsiders cannot', t.val(pr,'authenticated','select count(*)::text from storage.objects where bucket_id = ''message-attachments''') = '2' and t.val(cu2,'authenticated','select count(*)::text from storage.objects where bucket_id = ''message-attachments''') = '0');
  perform t.check('inbox: a photo shows a readable preview', t.val(pr,'authenticated','select preview from public.inbox()') = 'Sent a file');

  -- quotation from the chat
  perform t.check('quote: another professional cannot quote in this chat', t.fails(t.try(pr2,'authenticated', format('select public.save_quotation(null,%L,''Leaking tap'',''{}'',%L,true)', cv, items))));
  perform t.check('quote: bad amounts are refused', t.fails(t.try(pr,'authenticated', format('select public.save_quotation(null,%L,''Leaking tap'',''{}'',''[{"kind":"labour","description":"x","quantity":-1,"unit_price_minor":100}]'',true)', cv)))
     and t.fails(t.try(pr,'authenticated', format('select public.save_quotation(null,%L,''Leaking tap'',''{}'',''[{"kind":"discount","description":"x","quantity":1,"unit_price_minor":100}]'',true)', cv))) and not exists (select 1 from public.bookings where conversation_id = cv));
  j := t.val(pr,'authenticated', format('select public.save_quotation(null,%L,''Leaking tap'',''{"scope_of_work":"Replace washer","valid_days":5}'',%L,false)::text', cv, items))::jsonb; b := (j ->> 'booking_id')::uuid; qt := (j ->> 'quotation_id')::uuid;
  perform t.check('quote: a draft is saved with the right total and stays hidden from the customer', (select total_minor from public.quotations where id = qt) = 1650000 and t.val(cu,'authenticated','select count(*)::text from public.quotations') = '0');
  j := t.val(pr,'authenticated', format('select public.save_quotation(%L,null,null,''{"valid_days":5}'',%L,true)::text', b, items))::jsonb;
  perform t.check('quote: sending reuses the draft instead of making a second one', j ->> 'quotation_id' = qt::text and (select status from public.quotations where id = qt) = 'sent' and (select count(*) from public.quotations where booking_id = b) = 1);
  j := t.val(cu,'authenticated', format('select public.conversation_messages(%L)::text', cv))::jsonb;
  perform t.check('chat: the quotation arrives as a card with its total', j -> -1 ->> 'event' = 'quote' and j -> -1 -> 'quote' ->> 'total_minor' = '1650000' and (j -> -1 ->> 'mine') = 'false');
  perform t.check('chat: a job opened from the chat shows one card, not two', not exists (select 1 from public.messages where booking_id = b and event = 'request'));
  r := (t.fails(t.try(cu,'authenticated', format('select public.withdraw_quotation(%L)', qt))))::text;
  perform t.check('quote: the customer cannot withdraw it, the professional can (refusals)', r = 'true');
  r := t.try(pr,'authenticated', format('select public.withdraw_quotation(%L)', qt));
  perform t.check('quote: the customer cannot withdraw it, the professional can', r = 'ok' and (select status from public.bookings where id = b) = 'quotation_requested');
  perform t.check('quote: a withdrawn quotation cannot be approved', t.fails(t.try(cu,'authenticated', format('select public.approve_quotation(%L)', qt))));
  q2 := (t.val(pr,'authenticated', format('select public.save_quotation(%L,null,null,''{}'',%L,true)::text', b, items))::jsonb ->> 'quotation_id')::uuid;
  perform t.check('quote: the corrected one is version 2 and points at the first', (select version = 2 and parent_quotation_id = qt from public.quotations where id = q2));
  r := t.try(cu,'authenticated', format('select public.approve_quotation(%L)', q2));
  perform t.check('quote: the customer approves', r = 'ok' and (select status from public.bookings where id = b) = 'confirmed');

  -- scheduling, updates, completion
  perform t.check('schedule: a past date is refused', t.fails(t.try(pr,'authenticated', format('select public.schedule_job(%L, now() - interval ''2 days'')', b))));
  perform t.check('schedule: the customer and other professionals cannot', t.fails(t.try(cu,'authenticated', format('select public.schedule_job(%L, now() + interval ''1 day'')', b))) and t.fails(t.try(pr2,'authenticated', format('select public.schedule_job(%L, now() + interval ''1 day'')', b))));
  r := t.try(pr,'authenticated', format('select public.schedule_job(%L, now() + interval ''1 day'')', b));
  perform t.check('schedule: the professional sets a time', r = 'ok' and (select status = 'scheduled' and scheduled_start > now() from public.bookings where id = b));
  r := t.try(pr,'authenticated', format('select public.schedule_job(%L, now() + interval ''2 days'')', b));
  perform t.check('schedule: and can move it', r = 'ok' and (select count(*) from public.messages where booking_id = b and event = 'scheduled') = 2);
  cr := t.val(pr,'authenticated', format('select public.request_change(%L,''New pipe needed'',500000)', b))::uuid;
  perform t.check('change: the person who asked cannot accept it', t.fails(t.try(pr,'authenticated', format('select public.respond_change_request(%L,true)', cr))));
  perform t.check('change: nobody can insert one directly', t.fails(t.try(pr,'authenticated', format('insert into public.booking_change_requests(booking_id,requested_by,description,status) values (%L,%L,''x'',''approved'')', b, pr))));
  r := t.try(cu,'authenticated', format('select public.respond_change_request(%L,true)', cr));
  perform t.check('change: the customer accepts and the extra is recorded beside the agreed amount', r = 'ok' and (select approved_changes_minor = 500000 and agreed_amount_minor = 1650000 from public.bookings where id = b));
  perform t.try(pr,'authenticated', format('select public.transition_booking(%L,''in_progress'')', b));
  perform t.check('updates: photos must be in this job''s folder', t.fails(t.try(pr,'authenticated', format('select public.post_job_update(%L,''x'',array[''other/path.jpg''])', b))) and t.fails(t.try(pr,'authenticated', format('insert into public.job_updates(booking_id,author_id,media_paths) values (%L,%L,array[''other/path.jpg''])', b, pr))));
  r := t.try(pr,'authenticated', format('select public.post_job_update(%L,''Pipe fitted'',array[%L])', b, b::text || '/' || pr::text || '/a.jpg'));
  perform t.check('updates: posted with a photo and shown in the chat', r = 'ok' and exists (select 1 from public.messages where booking_id = b and event = 'update' and body like '%Pipe fitted%'));
  perform t.check('completion: needs a note or a photo', t.fails(t.try(pr,'authenticated', format('select public.submit_completion(%L,'''')', b))) and t.try(pr,'authenticated', format('select public.submit_completion(%L,''All done'')', b)) = 'ok');
  r := t.try(cu,'authenticated', format('select public.transition_booking(%L,''in_progress'',''Still dripping'')', b));
  perform t.check('completion: the customer can say it is not finished', r = 'ok' and exists (select 1 from public.messages where booking_id = b and event = 'reopened' and body like '%Still dripping%'));
  perform t.try(pr,'authenticated', format('select public.submit_completion(%L,''Fixed now'')', b));
  perform t.check('completion: only the customer completes', t.fails(t.try(pr,'authenticated', format('select public.transition_booking(%L,''completed'')', b))) and t.try(cu,'authenticated', format('select public.transition_booking(%L,''completed'')', b)) = 'ok');

  -- review and reply
  perform t.try(cu,'authenticated', format('insert into public.reviews(booking_id,customer_id,professional_id,rating_overall,body) values (%L,%L,%L,5,''Great'')', b, cu, k));
  select id into cr from public.reviews where booking_id = b;
  perform t.check('review: another professional cannot reply', t.fails(t.try(pr2,'authenticated', format('insert into public.review_responses(review_id,professional_id,body) values (%L,%L,''hi there'')', cr, k2)))
     and t.fails(t.try(pr2,'authenticated', format('insert into public.review_responses(review_id,professional_id,body) values (%L,%L,''hi there'')', cr, k))));
  perform t.check('review: the reviewed professional replies, once', t.try(pr,'authenticated', format('insert into public.review_responses(review_id,professional_id,body) values (%L,%L,''Thank you!'')', cr, k)) = 'ok'
     and t.fails(t.try(pr,'authenticated', format('insert into public.review_responses(review_id,professional_id,body) values (%L,%L,''Again'')', cr, k))));

  -- request with a place; blocking
  select a.id into loc from public.locations a join public.locations l on l.id = a.parent_id join public.locations s on s.id = l.parent_id where a.slug = 'effurun' and l.slug = 'uvwie' and s.slug = 'delta';
  perform t.check('locations: Delta, Uvwie, Effurun exists', loc is not null and public.location_label(loc) = 'Effurun, Uvwie, Delta');
  perform t.check('locations: Lagos, Ikeja, Allen Avenue exists', exists (select 1 from public.locations a join public.locations l on l.id = a.parent_id join public.locations s on s.id = l.parent_id where a.slug = 'allen-avenue' and l.slug = 'ikeja' and s.slug = 'lagos'));
  perform t.check('locations: every state has its LGAs', not exists (select 1 from public.locations s where s.level = 'state' and not exists (select 1 from public.locations c where c.parent_id = s.id)) and (select count(*) from public.locations c join public.locations s on s.id = c.parent_id where s.slug = 'delta' and c.level = 'city' and c.slug not like 'zz-%') = 25);
  b2 := t.val(cu,'authenticated', format('select public.request_quotation(%L,null,''Blocked sink'',''Kitchen sink'',%L)', k, loc))::uuid;
  j := t.val(pr,'authenticated', format('select public.conversation_messages(%L)::text', cv))::jsonb;
  perform t.check('chat: a request card shows the job and the place', j -> -1 ->> 'event' = 'request' and j -> -1 -> 'job' ->> 'place' = 'Effurun, Uvwie, Delta');
  perform t.check('chat: paging back returns only older messages', jsonb_array_length(t.val(cu,'authenticated', format('select public.conversation_messages(%L,%L,3)::text', cv, j -> -1 ->> 'created_at'))::jsonb) = 3);
  perform t.check('block: a participant blocks', t.try(pr,'authenticated', format('select public.set_conversation_block(%L,true)', cv)) = 'ok');
  perform t.check('block: neither side can send, by function or directly', t.fails(t.try(cu,'authenticated', format('select public.send_message(gen_random_uuid(),%L,''hello?'')', cv))) and t.fails(t.try(cu,'authenticated', format('insert into public.messages(conversation_id,sender_id,body) values (%L,%L,''hello?'')', cv, cu))));
  perform t.check('block: no new request can be sent', t.fails(t.try(cu,'authenticated', format('select public.request_quotation(%L,null,''Another job'',''x'')', k))));
  perform t.check('block: the other person cannot lift it, the blocker can', t.fails(t.try(cu,'authenticated', format('select public.set_conversation_block(%L,false)', cv))) and t.try(pr,'authenticated', format('select public.set_conversation_block(%L,false)', cv)) = 'ok' and t.try(cu,'authenticated', format('select public.send_message(gen_random_uuid(),%L,''thanks'')', cv)) = 'ok');
  r := t.try(cu,'authenticated', format('select public.report_conversation(%L,''Asked me to pay outside DECA'')', cv));
  perform t.check('report: reaches the administrators', r = 'ok' and exists (select 1 from public.notifications where type = 'report'));

  -- a suspended account cannot keep chatting
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  update public.profiles set status = 'suspended' where id = cu;
  perform t.check('suspended: cannot send', t.fails(t.try(cu,'authenticated', format('select public.send_message(gen_random_uuid(),%L,''hi'')', cv))));
end $$;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
do $$ begin if exists (select 1 from t.results where not ok) then raise exception 'database tests failed'; end if; end $$;
