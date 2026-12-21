-- Status model v2 tests (migration 0034). Runs AFTER roles_checks.sql in the same rolled-back
-- transaction and reuses its fake people and clients (see projects_checks.sql for the list).
-- Own fixtures: projects 3xx. Everything is removed at the end.

\o /dev/null

\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'

:as_owner

-- An earlier test file turns "ads managers may assign" on and a later one puts it back; make sure
-- the shipped setting is in force here, and that ads managers hold a WORK grant on client A1 (a005).
update public.role_permissions set allowed = false where role = 'ads_manager' and action = 'assign_and_set_due';

insert into public.projects (id, agency_id, account_id, title) values
  ('00000000-0000-4000-8000-00000000d301', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ v2 Project A'),
  ('00000000-0000-4000-8000-00000000d302', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ v2 Project B');

-- 1. The words
select t.ok('the client and internal "to do" status now reads Queue (the key to_do is unchanged)',
  (select count(*) from public.status_definitions where key = 'to_do' and label = 'Queue') = 2
  and (select count(*) from public.status_definitions where label = 'To Do') = 0);
select t.ok('internal statuses now include Scoping, Scheduled and Reviewing, in lifecycle order',
  (select string_agg(key, ',' order by sort_order) from public.status_definitions where kind = 'internal')
    = 'scoping,to_do,scheduled,in_progress,reviewing,complete');
select t.ok('In Progress is green on both sides',
  (select count(*) from public.status_definitions where key = 'in_progress' and color = 'green') = 2);

-- 2. Sync status: default off, only account managers (with manage) and admins can change it
select t.ok('a new project starts with Sync status off',
  (select not sync_status from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d301'));
:as_ads_c
select t.ok('ads manager cannot switch Sync status on (refused, nothing changes)',
  t.fails($q$update public.project_internal set sync_status = true where project_id = '00000000-0000-4000-8000-00000000d301'$q$, '42501'));
:as_am_mgr
select t.ok('account manager with manage access can switch Sync status on',
  t.changed($q$update public.project_internal set sync_status = true where project_id = '00000000-0000-4000-8000-00000000d301'$q$) = 1);
:as_admin
select t.ok('admin can switch Sync status back off',
  t.changed($q$update public.project_internal set sync_status = false where project_id = '00000000-0000-4000-8000-00000000d301'$q$) = 1);

-- 3. Ads managers can change the client status but cannot close a project for the agency
:as_ads_c
select t.ok('ads manager can move the client status to In Progress (MVP permission)',
  t.changed($q$update public.projects set client_status_id = (select id from public.status_definitions where kind = 'client' and key = 'in_progress')
               where id = '00000000-0000-4000-8000-00000000d301'$q$) = 1);
select t.ok('ads manager cannot set the client status to Complete',
  t.fails($q$update public.projects set client_status_id = (select id from public.status_definitions where kind = 'client' and key = 'complete')
             where id = '00000000-0000-4000-8000-00000000d301'$q$, '42501'));
select t.ok('ads manager can set their own internal status to Complete',
  t.changed($q$update public.project_internal set internal_status_id = (select id from public.status_definitions where kind = 'internal' and key = 'complete')
               where project_id = '00000000-0000-4000-8000-00000000d301'$q$) = 1);
:as_am_mgr
select t.ok('account manager can close the project (client Complete)',
  t.changed($q$update public.projects set client_status_id = (select id from public.status_definitions where kind = 'client' and key = 'complete')
               where id = '00000000-0000-4000-8000-00000000d301'$q$) = 1);

-- 4. Requested by
:as_owner
select t.ok('a blank "requested by" name is refused',
  t.fails($q$update public.projects set requested_by_name = '   ' where id = '00000000-0000-4000-8000-00000000d302'$q$, '23514'));
select t.ok('a real "requested by" name is saved',
  t.changed($q$update public.projects set requested_by_name = 'Dana Whitfield' where id = '00000000-0000-4000-8000-00000000d302'$q$) = 1);

-- 5. Waking scheduled work (5 days before it is due)
update public.project_internal
   set internal_status_id = (select id from public.status_definitions where kind = 'internal' and key = 'scheduled'),
       internal_due_date = (now() at time zone 'America/New_York')::date + 4
 where project_id = '00000000-0000-4000-8000-00000000d301';
update public.project_internal
   set internal_status_id = (select id from public.status_definitions where kind = 'internal' and key = 'scheduled'),
       internal_due_date = (now() at time zone 'America/New_York')::date + 12
 where project_id = '00000000-0000-4000-8000-00000000d302';
create table t.wake_n as select public.wake_scheduled_work(5) as n;
select t.ok('waking: one project 4 days from due wakes, the one 12 days away does not',
  (select n from t.wake_n) >= 1
  and (select s.key from public.project_internal pi join public.status_definitions s on s.id = pi.internal_status_id where pi.project_id = '00000000-0000-4000-8000-00000000d301') = 'in_progress'
  and (select s.key from public.project_internal pi join public.status_definitions s on s.id = pi.internal_status_id where pi.project_id = '00000000-0000-4000-8000-00000000d302') = 'scheduled');
create table t.wake_n2 as select public.wake_scheduled_work(5) as n;
select t.ok('waking again changes nothing for those two (safe to repeat)',
  (select s.key from public.project_internal pi join public.status_definitions s on s.id = pi.internal_status_id where pi.project_id = '00000000-0000-4000-8000-00000000d301') = 'in_progress'
  and (select s.key from public.project_internal pi join public.status_definitions s on s.id = pi.internal_status_id where pi.project_id = '00000000-0000-4000-8000-00000000d302') = 'scheduled');
:as_agency
select t.ok('an agency login cannot run the waking job',
  t.fails($q$select public.wake_scheduled_work(5)$q$, '42501'));

-- 6. Cleanup
:as_owner
delete from public.projects where id in ('00000000-0000-4000-8000-00000000d301', '00000000-0000-4000-8000-00000000d302');
drop table t.wake_n, t.wake_n2;
select t.ok('the v2 test projects are removed again',
  (select count(*) from public.projects where title like 'ZZ v2 %') = 0);

\o
