-- DECA Stage 9 | 0021 | two-step sign-in for administrators, and limits on repeated actions
-- Adds to what exists. Nothing is deleted, and every earlier access policy stays in force.

-- ---------- two-step sign-in ----------
-- Once an administrator has set up a code app, a password alone gives no administrator access, in the app or directly in the database.
create or replace function public.second_step_done() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2' or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified') $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_user_role() in ('admin','super_admin') and public.second_step_done(), false) $$;
create or replace function public.is_super_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_user_role() = 'super_admin' and public.second_step_done(), false) $$;
revoke all on function public.second_step_done() from public; grant execute on function public.second_step_done() to anon, authenticated, service_role;

-- ---------- limits on repeated actions (sign-in, sign-up, password reset) ----------
create table if not exists public.action_limits (key text not null, started_at timestamptz not null, hits int not null default 1, primary key (key, started_at));
alter table public.action_limits enable row level security; revoke all on public.action_limits from anon, authenticated;      -- keys are scrambled; no email or address is stored
create index if not exists action_limits_age on public.action_limits(started_at);
-- True while the action is still allowed. Counts per fixed window. Server only.
create or replace function public.allow_action(p_key text, p_max int, p_seconds int) returns boolean language plpgsql security definer set search_path = public as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_seconds) * p_seconds); n int;
begin
  if not public.is_service_role() then raise exception 'service role only'; end if;
  insert into public.action_limits(key, started_at) values (left(p_key, 200), w) on conflict (key, started_at) do update set hits = public.action_limits.hits + 1 returning hits into n;
  if random() < 0.02 then delete from public.action_limits where started_at < now() - interval '2 days'; end if;
  return n <= p_max;
end $$;
revoke all on function public.allow_action(text,int,int) from public, anon, authenticated; grant execute on function public.allow_action(text,int,int) to service_role;

-- ---------- limit on uploads: 120 files an hour for each person ----------
create or replace function public.uploads_ok() returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.current_user_role() is not null
     and (select count(*) from storage.objects o where o.created_at > now() - interval '1 hour' and auth.uid()::text = any(storage.foldername(o.name))) < 120 $$;
revoke all on function public.uploads_ok() from public, anon; grant execute on function public.uploads_ok() to authenticated, service_role;
drop policy if exists "deca: upload limit" on storage.objects;
create policy "deca: upload limit" on storage.objects as restrictive for insert to authenticated with check (public.uploads_ok());
