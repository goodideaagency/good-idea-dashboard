-- Agency project access tests (migration 0031). Runs AFTER roles_checks.sql in the same rolled-back
-- transaction and reuses its fake people and fake agencies/clients:
--   a001 admin   a002 account manager (MANAGE grant, agency A)   a008 agency login (member of agency A)
--   agency A has clients A1 (c001) and A2 (c002); agency B has client B1 (c003).
-- Own fixtures: P201 (agency A, client A1, assigned to a002), P202 (agency B, client B1, no assignee),
-- P203 (agency A, client A2, no assignee, set to Complete), P204 (assigned to an ads manager), P205 (assigned to an admin).
-- Everything this file creates is removed at the end, so later test files see an untouched world.

\o /dev/null

\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'

:as_owner

insert into public.projects (id, agency_id, account_id, title, client_assignee) values
  ('00000000-0000-4000-8000-00000000d201', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Agency Project 201', '00000000-0000-4000-8000-00000000a002'),
  ('00000000-0000-4000-8000-00000000d202', '00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003', 'ZZ Agency Project 202', null),
  ('00000000-0000-4000-8000-00000000d203', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c002', 'ZZ Agency Project 203', null),
  ('00000000-0000-4000-8000-00000000d204', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Agency Project 204', '00000000-0000-4000-8000-00000000a005'),
  ('00000000-0000-4000-8000-00000000d205', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Agency Project 205', '00000000-0000-4000-8000-00000000a001');
update public.projects set client_status_id = (select id from public.status_definitions where kind = 'client' and key = 'complete')
  where id = '00000000-0000-4000-8000-00000000d203';

-- ---------------------------------------------------------------------------------------
-- Anonymous visitors
-- ---------------------------------------------------------------------------------------
:as_anon
select t.ok('anonymous: cannot use the agency project list',
  t.fails($q$select * from public.agency_project_list()$q$, '42501'));

-- ---------------------------------------------------------------------------------------
-- The agency login (member of agency A)
-- ---------------------------------------------------------------------------------------
:as_agency
select t.ok('agency: sees its own four projects and not the other agency''s',
  t.n($q$select 1 from public.agency_project_list() where title like 'ZZ Agency Project%'$q$) = 4
  and t.n($q$select 1 from public.agency_project_list() where title = 'ZZ Agency Project 202'$q$) = 0);
select t.ok('agency: asking for the other agency''s project by id returns nothing',
  t.n($q$select 1 from public.agency_project_list('00000000-0000-4000-8000-00000000d202')$q$) = 0);
select t.ok('agency: asking for its own project by id returns exactly that one',
  t.n($q$select 1 from public.agency_project_list('00000000-0000-4000-8000-00000000d201')$q$) = 1);
select t.ok('agency: a new project starts at the client status Queue (shown as Queue since migration 0034)',
  (select status_key = 'to_do' and status_label = 'Queue' and not status_done
   from public.agency_project_list('00000000-0000-4000-8000-00000000d201')));
select t.ok('agency: sees a completed project as done',
  (select status_key = 'complete' and status_done
   from public.agency_project_list('00000000-0000-4000-8000-00000000d203')));
select t.ok('agency: sees the assigned person''s name and plain job title',
  (select assignee_name = 'Test AM Manage' and assignee_title = 'Account Manager'
   from public.agency_project_list('00000000-0000-4000-8000-00000000d201')));
select t.ok('agency: an ads manager is shown with the plain title Ads Manager, an admin as Good Idea Team',
  (select assignee_name = 'Test Ads Client' and assignee_title = 'Ads Manager'
   from public.agency_project_list('00000000-0000-4000-8000-00000000d204'))
  and (select assignee_name = 'Test Admin' and assignee_title = 'Good Idea Team'
   from public.agency_project_list('00000000-0000-4000-8000-00000000d205')));
-- New projects pick up the agency's account manager (0039), so clear this one first.
:as_owner
update public.projects set client_assignee = null where id = '00000000-0000-4000-8000-00000000d203';
:as_agency
select t.ok('agency: a project with nobody assigned shows no name and no title',
  (select assignee_name is null and assignee_title is null
   from public.agency_project_list('00000000-0000-4000-8000-00000000d203')));
select t.ok('agency: the list carries the client''s name',
  (select account_name is not null and account_name <> ''
   from public.agency_project_list('00000000-0000-4000-8000-00000000d201')));
select t.ok('agency: the list has no internal-side columns at all',
  not exists (select 1 from information_schema.routines r
              join information_schema.parameters p on p.specific_name = r.specific_name
              where r.routine_schema = 'public' and r.routine_name = 'agency_project_list'
                and p.parameter_mode = 'OUT' and p.parameter_name ~ '(internal|note)'));
select t.ok('agency: still cannot change a project directly (reopening goes through the server)',
  t.changed($q$update public.projects set title = 'hacked' where id = '00000000-0000-4000-8000-00000000d201'$q$) <= 0
  and t.changed($q$update public.projects set client_status_id = (select id from public.status_definitions where kind = 'client' and key = 'scoping') where id = '00000000-0000-4000-8000-00000000d203'$q$) <= 0);
select t.ok('agency: cannot create a project directly either',
  t.changed($q$insert into public.projects (agency_id, account_id, title) values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ sneaky')$q$) <= 0);

-- ---------------------------------------------------------------------------------------
-- Staff are not agency members, so this view gives them nothing (they use the team list)
-- ---------------------------------------------------------------------------------------
:as_admin
select t.ok('admin: gets nothing from the agency view (the team list is for staff)',
  t.n($q$select 1 from public.agency_project_list() where title like 'ZZ Agency Project%'$q$) = 0);

-- ---------------------------------------------------------------------------------------
-- Service requests may start without a ClickUp task
-- ---------------------------------------------------------------------------------------
:as_owner
select t.ok('a service request can be saved with no ClickUp task id, more than once',
  t.changed($q$insert into public.service_requests (agency_id, account_id, service_key, base_credit_cost) values
     ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ad-idea', 1),
     ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ad-idea', 1)$q$) = 2);
select t.ok('an old ClickUp task id still cannot be used twice',
  t.changed($q$insert into public.service_requests (agency_id, service_key, base_credit_cost, clickup_task_id) values
     ('00000000-0000-4000-8000-00000000b001', 'ad-idea', 1, 'zz-dup')$q$) = 1
  and t.fails($q$insert into public.service_requests (agency_id, service_key, base_credit_cost, clickup_task_id) values
     ('00000000-0000-4000-8000-00000000b001', 'ad-idea', 1, 'zz-dup')$q$, '23505'));

-- ---------------------------------------------------------------------------------------
-- Cleaning up what this file created
-- ---------------------------------------------------------------------------------------
delete from public.service_requests where service_key = 'ad-idea' and (clickup_task_id is null or clickup_task_id = 'zz-dup');
delete from public.projects where id in ('00000000-0000-4000-8000-00000000d201', '00000000-0000-4000-8000-00000000d202', '00000000-0000-4000-8000-00000000d203',
  '00000000-0000-4000-8000-00000000d204', '00000000-0000-4000-8000-00000000d205');
