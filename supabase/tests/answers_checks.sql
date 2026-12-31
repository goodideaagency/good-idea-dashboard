-- Form answers (migration 0044): the project's agency and the staff who see the project can read them,
-- nobody else, and no signed-in person can write them. Uses the fake people from roles_checks.sql.

\o /dev/null
\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'
:as_owner
insert into public.projects (id, agency_id, account_id, title) values
  ('00000000-0000-4000-8000-00000000d301', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Answers A'),
  ('00000000-0000-4000-8000-00000000d302', '00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003', 'ZZ Answers B');
insert into public.project_intake (project_id, answers) values
  ('00000000-0000-4000-8000-00000000d301', '[{"q":"Goal?","a":"Calls"}]'),
  ('00000000-0000-4000-8000-00000000d302', '[{"q":"Goal?","a":"Sales"}]');

:as_agency
select t.ok('answers: an agency reads its own project''s answers only',
  t.n($q$select 1 from public.project_intake where project_id in ('00000000-0000-4000-8000-00000000d301', '00000000-0000-4000-8000-00000000d302')$q$) = 1
  and t.n($q$select 1 from public.project_intake where project_id = '00000000-0000-4000-8000-00000000d302'$q$) = 0);
select t.ok('answers: an agency cannot change, add or remove them',
  t.changed($q$update public.project_intake set answers = '[]' where project_id = '00000000-0000-4000-8000-00000000d301'$q$) <= 0
  and t.changed($q$insert into public.project_intake (project_id, answers) values ('00000000-0000-4000-8000-00000000d302', '[]')$q$) <= 0
  and t.changed($q$delete from public.project_intake where project_id = '00000000-0000-4000-8000-00000000d301'$q$) <= 0);
:as_admin
select t.ok('answers: an admin reads them', t.n($q$select 1 from public.project_intake where project_id in ('00000000-0000-4000-8000-00000000d301', '00000000-0000-4000-8000-00000000d302')$q$) = 2);
:as_am_mgr
select t.ok('answers: an account manager reads only those for their agencies',
  t.n($q$select 1 from public.project_intake where project_id in ('00000000-0000-4000-8000-00000000d301', '00000000-0000-4000-8000-00000000d302')$q$) = 1);
:as_anon
select t.ok('answers: signed out cannot read', t.n($q$select 1 from public.project_intake$q$) = -1);
:as_owner
delete from public.projects where id in ('00000000-0000-4000-8000-00000000d301', '00000000-0000-4000-8000-00000000d302');
