-- Stage 9: two-step sign-in, limits, and a sweep that every table is protected.
do $$
declare cu uuid := '00000000-0000-0000-0000-000000009e01'; sa uuid := '00000000-0000-0000-0000-000000009e22'; r text; i int; okn int := 0; tb text; bad text := ''; n text;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into auth.users(id,email) values (cu,'h1@t'),(sa,'h2@t'); update public.profiles set role = 'super_admin' where id = sa;
  perform t.check('two-step: an administrator without a code app still works', t.val(sa,'authenticated','select public.is_super_admin()') = 'true');
  insert into auth.mfa_factors(user_id,status) values (sa,'unverified'); perform t.check('two-step: a half-finished setup does not lock them out', t.val(sa,'authenticated','select public.is_admin()') = 'true');
  update auth.mfa_factors set status = 'verified' where user_id = sa;
  perform t.check('two-step: once set up, a password alone gives nothing', t.val(sa,'authenticated','select public.is_admin()') = 'false' and t.fails(t.try(sa,'authenticated','select public.admin_queue()')) and t.val(sa,'authenticated','select count(*) from public.admin_audit_logs') = '0');
  perform set_config('request.jwt.claims', json_build_object('sub', sa, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated; select public.is_super_admin()::text into r; reset role; perform t.check('two-step: with the code, access is back', r = 'true');

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true); for i in 1..7 loop if public.allow_action('test:x', 5, 3600) then okn := okn + 1; end if; end loop;
  perform t.check('limits: allowed 5 times, then refused', okn = 5 and public.allow_action('test:y', 5, 3600)); perform t.check('limits: only the server can count or read', t.fails(t.try(cu,'authenticated','select public.allow_action(''a'',1,60)')) and t.fails(t.try(null,'anon','select public.allow_action(''a'',1,60)')) and t.fails(t.try(cu,'authenticated','select * from public.action_limits')));
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true); insert into storage.objects(bucket_id,name) select 'public-media', cu::text || '/f' || g || '.jpg' from generate_series(1,119) g;
  r := t.try(cu,'authenticated', format('insert into storage.objects(bucket_id,name) values (''public-media'',%L)', cu::text || '/last.jpg')); perform t.check('limits: uploads work up to 120 an hour, then stop', r = 'ok' and t.fails(t.try(cu,'authenticated', format('insert into storage.objects(bucket_id,name) values (''public-media'',%L)', cu::text || '/over.jpg'))));

  select string_agg(c.relname, ',') into bad from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity; perform t.check('sweep: every table has row level security (' || coalesce(bad,'none open') || ')', bad is null);
  bad := ''; for tb in select tablename from pg_tables where schemaname = 'public' and tablename not in ('locations','service_categories','service_subcategories','verification_requirements','booking_transitions','subscription_plans','platform_settings','professional_profiles','businesses','professional_services','service_locations','professional_availability','availability_exceptions','portfolio_items','portfolio_media','reviews','review_responses') loop
    n := t.val('00000000-0000-0000-0000-00000000dead','authenticated', format('select count(*) from public.%I', tb)); if n not in ('0') and n not like 'ERR:%' then bad := bad || tb || '=' || n || ' '; end if;
    n := t.val(null,'anon', format('select count(*) from public.%I', tb)); if n not in ('0') and n not like 'ERR:%' then bad := bad || 'anon:' || tb || '=' || n || ' '; end if; end loop;
  perform t.check('sweep: a stranger reads no private table (' || bad || ')', bad = '');
  select string_agg(p.proname, ',') into bad from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%'); perform t.check('sweep: every privileged function has a fixed search path (' || coalesce(bad,'ok') || ')', bad is null);
  select string_agg(p.proname, ',') into bad from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype and has_function_privilege('anon', p.oid, 'execute') and p.proname not in ('current_user_role','is_admin','is_super_admin','second_step_done'); raise notice 'anon-callable: %', bad;
end $$;
select count(*) filter (where ok) passed, count(*) filter (where not ok) failed from t.results;
