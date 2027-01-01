-- Team notifications (migration 0037). Runs AFTER roles_checks.sql in the same rolled-back
-- transaction and reuses its fake people and clients (see recurring_checks.sql for the list).
-- Own fixtures: projects 4xx. Everything is removed at the end.

\o /dev/null

\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'

:as_owner
update public.role_permissions set allowed = false where role = 'ads_manager' and action = 'assign_and_set_due';

-- Who got what on the fake projects. p = project suffix, who = login suffix.
create function t.got(p_who text, p_type text, p_project text default 'd401') returns bigint
language sql stable security definer as $$
  select count(*) from public.notifications
  where user_id = ('00000000-0000-4000-8000-00000000' || p_who)::uuid and team_type = p_type
    and task_id = '00000000-0000-4000-8000-00000000' || p_project
$$;
grant execute on function t.got(text, text, text) to anon, authenticated;

insert into public.projects (id, agency_id, account_id, title, requested_by_name, client_status_id) values
  ('00000000-0000-4000-8000-00000000d401', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Notif', 'Dana Whitfield',
   (select id from public.status_definitions where kind = 'client' and key = 'scoping'));

select t.ok('a new request tells the admin and the managing account manager',
  t.got('a001', 'request') = 1 and t.got('a002', 'request') = 1);
select t.ok('...and nobody else (work-only account manager, ads managers, inactive staff, the agency)',
  t.got('a003', 'request') + t.got('a005', 'request') + t.got('a006', 'request') + t.got('a007', 'request') + t.got('a008', 'request') = 0);
insert into public.projects (id, agency_id, account_id, title, client_status_id, created_at) values
  ('00000000-0000-4000-8000-00000000d491', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Monthly',
   (select id from public.status_definitions where kind = 'client' and key = 'ongoing'), now()),
  ('00000000-0000-4000-8000-00000000d492', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Copied',
   (select id from public.status_definitions where kind = 'client' and key = 'ongoing'), now() - interval '40 days');
select t.ok('a new monthly service tells the same people, by email too',
  t.got('a001', 'request', 'd491') = 1 and t.got('a002', 'request', 'd491') = 1 and t.got('a005', 'request', 'd491') = 0
  and (select count(*) from public.team_email_queue q join public.notifications n on n.id = q.notification_id
       where n.task_id like '%d491' and n.title = 'New service started: ZZ Monthly') >= 2);
select t.ok('a service copied in from ClickUp announces nothing', t.got('a001', 'request', 'd492') = 0);
delete from public.projects where id in ('00000000-0000-4000-8000-00000000d491', '00000000-0000-4000-8000-00000000d492');
delete from public.notifications where task_id in ('00000000-0000-4000-8000-00000000d491', '00000000-0000-4000-8000-00000000d492');
select t.ok('a new project goes to the account manager who manages the agency',
  (select client_assignee from public.projects where id = '00000000-0000-4000-8000-00000000d401') = '00000000-0000-4000-8000-00000000a002');
insert into public.project_notes (project_id, author_user_id, author_name, body) values
  ('00000000-0000-4000-8000-00000000d401', null, 'Intake form', 'Answers');
select t.ok('the intake answers do not announce themselves as an update',
  not exists (select 1 from public.notifications where team_type = 'update' and task_id = '00000000-0000-4000-8000-00000000d401'));
select t.ok('the request names who asked',
  exists (select 1 from public.notifications where team_type = 'request' and title = 'Dana Whitfield requested a new project: ZZ Notif'));

insert into public.project_internal_assignees (project_id, staff_user_id) values
  ('00000000-0000-4000-8000-00000000d401', '00000000-0000-4000-8000-00000000a005');
select t.ok('assigning tells only the person assigned', t.got('a005', 'assigned') = 1 and t.got('a001', 'assigned') = 0);

insert into public.project_comments (id, project_id, author_kind, author_name, body) values
  ('00000000-0000-4000-8000-00000000e401', '00000000-0000-4000-8000-00000000d401', 'agency', 'Jordan Lee', 'Please **swap**' || chr(10) || 'the photo');
select t.ok('an agency comment reaches the owner, the account manager and the admin',
  t.got('a005', 'comment') = 1 and t.got('a002', 'comment') = 1 and t.got('a001', 'comment') = 1
  and t.got('a006', 'comment') + t.got('a008', 'comment') = 0);
select t.ok('...with a one-line plain quote',
  (select bool_and(body = 'Please swap the photo') from public.notifications where source_id = '00000000-0000-4000-8000-00000000e401'));
update public.project_comments set deleted_at = now() where id = '00000000-0000-4000-8000-00000000e401';
select t.ok('deleting the comment removes its text from notifications',
  (select bool_and(body is null) from public.notifications where source_id = '00000000-0000-4000-8000-00000000e401'));

:as_am_mgr
update public.project_internal set internal_status_id = (select id from public.status_definitions where kind = 'internal' and key = 'reviewing')
  where project_id = '00000000-0000-4000-8000-00000000d401';
:as_owner
select t.ok('a status change tells the others, not the person who made it',
  t.got('a005', 'status') = 1 and t.got('a001', 'status') = 1 and t.got('a002', 'status') = 0);

:as_ads_c
update public.project_internal set internal_status_id = (select id from public.status_definitions where kind = 'internal' and key = 'complete')
  where project_id = '00000000-0000-4000-8000-00000000d401';
:as_owner
select t.ok('finished internally tells account managers and admins it is ready to close',
  t.got('a001', 'ready') = 1 and t.got('a002', 'ready') = 1 and t.got('a005', 'ready') = 0);

update public.project_internal set internal_status_id = (select id from public.status_definitions where kind = 'internal' and key = 'scheduled'),
  internal_due_date = (now() at time zone 'America/New_York')::date where project_id = '00000000-0000-4000-8000-00000000d401';
:as_am_mgr
select public.wake_scheduled_work(5);
select public.team_notif_due_today();
select public.team_notif_due_today();
:as_owner
select t.ok('work coming back tells its owner', t.got('a005', 'active') = 1);
select t.ok('due today tells the owner once, however often it is asked', t.got('a005', 'due') = 1 and t.got('a001', 'due') = 0);

:as_ads_c
select t.ok('a team member sees only their own notifications',
  t.n($q$select 1 from public.notifications where user_id <> auth.uid()$q$) = 0);
select t.ok('nobody can make up a notification',
  t.fails($q$select public.team_notif_add(array[auth.uid()], '00000000-0000-4000-8000-00000000d401', 'status', 'x')$q$, '42501'));
:as_agency
select t.ok('agency login: sees no team notifications',
  t.n($q$select 1 from public.notifications where team_type is not null$q$) = 0);
select t.ok('agency login: cannot ask for due-today notifications',
  t.fails($q$select public.team_notif_due_today()$q$, '42501'));

:as_owner
delete from public.notifications where task_id = '00000000-0000-4000-8000-00000000d401';
delete from public.projects where id = '00000000-0000-4000-8000-00000000d401';
drop function t.got(text, text, text);
\o
