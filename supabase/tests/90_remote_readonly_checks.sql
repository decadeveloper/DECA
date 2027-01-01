-- READ-ONLY checks for your REAL Supabase project. Paste into the Supabase SQL Editor and run.
-- Changes nothing. Every row should show ok = true. Anything false is a deployment problem to fix before real users.
select * from (
  select 'latest migration applied (accept_policies exists)' as check_name,
         exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'accept_policies') as ok
  union all select 'admin management functions exist (migration 0015) and are not callable by anon',
         exists (select 1 from pg_proc where proname = 'admin_list_professionals' and pronamespace = 'public'::regnamespace)
         and not has_function_privilege('anon','public.admin_list_professionals(text,public.verification_status,text,text,uuid,int,int)','execute')
         and not has_function_privilege('anon','public.admin_verification_counts()','execute')
  union all select 'workspace functions exist (migration 0016) and are not callable by anon',
         exists (select 1 from pg_proc where proname = 'professional_dashboard' and pronamespace = 'public'::regnamespace)
         and not has_function_privilege('anon','public.professional_dashboard()','execute') and not has_function_privilege('anon','public.professional_customers()','execute')
  union all select 'customer notes are private (no admin or anon access)',
         not has_table_privilege('anon','public.professional_customer_notes','select')
         and not exists (select 1 from pg_policies where tablename = 'professional_customer_notes' and policyname <> 'notes_owner')
  union all select 'customer functions exist (migration 0017) and are not callable by anon',
         exists (select 1 from pg_proc where proname = 'customer_booking_detail' and pronamespace = 'public'::regnamespace)
         and not has_function_privilege('anon','public.customer_dashboard()','execute') and not has_function_privilege('anon','public.customer_bookings(text,int,int)','execute')
  union all select 'Stage 6 functions exist (migration 0018) and are not callable by anon',
         (select count(distinct proname) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('send_message','conversation_messages','inbox','save_quotation','schedule_job','post_job_update')) = 6
         and not has_function_privilege('anon','public.send_message(uuid,uuid,text,jsonb)','execute') and not has_function_privilege('anon','public.inbox()','execute')
  union all select 'people can only write plain text messages directly',
         exists (select 1 from pg_policies where tablename = 'messages' and policyname = 'msg_insert' and with_check like '%event IS NULL%') and not has_table_privilege('authenticated','public.message_attachments','insert')
  union all select 'live updates are on for messages',
         exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages')
  union all select 'cities and LGAs loaded for every state (774 or more)',
         (select count(*) from public.locations where level = 'city') >= 774
  union all select 'job photo storage exists and is private',
         exists (select 1 from storage.buckets where id = 'job-evidence' and not public)
  union all select 'draft quotations are hidden from customers (policy excludes drafts)',
         exists (select 1 from pg_policies where tablename = 'quotations' and policyname = 'quote_read' and qual like '%draft%')
  union all select 'RLS enabled on every public table',
         not exists (select 1 from pg_tables t where t.schemaname = 'public' and not t.rowsecurity)
  union all select 'tables exist: policy_acceptances, professional_documents, verification_events',
         (select count(*) from information_schema.tables where table_schema = 'public' and table_name in ('policy_acceptances','professional_documents','verification_events')) = 3
  union all select 'anon cannot read private tables (profiles, professional_profiles, documents, businesses, payments)',
         not (has_table_privilege('anon','public.profiles','select') or has_table_privilege('anon','public.professional_profiles','select')
           or has_table_privilege('anon','public.professional_documents','select') or has_table_privilege('anon','public.businesses','select')
           or has_table_privilege('anon','public.payment_transactions','select'))
  union all select 'anon can read the public discovery views',
         has_table_privilege('anon','public.public_professionals','select') and has_table_privilege('anon','public.public_reviews','select')
  union all select 'authenticated cannot write money, ledger, bookings or audit tables directly',
         not (has_table_privilege('authenticated','public.payment_transactions','insert') or has_table_privilege('authenticated','public.ledger_entries','insert')
           or has_table_privilege('authenticated','public.bookings','insert') or has_table_privilege('authenticated','public.admin_audit_logs','insert')
           or has_table_privilege('authenticated','public.policy_acceptances','insert'))
  union all select 'authenticated cannot delete verification documents, applications or events',
         not (has_table_privilege('authenticated','public.professional_documents','delete') or has_table_privilege('authenticated','public.verification_applications','delete')
           or has_table_privilege('authenticated','public.verification_events','delete'))
  union all select 'admin and workflow functions are not callable by anon',
         not (has_function_privilege('anon','public.review_document(uuid,public.document_review_status,text)','execute')
           or has_function_privilege('anon','public.review_verification(uuid,public.verification_status,text,text)','execute')
           or has_function_privilege('anon','public.submit_verification_application()','execute')
           or has_function_privilege('anon','public.accept_policies(text[])','execute'))
  union all select 'internal helper functions are not callable by clients',
         not (has_function_privilege('authenticated','public.internal_flag_on()','execute') or has_function_privilege('authenticated','public._apply_booking_transition(uuid,public.booking_status,public.booking_actor,uuid,text)','execute'))
  union all select 'storage buckets exist with correct visibility',
         (select count(*) from storage.buckets where (id = 'public-media' and public) or (id in ('verification-documents','message-attachments','dispute-evidence') and not public)) = 4
  union all select 'verification bucket limited to 10 MB and jpeg/png/pdf',
         exists (select 1 from storage.buckets where id = 'verification-documents' and file_size_limit = 10485760 and allowed_mime_types @> array['application/pdf','image/jpeg','image/png'] and cardinality(allowed_mime_types) = 3)
  union all select 'public-media limited to 5 MB images',
         exists (select 1 from storage.buckets where id = 'public-media' and file_size_limit = 5242880 and cardinality(allowed_mime_types) = 3)
  union all select 'verification bucket has no update or delete policy for clients',
         not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'verification docs%' and cmd in ('UPDATE','DELETE'))
  union all select 'verification bucket insert is tied to a pending record',
         exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'verification docs: insert only against a pending record')
  union all select 'sign-up trigger installed on auth.users',
         exists (select 1 from pg_trigger where tgname = 'on_auth_user_created' and tgrelid = 'auth.users'::regclass)
  union all select 'protected payments are OFF',
         not public.protected_payments_enabled()
  union all select 'Stage 7: payment functions are server only',
         not (has_function_privilege('authenticated','public.confirm_payment(text,text,bigint,text,boolean,timestamptz,bigint,text)','execute') or has_function_privilege('authenticated','public.begin_payment(uuid,uuid,text,boolean)','execute') or has_function_privilege('authenticated','public.finish_refund(text,text,bigint)','execute') or has_function_privilege('anon','public.booking_payment_summary(uuid)','execute'))
  union all select 'Stage 7: real-money payments are OFF',
         not public.live_payments_enabled()
  union all select 'Stage 7: signed-in users cannot write payments, refunds or bank accounts',
         not (has_table_privilege('authenticated','public.payment_transactions','insert,update,delete') or has_table_privilege('authenticated','public.refunds','insert,update,delete') or has_table_privilege('authenticated','public.payout_accounts','insert,update,delete'))
  union all select 'Stage 8: admin functions exist and visitors cannot call them',
         to_regprocedure('public.admin_stats(date,date)') is not null and not (has_function_privilege('anon','public.admin_stats(date,date)','execute') or has_function_privilege('anon','public.admin_open_chat(uuid,text)','execute') or has_function_privilege('authenticated','public._log(text,text,text,jsonb)','execute'))
  union all select 'Stage 8: case messages, reports and the activity log cannot be written directly',
         not (has_table_privilege('authenticated','public.dispute_messages','insert,update,delete') or has_table_privilege('authenticated','public.conversation_reports','insert,update,delete') or has_table_privilege('authenticated','public.admin_audit_logs','insert,update,delete'))
  union all select 'Stage 9: two-step sign-in and limits are in place',
         to_regprocedure('public.second_step_done()') is not null and to_regprocedure('public.allow_action(text,integer,integer)') is not null and not has_function_privilege('authenticated','public.allow_action(text,int,int)','execute') and exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'deca: upload limit')
  union all select 'Stage 9: an administrator has set up two-step sign-in',
         exists (select 1 from auth.mfa_factors f join public.profiles p on p.id = f.user_id where p.role in ('admin','super_admin') and f.status::text = 'verified')
  union all select 'reference data seeded (18 categories, 37+ locations, baseline requirements)',
         (select count(*) from public.service_categories) >= 18 and (select count(*) from public.locations) >= 38 and (select count(*) from public.verification_requirements where category_id is null) >= 2
  union all select 'policies configured with a version',
         public.current_policy_version() <> '0'
  union all select 'no demo professionals present (production only: expect true there, false on dev)',
         not exists (select 1 from public.professional_profiles where display_name like '[DEMO]%')
  union all select 'at least one admin or super_admin exists',
         exists (select 1 from public.profiles where role in ('admin','super_admin'))
) c order by ok, check_name;
