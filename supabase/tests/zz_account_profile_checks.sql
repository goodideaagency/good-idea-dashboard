-- Account quick view (migration 0046). Runs last, in the same rolled-back transaction. It makes its own
-- ads manager (a401, no grants) and its own account in agency A (c401), so nothing earlier test files
-- left behind can change the answer. From roles_checks.sql it reuses: a007 (switched off), a008
-- (agency A's login), account c001 (agency A) and c003 (agency B). It removes what it made.

\o /dev/null
\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'

:as_owner
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-00000000a401', 't-ads-profile@example.invalid', '{}');
insert into public.staff (user_id, display_name, role, active) values ('00000000-0000-4000-8000-00000000a401', 'Test Ads Profile', 'ads_manager', true);
insert into public.accounts (id, agency_id, name) values ('00000000-0000-4000-8000-00000000c401', '00000000-0000-4000-8000-00000000b001', 'ZZ Profile account');
\set as_ads_p 'reset role; select t.as_user(''00000000-0000-4000-8000-00000000a401''); set local role authenticated;'
insert into public.account_files (id, agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name, status) values
  ('00000000-0000-4000-8000-00000000f401', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001',
   'a1.pdf', 10, 'application/pdf', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/zz-a1.pdf', 'Seed', 'ready'),
  ('00000000-0000-4000-8000-00000000f402', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c401',
   'a2.pdf', 10, 'application/pdf', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c401/zz-a2.pdf', 'Seed', 'ready'),
  ('00000000-0000-4000-8000-00000000f403', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c401',
   'a2-half.pdf', 10, 'application/pdf', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c401/zz-a2-half.pdf', 'Seed', 'pending');
insert into storage.objects (bucket_id, name) values
  ('project-files', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c401/zz-a2.pdf');

:as_ads_p
select t.ok('ads manager with nothing assigned: no account profile and no files',
  t.n($q$select 1 from public.team_account_profile('00000000-0000-4000-8000-00000000c401')$q$) = 0
  and t.n($q$select 1 from public.account_files where id::text like '00000000-0000-4000-8000-00000000f40%'$q$) = 0);

:as_owner
insert into public.projects (id, agency_id, account_id, title) values
  ('00000000-0000-4000-8000-00000000d401', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c401', 'ZZ profile project');
insert into public.project_internal_assignees (project_id, staff_user_id) values
  ('00000000-0000-4000-8000-00000000d401', '00000000-0000-4000-8000-00000000a401');

:as_ads_p
select t.ok('ads manager on one project: reads that account''s profile and finished files',
  t.n($q$select 1 from public.team_account_profile('00000000-0000-4000-8000-00000000c401')$q$) = 1
  and t.n($q$select 1 from public.account_files where id = '00000000-0000-4000-8000-00000000f402'$q$) = 1
  and t.n($q$select 1 from storage.objects where name like '%/zz-a2.pdf'$q$) = 1);
select t.ok('ads manager on one project: not another account, not another agency, not a half-finished upload',
  t.n($q$select 1 from public.account_files where id in ('00000000-0000-4000-8000-00000000f401', '00000000-0000-4000-8000-00000000f403')$q$) = 0
  and t.n($q$select 1 from public.team_account_profile('00000000-0000-4000-8000-00000000c001')$q$) = 0
  and t.n($q$select 1 from public.team_account_profile('00000000-0000-4000-8000-00000000c003')$q$) = 0);
select t.ok('ads manager on one project: can read only, not add or remove',
  t.changed($q$delete from public.account_files where id = '00000000-0000-4000-8000-00000000f402'$q$) <= 0
  and t.changed($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
        values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c401', 'x.pdf', 10, 'application/pdf', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c401/zz-x.pdf', 'x')$q$) <= 0);

:as_inactive
select t.ok('switched-off team member: no account profile',
  t.n($q$select 1 from public.team_account_profile('00000000-0000-4000-8000-00000000c401')$q$) = 0);

:as_agency
select t.ok('agency login: the team''s profile door returns nothing to an agency',
  t.n($q$select 1 from public.team_account_profile('00000000-0000-4000-8000-00000000c401')$q$) = 0);

:as_owner
delete from storage.objects where name like '%/zz-a2.pdf';
delete from public.account_files where id::text like '00000000-0000-4000-8000-00000000f40%';
delete from public.projects where id = '00000000-0000-4000-8000-00000000d401';
delete from public.accounts where id = '00000000-0000-4000-8000-00000000c401';
\o
