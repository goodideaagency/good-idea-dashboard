-- Project tests (migration 0027). Runs AFTER roles_checks.sql in the same rolled-back
-- transaction and reuses its fake people and fake agencies/clients:
--   a001 admin   a002 account manager (MANAGE grant, agency A)   a003 account manager (WORK grant, agency A)
--   a004 ads manager, no grants   a005 ads manager, WORK grant on client A1
--   a007 INACTIVE account manager (grant on agency A)   a008 agency login (owns agency A)
--   agency A has clients A1 (c001) and A2 (c002); agency B has client B1 (c003).
-- New fake projects: P1 (A1), P2 (A2), P3 (B1).
-- The macros :as_admin, :as_am_mgr ... come from roles_checks.sql (psql variables last all session).

\o /dev/null

-- Act as the server itself (no signed-in user): clears any identity left over from earlier tests.
\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'

-- ---------------------------------------------------------------------------------------
-- Fixtures and structure (as the database owner, i.e. a server job with no signed-in user)
-- ---------------------------------------------------------------------------------------
:as_owner

insert into public.projects (id, agency_id, account_id, title) values
  ('00000000-0000-4000-8000-00000000d001', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Project 1'),
  ('00000000-0000-4000-8000-00000000d002', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c002', 'ZZ Project 2'),
  ('00000000-0000-4000-8000-00000000d003', '00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003', 'ZZ Project 3');

select t.ok('statuses were seeded: 6 client and 6 internal (migration 0034 added Scoping, Scheduled and Reviewing)',
  (select count(*) from public.status_definitions where kind = 'client') = 6
  and (select count(*) from public.status_definitions where kind = 'internal') = 6);
select t.ok('a new project starts at client status To Do',
  (select count(*) from public.projects p join public.status_definitions s on s.id = p.client_status_id
   where p.id in ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-00000000d002','00000000-0000-4000-8000-00000000d003')
     and s.kind = 'client' and s.key = 'to_do') = 3);
select t.ok('every new project got its internal side automatically, at internal status To Do',
  (select count(*) from public.project_internal pi join public.status_definitions s on s.id = pi.internal_status_id
   where pi.project_id in ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-00000000d002','00000000-0000-4000-8000-00000000d003')
     and s.kind = 'internal' and s.key = 'to_do') = 3);
select t.ok('a client from a different agency is refused',
  t.fails($q$insert into public.projects (agency_id, account_id, title) values
    ('00000000-0000-4000-8000-00000000b002','00000000-0000-4000-8000-00000000c001','bad')$q$, '23514'));
select t.ok('a client status cannot be an internal status',
  t.fails($q$update public.projects set client_status_id =
    (select id from public.status_definitions where kind = 'internal' and key = 'to_do')
    where id = '00000000-0000-4000-8000-00000000d001'$q$, '23503'));
select t.ok('an internal status cannot be a client status',
  t.fails($q$update public.project_internal set internal_status_id =
    (select id from public.status_definitions where kind = 'client' and key = 'complete')
    where project_id = '00000000-0000-4000-8000-00000000d001'$q$, '23503'));

-- closed_at follows the status; server jobs may change anything.
update public.projects set client_status_id = (select id from public.status_definitions where kind = 'client' and key = 'complete')
  where id = '00000000-0000-4000-8000-00000000d002';
select t.ok('moving a project to a "done" status stamps closed_at',
  (select closed_at is not null from public.projects where id = '00000000-0000-4000-8000-00000000d002'));
update public.projects set client_status_id = (select id from public.status_definitions where kind = 'client' and key = 'in_progress')
  where id = '00000000-0000-4000-8000-00000000d002';
select t.ok('moving it back out of "done" clears closed_at',
  (select closed_at is null from public.projects where id = '00000000-0000-4000-8000-00000000d002'));

-- Staff fixtures for the screens: account manager (a002) is the client-facing assignee on P1,
-- the ads manager with no grants (a004) is the client-facing assignee on P2.
update public.projects set client_assignee = '00000000-0000-4000-8000-00000000a002' where id = '00000000-0000-4000-8000-00000000d001';
update public.projects set client_assignee = '00000000-0000-4000-8000-00000000a004' where id = '00000000-0000-4000-8000-00000000d002';

-- ---------------------------------------------------------------------------------------
-- Anonymous visitors
-- ---------------------------------------------------------------------------------------
:as_anon
select t.ok('anonymous: cannot read projects',          t.n('select 1 from public.projects') = -1);
select t.ok('anonymous: cannot read the internal side', t.n('select 1 from public.project_internal') = -1);
select t.ok('anonymous: cannot use the team project list', t.fails('select * from public.team_project_list()', '42501'));
select t.ok('anonymous: cannot read statuses',          t.n('select 1 from public.status_definitions') = -1);

-- ---------------------------------------------------------------------------------------
-- Agency login: sees its own agency's projects, and NEVER the internal side
-- ---------------------------------------------------------------------------------------
:as_agency
select t.ok('agency login: sees its two projects (P1, P2) and not the other agency''s (P3)',
  t.n($q$select 1 from public.projects where id in ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-00000000d002')$q$) = 2
  and t.n($q$select 1 from public.projects where id = '00000000-0000-4000-8000-00000000d003'$q$) = 0);
select t.ok('agency login: sees NO internal side at all',  t.n('select 1 from public.project_internal') = 0);
select t.ok('agency login: sees no internal assignees',    t.n('select 1 from public.project_internal_assignees') = 0);
select t.ok('agency login: the team project list is empty', t.n('select 1 from public.team_project_list()') = 0);
select t.ok('agency login: sees the 6 client statuses but none of the internal ones',
  t.n($q$select 1 from public.status_definitions where kind = 'client'$q$) = 6
  and t.n($q$select 1 from public.status_definitions where kind = 'internal'$q$) = 0);
select t.ok('agency login: cannot create a project',
  t.fails($q$insert into public.projects (agency_id, account_id, title) values
    ('00000000-0000-4000-8000-00000000b001','00000000-0000-4000-8000-00000000c001','mine')$q$, '42501'));
select t.ok('agency login: cannot change a project',
  t.changed($q$update public.projects set title = 'hacked' where id = '00000000-0000-4000-8000-00000000d001'$q$) = 0);
select t.ok('agency login: cannot delete a project',
  t.changed($q$delete from public.projects where id = '00000000-0000-4000-8000-00000000d001'$q$) = 0);
select t.ok('agency login: cannot change the internal side',
  t.changed($q$update public.project_internal set internal_due_date = current_date$q$) = 0);
select t.ok('agency login: sees only a name and job title for its assigned person, never an id',
  (select count(*) from public.project_assignee_label('00000000-0000-4000-8000-00000000d001')) = 1
  and (select role_title from public.project_assignee_label('00000000-0000-4000-8000-00000000d001')) = 'Account Manager'
  and (select count(*) from public.project_assignee_label('00000000-0000-4000-8000-00000000d003')) = 0);
select t.ok('agency login: the staff directory is empty for them', t.n('select 1 from public.team_staff_directory()') = 0);

-- ---------------------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------------------
:as_admin
select t.ok('admin: sees all three projects and all three internal sides',
  t.n($q$select 1 from public.projects where id::text like '00000000-0000-4000-8000-00000000d00%'$q$) = 3
  and t.n($q$select 1 from public.project_internal where project_id::text like '00000000-0000-4000-8000-00000000d00%'$q$) = 3);
select t.ok('admin: the team project list has them with agency and client names',
  t.n($q$select 1 from public.team_project_list() where id::text like '00000000-0000-4000-8000-00000000d00%' and agency_name is not null and account_name is not null$q$) = 3);
select t.ok('admin: can create a project in any client',
  t.changed($q$insert into public.projects (id, agency_id, account_id, title) values
    ('00000000-0000-4000-8000-00000000d0aa','00000000-0000-4000-8000-00000000b002','00000000-0000-4000-8000-00000000c003','ZZ Admin Project')$q$) = 1);
select t.ok('admin: can delete a project (and only admins can)',
  t.changed($q$delete from public.projects where id = '00000000-0000-4000-8000-00000000d0aa'$q$) = 1);
select t.ok('admin: sees the active staff in the directory, and not the inactive one',
  t.n('select 1 from public.team_staff_directory()') >= 6
  and t.n($q$select 1 from public.team_staff_directory() where user_id = '00000000-0000-4000-8000-00000000a007'$q$) = 0);

-- ---------------------------------------------------------------------------------------
-- Account manager with a MANAGE grant on agency A (and client-facing assignee on P1)
-- ---------------------------------------------------------------------------------------
:as_am_mgr
select t.ok('account manager (manage): sees P1 and P2 but not P3',
  t.n($q$select 1 from public.projects where id in ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-00000000d002')$q$) = 2
  and t.n($q$select 1 from public.projects where id = '00000000-0000-4000-8000-00000000d003'$q$) = 0);
select t.ok('account manager (manage): the team list shows exactly those two',
  t.n($q$select 1 from public.team_project_list() where id::text like '00000000-0000-4000-8000-00000000d00%'$q$) = 2);
select t.ok('account manager (manage): can see the internal side of their projects',
  t.n($q$select 1 from public.project_internal where project_id in ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-00000000d002')$q$) = 2);
select t.ok('account manager (manage): can change the client status and due date',
  t.changed($q$update public.projects set client_status_id = (select id from public.status_definitions where kind='client' and key='in_progress'),
    client_due_date = current_date + 7 where id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('account manager (manage): can change the title',
  t.changed($q$update public.projects set title = 'ZZ Project 1 (renamed)' where id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('account manager (manage): can switch comments-as-assignee on',
  t.changed($q$update public.projects set comments_as_assignee = true where id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('account manager (manage): can set the internal due date and status',
  t.changed($q$update public.project_internal set internal_due_date = current_date + 3,
    internal_status_id = (select id from public.status_definitions where kind='internal' and key='in_progress')
    where project_id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('account manager (manage): can assign someone to the internal work, and remove them',
  t.changed($q$insert into public.project_internal_assignees (project_id, staff_user_id) values
    ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-00000000a004')$q$) = 1
  and t.changed($q$delete from public.project_internal_assignees where project_id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('account manager (manage): can create a project in their own agency',
  t.changed($q$insert into public.projects (id, agency_id, account_id, title) values
    ('00000000-0000-4000-8000-00000000d0ab','00000000-0000-4000-8000-00000000b001','00000000-0000-4000-8000-00000000c001','ZZ AM Project')$q$) = 1);
select t.ok('account manager (manage): cannot create a project in another agency',
  t.fails($q$insert into public.projects (agency_id, account_id, title) values
    ('00000000-0000-4000-8000-00000000b002','00000000-0000-4000-8000-00000000c003','nope')$q$, '42501'));
select t.ok('account manager (manage): cannot delete projects',
  t.changed($q$delete from public.projects where id = '00000000-0000-4000-8000-00000000d0ab'$q$) = 0);
select t.ok('account manager: cannot move a project to another client',
  t.fails($q$update public.projects set agency_id = '00000000-0000-4000-8000-00000000b002',
    account_id = '00000000-0000-4000-8000-00000000c003' where id = '00000000-0000-4000-8000-00000000d001'$q$, '42501'));
select t.ok('account manager: can read the staff directory', t.n('select 1 from public.team_staff_directory()') >= 6);

-- ---------------------------------------------------------------------------------------
-- Account manager with only a WORK grant
-- ---------------------------------------------------------------------------------------
:as_am_work
select t.ok('account manager (work): can change client status',
  t.changed($q$update public.projects set client_status_id = (select id from public.status_definitions where kind='client' and key='reviewing')
    where id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('account manager (work): cannot change the title (needs manage access)',
  t.fails($q$update public.projects set title = 'x' where id = '00000000-0000-4000-8000-00000000d001'$q$, '42501'));
select t.ok('account manager (work): cannot set the internal due date (needs manage access)',
  t.fails($q$update public.project_internal set internal_due_date = current_date where project_id = '00000000-0000-4000-8000-00000000d001'$q$, '42501'));
select t.ok('account manager (work): cannot assign people',
  t.fails($q$insert into public.project_internal_assignees (project_id, staff_user_id) values
    ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-00000000a004')$q$, '42501'));
select t.ok('account manager (work): can still do the task work (internal status)',
  t.changed($q$update public.project_internal set internal_status_id = (select id from public.status_definitions where kind='internal' and key='in_progress')
    where project_id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('account manager (work): can switch comments-as-assignee (an account manager setting)',
  t.changed($q$update public.projects set comments_as_assignee = false where id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);

-- ---------------------------------------------------------------------------------------
-- Ads manager with no grants: sees only what they are assigned to
-- ---------------------------------------------------------------------------------------
:as_ads_0
select t.ok('ads manager: is the client-facing assignee on P2, so sees P2 only (not P1 or P3)',
  t.n($q$select 1 from public.projects where id::text like '00000000-0000-4000-8000-00000000d00%'$q$) = 1
  and t.n($q$select 1 from public.projects where id = '00000000-0000-4000-8000-00000000d002'$q$) = 1);

:as_owner
insert into public.project_internal_assignees (project_id, staff_user_id)
  values ('00000000-0000-4000-8000-00000000d001', '00000000-0000-4000-8000-00000000a004')
  on conflict do nothing;
:as_ads_0
select t.ok('ads manager: assigned to the internal work on P1, so now sees P1 and P2, still not P3',
  t.n($q$select 1 from public.projects where id::text like '00000000-0000-4000-8000-00000000d00%'$q$) = 2
  and t.n($q$select 1 from public.projects where id = '00000000-0000-4000-8000-00000000d003'$q$) = 0);
select t.ok('ads manager: can see the internal side and the assignees of what they are assigned to',
  t.n($q$select 1 from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d001'$q$) = 1
  and t.n($q$select 1 from public.project_internal_assignees where project_id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('ads manager: can change the internal status',
  t.changed($q$update public.project_internal set internal_status_id = (select id from public.status_definitions where kind='internal' and key='complete')
    where project_id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('ads manager: can change the client status (MVP setting), but not to Complete (migration 0034)',
  t.changed($q$update public.projects set client_status_id = (select id from public.status_definitions where kind='client' and key='reviewing')
    where id = '00000000-0000-4000-8000-00000000d001'$q$) = 1
  and t.fails($q$update public.projects set client_status_id = (select id from public.status_definitions where kind='client' and key='complete')
    where id = '00000000-0000-4000-8000-00000000d001'$q$, '42501'));
-- An account manager closes the project for the agency (an ads manager cannot), then the ads manager
-- carries on as before for the checks that follow.
:as_am_mgr
select t.ok('account manager: can close the project (client Complete)',
  t.changed($q$update public.projects set client_status_id = (select id from public.status_definitions where kind='client' and key='complete')
    where id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('account manager: closing it stamped closed_at on the project',
  (select closed_at is not null from public.projects where id = '00000000-0000-4000-8000-00000000d001'));
:as_ads_0
select t.ok('ads manager: cannot set the internal due date',
  t.fails($q$update public.project_internal set internal_due_date = current_date where project_id = '00000000-0000-4000-8000-00000000d001'$q$, '42501'));
select t.ok('ads manager: cannot change the title or the cost',
  t.fails($q$update public.projects set title = 'x' where id = '00000000-0000-4000-8000-00000000d001'$q$, '42501')
  and t.fails($q$update public.projects set credit_cost = 5 where id = '00000000-0000-4000-8000-00000000d001'$q$, '42501'));
select t.ok('ads manager: cannot reassign the client-facing person',
  t.fails($q$update public.projects set client_assignee = null where id = '00000000-0000-4000-8000-00000000d001'$q$, '42501'));
select t.ok('ads manager: cannot switch comments-as-assignee',
  t.fails($q$update public.projects set comments_as_assignee = true where id = '00000000-0000-4000-8000-00000000d001'$q$, '42501'));
select t.ok('ads manager: cannot assign other people or remove assignees',
  t.fails($q$insert into public.project_internal_assignees (project_id, staff_user_id) values
    ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-00000000a005')$q$, '42501')
  and t.changed($q$delete from public.project_internal_assignees$q$) = 0);
select t.ok('ads manager: cannot create or delete projects',
  t.fails($q$insert into public.projects (agency_id, account_id, title) values
    ('00000000-0000-4000-8000-00000000b001','00000000-0000-4000-8000-00000000c001','x')$q$, '42501')
  and t.changed($q$delete from public.projects$q$) = 0);

-- ---------------------------------------------------------------------------------------
-- Ads manager with a grant on ONE client (A1): sees that client's project only
-- ---------------------------------------------------------------------------------------
:as_ads_c
select t.ok('ads manager (one client): sees P1 (client A1) but not P2 (client A2) or P3',
  t.n($q$select 1 from public.projects where id::text like '00000000-0000-4000-8000-00000000d00%'$q$) = 1
  and t.n($q$select 1 from public.projects where id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
select t.ok('ads manager (one client): can see the internal side of P1 only',
  t.n($q$select 1 from public.project_internal where project_id::text like '00000000-0000-4000-8000-00000000d00%'$q$) = 1);

-- ---------------------------------------------------------------------------------------
-- Inactive staff
-- ---------------------------------------------------------------------------------------
:as_inactive
select t.ok('inactive staff: see no projects, internal sides, or team list',
  t.n($q$select 1 from public.projects where id::text like '00000000-0000-4000-8000-00000000d00%'$q$) = 0
  and t.n('select 1 from public.project_internal') = 0
  and t.n('select 1 from public.team_project_list()') = 0);

-- ---------------------------------------------------------------------------------------
-- Permissions are settings: the project rules follow the same table
-- ---------------------------------------------------------------------------------------
:as_admin
select t.ok('admin: stops ads managers changing the client status (one setting)',
  t.changed($q$update public.role_permissions set allowed = false where role = 'ads_manager' and action = 'edit_client_status'$q$) = 1);
:as_ads_0
select t.ok('after that one change, the ads manager cannot change the client status of a project',
  t.fails($q$update public.projects set client_status_id = (select id from public.status_definitions where kind='client' and key='in_progress')
    where id = '00000000-0000-4000-8000-00000000d001'$q$, '42501'));
select t.ok('...but can still do the internal task work',
  t.changed($q$update public.project_internal set internal_status_id = (select id from public.status_definitions where kind='internal' and key='in_progress')
    where project_id = '00000000-0000-4000-8000-00000000d001'$q$) = 1);
:as_admin
select t.ok('admin: puts it back',
  t.changed($q$update public.role_permissions set allowed = true where role = 'ads_manager' and action = 'edit_client_status'$q$) = 1);

select t.ok('admin: stops ads managers viewing the internal side (one setting)',
  t.changed($q$update public.role_permissions set allowed = false where role = 'ads_manager' and action = 'view_internal'$q$) = 1);
:as_ads_0
select t.ok('after that, the ads manager sees no internal rows, and the team list hides the internal columns',
  t.n('select 1 from public.project_internal') = 0
  and (select count(*) from public.team_project_list() where internal_status_key is not null) = 0
  and (select count(*) from public.team_project_list()) >= 2);
:as_admin
select t.ok('admin: puts that back too',
  t.changed($q$update public.role_permissions set allowed = true where role = 'ads_manager' and action = 'view_internal'$q$) = 1);

-- ---------------------------------------------------------------------------------------
-- Clean-up behaviour (as the database owner)
-- ---------------------------------------------------------------------------------------
:as_owner
insert into public.staff_grants (staff_user_id, project_id, level)
  values ('00000000-0000-4000-8000-00000000a005', '00000000-0000-4000-8000-00000000d003', 'work');
:as_ads_c
select t.ok('a grant on a single project gives access to that project',
  t.n($q$select 1 from public.projects where id = '00000000-0000-4000-8000-00000000d003'$q$) = 1);
:as_owner
select t.ok('updated_at moves forward when a project changes',
  (select updated_at > created_at from public.projects where id = '00000000-0000-4000-8000-00000000d001'));
delete from public.projects where id = '00000000-0000-4000-8000-00000000d003';
select t.ok('deleting a project also removes its internal side and its project grant',
  not exists (select 1 from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d003')
  and not exists (select 1 from public.staff_grants where project_id = '00000000-0000-4000-8000-00000000d003'));
delete from public.projects where id = '00000000-0000-4000-8000-00000000d001';
select t.ok('deleting a project also removes its internal assignees',
  not exists (select 1 from public.project_internal_assignees where project_id = '00000000-0000-4000-8000-00000000d001'));
