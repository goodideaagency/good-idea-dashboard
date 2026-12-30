-- The Team page's database rules (migration 0038). Runs after roles_checks.sql in the same
-- rolled-back transaction and reuses its fake people:
--   a001 admin, a002 account manager (manage), a005 ads manager, a008 agency login.

\o /dev/null
\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'
:as_owner

-- The handover below moves agency A's account manager; these put things back for later files.
create temp table kept_grants as select * from public.staff_grants;
create temp table kept_assignees as select id, client_assignee from public.projects;
create temp table before_n as select (select count(*) from public.agencies) agencies, (select count(*) from public.agency_users) members;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000a0f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'zz-invited@example.invalid', '{"team_invite": "true"}');
select t.ok('an invited team login gets no agency of its own',
  (select count(*) from public.agencies) = (select agencies from before_n)
  and not exists (select 1 from public.agency_users where user_id = '00000000-0000-4000-8000-00000000a0f1'));
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000a0f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'zz-signup@example.invalid', '{}');
select t.ok('an ordinary sign-up still gets its agency',
  (select count(*) from public.agencies) = (select agencies from before_n) + 1
  and exists (select 1 from public.agency_users where user_id = '00000000-0000-4000-8000-00000000a0f2'));
grant select on before_n to authenticated;

:as_admin
insert into public.staff (user_id, display_name, role) values
  ('00000000-0000-4000-8000-00000000a0f1', 'ZZ Invited', 'ads_manager');
select public.team_save_member('00000000-0000-4000-8000-00000000a0f1', 'ads_manager',
  '{}', array['00000000-0000-4000-8000-00000000c001']::uuid[], '{}');
:as_owner
select t.ok('an admin can give an ads manager one client, as work only',
  (select count(*) from public.staff_grants where staff_user_id = '00000000-0000-4000-8000-00000000a0f1') = 1
  and exists (select 1 from public.staff_grants where staff_user_id = '00000000-0000-4000-8000-00000000a0f1'
              and account_id = '00000000-0000-4000-8000-00000000c001' and level = 'work'));

insert into public.projects (id, agency_id, account_id, title, client_assignee, client_status_id) values
  ('00000000-0000-4000-8000-00000000d501', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Handover',
   '00000000-0000-4000-8000-00000000a002', (select id from public.status_definitions where kind = 'client' and key = 'in_progress'));
:as_admin
select public.team_save_member('00000000-0000-4000-8000-00000000a0f1', 'account_manager',
  array['00000000-0000-4000-8000-00000000b001']::uuid[], '{}', '{}');
:as_owner
select t.ok('a new account manager gets manage, and the old client grant is gone',
  (select string_agg(level || ':' || coalesce(agency_id::text, 'other'), ',') from public.staff_grants
   where staff_user_id = '00000000-0000-4000-8000-00000000a0f1') = 'manage:00000000-0000-4000-8000-00000000b001');
select t.ok('an agency has one account manager: the previous one loses it',
  not exists (select 1 from public.staff_grants where agency_id = '00000000-0000-4000-8000-00000000b001'
              and level = 'manage' and staff_user_id <> '00000000-0000-4000-8000-00000000a0f1'));
select t.ok('...and their open projects there move to the new one',
  (select client_assignee from public.projects where id = '00000000-0000-4000-8000-00000000d501') = '00000000-0000-4000-8000-00000000a0f1');

:as_admin
select t.ok('an admin cannot change their own role',
  t.fails($q$select public.team_save_member(auth.uid(), 'ads_manager', '{}', '{}', '{}')$q$, '42501'));
:as_ads_c
select t.ok('an ads manager cannot change anyone''s access',
  t.fails($q$select public.team_save_member('00000000-0000-4000-8000-00000000a0f1', 'admin', '{}', '{}', '{}')$q$, '42501'));
:as_agency
select t.ok('an agency login cannot change team access',
  t.fails($q$select public.team_save_member('00000000-0000-4000-8000-00000000a0f1', 'admin', '{}', '{}', '{}')$q$, '42501'));

:as_owner
delete from public.projects where id = '00000000-0000-4000-8000-00000000d501';
delete from auth.users where id in ('00000000-0000-4000-8000-00000000a0f1', '00000000-0000-4000-8000-00000000a0f2');
insert into public.staff_grants select * from kept_grants k where not exists (select 1 from public.staff_grants g where g.id = k.id);
update public.projects p set client_assignee = k.client_assignee from kept_assignees k
where k.id = p.id and p.client_assignee is distinct from k.client_assignee;
\o
