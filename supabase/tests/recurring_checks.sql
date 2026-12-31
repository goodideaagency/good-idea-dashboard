-- Recurring work, checklist and audit-task tests (migration 0030). Runs AFTER roles_checks.sql
-- and the other test files in the same rolled-back transaction and reuses the fake people and
-- fake agencies/clients from roles_checks.sql:
--   a001 admin   a002 account manager (MANAGE grant, agency A)   a003 account manager (WORK grant, agency A)
--   a004 ads manager, no grants   a005 ads manager, WORK grant on client A1 (c001)
--   a006 ads manager, MANAGE grant on client A1   a007 INACTIVE account manager (grant on agency A)
--   a008 agency login (member of agency A)
--   agency A has clients A1 (c001) and A2 (c002); agency B has client B1 (c003).
-- Own fixtures: projects 2xx. Everything this file creates is removed at the end.

\o /dev/null

\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'

:as_owner

-- An earlier test file turns "ads managers may assign" on to prove the setting works and leaves it on.
-- Put the permissions back to what ships (ads managers cannot assign or set due dates) for these tests.
update public.role_permissions set allowed = false where role = 'ads_manager' and action = 'assign_and_set_due';

-- Today in the business's time zone, the same way the migration computes it.
create function t.today() returns date language sql stable as $$ select (now() at time zone 'America/New_York')::date $$;
grant execute on function t.today() to anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 1. Schedule math (pure)
-- ---------------------------------------------------------------------------------------
select t.ok('weekly: the next date is 7 days after the anchor',
  public.schedule_next_after('weekly', null, date '2026-01-05', date '2026-01-05') = date '2026-01-12');
select t.ok('weekly: a date between two scheduled dates rounds up to the next one',
  public.schedule_next_after('weekly', null, date '2026-01-05', date '2026-01-11') = date '2026-01-12');
select t.ok('weekly: on a scheduled date the next is a week later',
  public.schedule_next_after('weekly', null, date '2026-01-05', date '2026-01-12') = date '2026-01-19');
select t.ok('a date before the anchor returns the anchor',
  public.schedule_next_after('weekly', null, date '2026-01-05', date '2025-12-01') = date '2026-01-05');
select t.ok('every 10 days: from the anchor, from just before a date, and from a date',
  public.schedule_next_after('every_n_days', 10, date '2026-01-01', date '2026-01-01') = date '2026-01-12'
  and public.schedule_next_after('every_n_days', 10, date '2026-01-01', date '2026-01-10') = date '2026-01-12'
  and public.schedule_next_after('every_n_days', 10, date '2026-01-01', date '2026-01-12') = date '2026-01-21');
select t.ok('monthly on the 31st falls on the last day of shorter months, and returns to the 31st',
  public.schedule_next_after('monthly', null, date '2026-01-31', date '2026-01-31') = date '2026-03-02'
  and public.schedule_next_after('monthly', null, date '2026-01-31', date '2026-03-02') = date '2026-03-31'
  and public.schedule_next_after('monthly', null, date '2026-01-31', date '2026-03-30') = date '2026-03-31'
  and public.schedule_next_after('monthly', null, date '2026-01-31', date '2026-03-31') = date '2026-04-30');
select t.ok('monthly in a leap year lands on Feb 29',
  public.schedule_next_after('monthly', null, date '2028-01-31', date '2028-01-31') = date '2028-02-29');
select t.ok('monthly rolls over the year and keeps the day',
  public.schedule_next_after('monthly', null, date '2026-03-15', date '2026-12-15') = date '2027-01-15'
  and public.schedule_next_after('monthly', null, date '2026-03-15', date '2026-03-15') = date '2026-04-15'
  and public.schedule_next_after('monthly', null, date '2026-01-15', date '2026-01-20') = date '2026-02-16');
select t.ok('first_scheduled_on_or_after keeps a scheduled date and rounds up otherwise',
  public.first_scheduled_on_or_after('weekly', null, date '2026-01-05', date '2026-01-12') = date '2026-01-12'
  and public.first_scheduled_on_or_after('weekly', null, date '2026-01-05', date '2026-01-13') = date '2026-01-19');
select t.ok('an unknown repeat kind is refused', t.fails($q$select public.schedule_next_after('yearly', null, date '2026-01-01', date '2026-01-01')$q$, '22023'));
select t.ok('every 0 days is refused', t.fails($q$select public.schedule_next_after('every_n_days', 0, date '2026-01-01', date '2026-01-02')$q$, '22023'));
select t.ok('a missing date gives no date, not an error', public.schedule_next_after('weekly', null, null, date '2026-01-02') is null);
select t.ok('weekly, every day of a year: always the next date, on a 7-day step from the anchor',
  (select bool_and(r > d and r - d <= 7 and (r - date '2026-01-05') % 7 = 0)
   from (select d::date as d, public.schedule_next_after('weekly', null, date '2026-01-05', d::date) as r
         from generate_series(date '2026-01-05', date '2026-12-31', interval '1 day') d) x));
select t.ok('monthly on the 31st, every day for three years: always after, within 31 days, on the right day',
  (select bool_and(r > d and r - d <= 33 and extract(isodow from r) < 6
                   and exists (select 1 from generate_series(0, 2) k
                               where (r - k) = (date_trunc('month', r - k) + interval '1 month - 1 day')::date
                                 and public.schedule_off_weekend(r - k) = r))
   from (select d::date as d, public.schedule_next_after('monthly', null, date '2026-01-31', d::date) as r
         from generate_series(date '2026-01-31', date '2028-12-31', interval '1 day') d) x));

select t.ok('a weekend date lands on the Monday, and the next one is back on its own day',
  public.schedule_next_after('monthly', null, date '2026-12-30', date '2026-12-30') = date '2027-02-01'
  and public.schedule_next_after('monthly', null, date '2026-12-30', date '2027-03-01') = date '2027-03-30');
select t.ok('on or after a Sunday, Saturday''s work is the Monday',
  public.first_scheduled_on_or_after('weekly', null, date '2027-01-02', date '2027-01-10') = date '2027-01-11');
select t.ok('every day of a year, nothing repeating lands on a weekend',
  (select bool_and(extract(isodow from public.schedule_next_after('every_n_days', 1, date '2027-01-01', d::date)) < 6)
   from generate_series(date '2027-01-01', date '2027-12-31', interval '1 day') d));

-- ---------------------------------------------------------------------------------------
-- 2. Templates: only an admin writes them (decision D3); staff read; agencies get nothing
-- ---------------------------------------------------------------------------------------
insert into public.work_templates (id, kind, name) values
  ('00000000-0000-4000-8000-00000000e001', 'work', 'ZZ weekly'), ('00000000-0000-4000-8000-00000000e002', 'audit', 'Monthly audit'), ('00000000-0000-4000-8000-00000000e003', 'work', 'ZZ other');
:as_am_mgr
select t.ok('account manager: cannot create a template (recurrence settings are admin only)',
  t.fails($q$insert into public.service_work_templates (service_key, kind, cadence_kind, template_id) values ('zz_blocked', 'work', 'weekly', '00000000-0000-4000-8000-00000000e001')$q$, '42501'));
:as_ads_c
select t.ok('ads manager: cannot create a template',
  t.fails($q$insert into public.service_work_templates (service_key, kind, cadence_kind, template_id) values ('zz_blocked', 'work', 'weekly', '00000000-0000-4000-8000-00000000e001')$q$, '42501'));
:as_agency
select t.ok('agency login: cannot create a template',
  t.fails($q$insert into public.service_work_templates (service_key, kind, cadence_kind, template_id) values ('zz_blocked', 'work', 'weekly', '00000000-0000-4000-8000-00000000e001')$q$, '42501'));
:as_anon
select t.ok('signed out: cannot read templates', t.n($q$select 1 from public.service_work_templates$q$) = -1);

:as_admin
select t.ok('admin: monthly with an interval is refused',
  t.fails($q$insert into public.service_work_templates (service_key, kind, cadence_kind, interval_days, template_id) values ('zz_bad', 'work', 'monthly', 5, '00000000-0000-4000-8000-00000000e001')$q$, '23514'));
select t.ok('admin: every N days without N is refused',
  t.fails($q$insert into public.service_work_templates (service_key, kind, cadence_kind, template_id) values ('zz_bad', 'work', 'every_n_days', '00000000-0000-4000-8000-00000000e001')$q$, '23514'));
select t.ok('admin: an unknown cadence is refused',
  t.fails($q$insert into public.service_work_templates (service_key, kind, cadence_kind, template_id) values ('zz_bad', 'work', 'daily', '00000000-0000-4000-8000-00000000e001')$q$, '23514'));
insert into public.service_work_templates (service_key, kind, cadence_kind, interval_days, template_id, active) values
  ('zz_managed', 'work',  'weekly',  null, '00000000-0000-4000-8000-00000000e001', true),
  ('zz_managed', 'audit', 'monthly', null, '00000000-0000-4000-8000-00000000e002', true),
  ('zz_other',   'work',  'weekly',  null, '00000000-0000-4000-8000-00000000e003', false);
insert into public.work_template_items (template_id, position, body) values
  ('00000000-0000-4000-8000-00000000e001', 1, 'Check spend'),
  ('00000000-0000-4000-8000-00000000e001', 2, 'Review search terms'),
  ('00000000-0000-4000-8000-00000000e001', 3, 'Update the client'),
  ('00000000-0000-4000-8000-00000000e002', 1, 'Audit conversions'),
  ('00000000-0000-4000-8000-00000000e002', 2, 'Audit budget pacing'),
  ('00000000-0000-4000-8000-00000000e003', 1, 'Should never appear');
select t.ok('admin: created three templates with their checklist items', (select count(*) from public.service_work_templates where service_key like 'zz\_%') = 3);
:as_ads_0
select t.ok('ads manager: can read templates', t.n($q$select 1 from public.service_work_templates where service_key = 'zz_managed'$q$) = 2);
:as_agency
select t.ok('agency login: sees no templates', t.n($q$select 1 from public.service_work_templates$q$) = 0
  and t.n($q$select 1 from public.service_template_items$q$) = 0
  and t.n($q$select 1 from public.work_templates$q$) = 0 and t.n($q$select 1 from public.work_template_items$q$) = 0);
:as_am_mgr
select t.ok('account manager: cannot change a template item',
  t.changed($q$update public.work_template_items set body = 'x' where template_id = '00000000-0000-4000-8000-00000000e001'$q$) = 0);
select t.ok('account manager: cannot delete a template',
  t.changed($q$delete from public.service_work_templates where service_key = 'zz_managed'$q$) = 0);

-- ---------------------------------------------------------------------------------------
-- 3. New projects pick up their service's template (decision D5b)
-- ---------------------------------------------------------------------------------------
:as_owner
insert into public.projects (id, agency_id, account_id, title, service_key) values
  ('00000000-0000-4000-8000-00000000d201', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Rec 201', 'zz_managed'),
  ('00000000-0000-4000-8000-00000000d202', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Rec 202', 'zz_managed'),
  ('00000000-0000-4000-8000-00000000d203', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c002', 'ZZ Rec 203', null),
  ('00000000-0000-4000-8000-00000000d204', '00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003', 'ZZ Rec 204', 'zz_managed'),
  ('00000000-0000-4000-8000-00000000d205', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c002', 'ZZ Rec 205', 'zz_other'),
  ('00000000-0000-4000-8000-00000000d206', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Rec 206', null),
  ('00000000-0000-4000-8000-00000000d207', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Rec 207', null),
  ('00000000-0000-4000-8000-00000000d208', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Rec 208', null),
  ('00000000-0000-4000-8000-00000000d209', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Rec 209', null);

select t.ok('a new project of a templated service repeats weekly from today, first due a week out',
  (select r.cadence_kind = 'weekly' and r.anchor_date = t.today() and pi.internal_due_date = public.schedule_off_weekend(t.today() + 7)
   from public.work_recurrence r join public.project_internal pi on pi.project_id = r.project_id
   where r.project_id = '00000000-0000-4000-8000-00000000d201'));
select t.ok('...and starts with the template checklist, in order, nothing ticked',
  (select string_agg(body, '|' order by position) = 'Check spend|Review search terms|Update the client' and not bool_or(done)
   from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d201'));
select t.ok('a second project of the same service for the same client also repeats',
  exists (select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d202'));
select t.ok('a project with no service does not repeat and has no checklist',
  not exists (select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d203')
  and not exists (select 1 from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d203'));
select t.ok('an INACTIVE template is ignored',
  not exists (select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d205')
  and not exists (select 1 from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d205'));
select t.ok('exactly ONE audit task per managed service per client (two projects, one task)',
  (select count(*) from public.internal_tasks where account_id = '00000000-0000-4000-8000-00000000c001' and origin = 'audit' and origin_service_key = 'zz_managed') = 1);
select t.ok('the audit task is account-manager-only, monthly, titled from the template, with its checklist',
  (select tk.audience = 'account_manager_up' and tk.title = 'Monthly audit' and tk.agency_id = '00000000-0000-4000-8000-00000000b001'
          and r.cadence_kind = 'monthly' and r.anchor_date = t.today()
          and tk.due_date = public.schedule_next_after('monthly', null, t.today(), t.today())
          and (select string_agg(body, '|' order by position) from public.checklist_items where task_id = tk.id) = 'Audit conversions|Audit budget pacing'
   from public.internal_tasks tk join public.work_recurrence r on r.task_id = tk.id
   where tk.account_id = '00000000-0000-4000-8000-00000000c001' and tk.origin = 'audit'));
select t.ok('a new audit starts Scheduled (0036)',
  (select bool_and(sd.key = 'scheduled') from public.internal_tasks tk join public.status_definitions sd on sd.id = tk.status_id
   where tk.origin = 'audit' and tk.origin_service_key = 'zz_managed'));
select t.ok('another agency''s client gets its own audit task',
  (select count(*) from public.internal_tasks where origin = 'audit' and origin_service_key = 'zz_managed') = 2);

-- Only the audit tasks of the fake test clients. Staging also holds real seeded audit tasks, which these
-- tests must never touch or count.
create table t.task_ids as select account_id, id from public.internal_tasks
  where origin = 'audit'
    and account_id in ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000c003');
grant select on t.task_ids to anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 4. Who can see the audit task (account-manager-only)
-- ---------------------------------------------------------------------------------------
:as_admin
select t.ok('admin: sees both audit tasks', t.n($q$select 1 from public.internal_tasks where origin = 'audit' and origin_service_key = 'zz_managed'$q$) = 2);
:as_am_mgr
select t.ok('account manager (manage): sees the audit task for their agency''s client',
  t.n($q$select 1 from public.internal_tasks where id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001')$q$) = 1);
select t.ok('...but not another agency''s audit task',
  t.n($q$select 1 from public.internal_tasks where id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c003')$q$) = 0);
:as_am_work
select t.ok('account manager (work grant): sees the audit task',
  t.n($q$select 1 from public.internal_tasks where id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001')$q$) = 1);
:as_ads_c
select t.ok('ads manager WITH access to that client: still cannot see the audit task (account-manager-only)',
  t.n($q$select 1 from public.internal_tasks where origin = 'audit'$q$) = 0);
:as_ads_m
select t.ok('ads manager with MANAGE access to the client: still cannot see it',
  t.n($q$select 1 from public.internal_tasks where origin = 'audit'$q$) = 0);
:as_ads_0
select t.ok('ads manager with no access: sees no tasks', t.n($q$select 1 from public.internal_tasks$q$) = 0);
:as_inactive
select t.ok('inactive account manager: sees nothing', t.n($q$select 1 from public.internal_tasks$q$) = 0);
:as_agency
select t.ok('agency login: sees no internal tasks, ever', t.n($q$select 1 from public.internal_tasks$q$) = 0);

-- 0035: the project's account manager sees its audit without access to the whole client.
:as_owner
update public.projects set client_assignee = '00000000-0000-4000-8000-00000000a002' where id = '00000000-0000-4000-8000-00000000d204';
:as_am_mgr
select t.ok('account manager named on the project: sees its audit and checklist without client access',
  t.n($q$select 1 from public.internal_tasks where id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c003')$q$) = 1
  and t.n($q$select 1 from public.checklist_items where task_id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c003')$q$) = 2);
:as_owner
update public.projects set client_assignee = '00000000-0000-4000-8000-00000000a005' where id = '00000000-0000-4000-8000-00000000d204';
:as_ads_c
select t.ok('ads manager named on the project: still cannot see its audit',
  t.n($q$select 1 from public.internal_tasks where origin = 'audit'$q$) = 0);
:as_owner
update public.projects set client_assignee = null where id = '00000000-0000-4000-8000-00000000d204';
:as_anon
select t.ok('signed out: no access to internal tasks', t.n($q$select 1 from public.internal_tasks$q$) = -1);

-- Being assigned the task does not get an ads manager around the audience rule.
:as_owner
update public.internal_tasks set assignee_user_id = '00000000-0000-4000-8000-00000000a005'
  where id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001');
:as_ads_c
select t.ok('assigning an audit task to an ads manager does not let them see it', t.n($q$select 1 from public.internal_tasks where origin = 'audit'$q$) = 0);
:as_owner
update public.internal_tasks set assignee_user_id = null where origin = 'audit';

-- ---------------------------------------------------------------------------------------
-- 5. Manual tasks: who can create and edit what
-- ---------------------------------------------------------------------------------------
:as_am_mgr
select t.ok('account manager (manage): can create an all-staff task for their client',
  t.changed($q$insert into public.internal_tasks (id, agency_id, account_id, title, audience, status_id)
    values ('00000000-0000-4000-8000-00000000e201', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'Weekly sync notes', 'all_staff',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$) = 1);
select t.ok('...and it is recorded as theirs',
  (select created_by = '00000000-0000-4000-8000-00000000a002' and origin = 'manual' from public.internal_tasks where id = '00000000-0000-4000-8000-00000000e201'));
select t.ok('account manager: cannot create an audit task by hand',
  t.fails($q$insert into public.internal_tasks (agency_id, account_id, title, origin, origin_service_key, status_id)
    values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c002', 'x', 'audit', 'zz_x',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$, '42501'));
select t.ok('account manager: cannot create a task for another agency''s client',
  t.fails($q$insert into public.internal_tasks (agency_id, account_id, title, status_id)
    values ('00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003', 'x',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$, '42501'));
select t.ok('account manager: cannot create a task with a blank title',
  t.fails($q$insert into public.internal_tasks (agency_id, account_id, title, status_id)
    values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', '   ',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$, '23514'));
:as_am_work
select t.ok('account manager (work grant only): cannot create a task',
  t.fails($q$insert into public.internal_tasks (agency_id, account_id, title, status_id)
    values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'x',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$, '42501'));
:as_ads_m
select t.ok('ads manager, even with manage access: cannot create a task by default (no assign-and-set-due permission)',
  t.fails($q$insert into public.internal_tasks (agency_id, account_id, title, status_id)
    values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'x',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$, '42501'));
:as_admin
select t.ok('admin: turns on "ads managers may assign" (a settings change)',
  t.changed($q$update public.role_permissions set allowed = true where role = 'ads_manager' and action = 'assign_and_set_due'$q$) = 1);
:as_ads_m
select t.ok('with that setting on, the ads manager holding a MANAGE grant can create a task for that client',
  t.changed($q$insert into public.internal_tasks (id, agency_id, account_id, title, status_id)
    values ('00000000-0000-4000-8000-00000000e203', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'By ads manager',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$) = 1);
:as_ads_c
select t.ok('...but the ads manager with only a WORK grant still cannot',
  t.fails($q$insert into public.internal_tasks (agency_id, account_id, title, status_id)
    values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'x',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$, '42501'));
:as_admin
update public.role_permissions set allowed = false where role = 'ads_manager' and action = 'assign_and_set_due';
delete from public.internal_tasks where id = '00000000-0000-4000-8000-00000000e203';
:as_agency
select t.ok('agency login: cannot create an internal task',
  t.fails($q$insert into public.internal_tasks (agency_id, account_id, title, status_id)
    values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'x',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$, '42501'));
:as_anon
select t.ok('signed out: cannot create an internal task', t.changed($q$insert into public.internal_tasks (agency_id, account_id, title, status_id)
    values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'x', gen_random_uuid())$q$) = -1);

:as_ads_c
select t.ok('ads manager with access: sees the all-staff task', t.n($q$select 1 from public.internal_tasks where id = '00000000-0000-4000-8000-00000000e201'$q$) = 1);
select t.ok('...can change its status (task work)',
  t.changed($q$update public.internal_tasks set status_id = (select id from public.status_definitions where kind = 'internal' and key = 'in_progress')
    where id = '00000000-0000-4000-8000-00000000e201'$q$) = 1);
select t.ok('...but not its title', t.changed($q$update public.internal_tasks set title = 'renamed' where id = '00000000-0000-4000-8000-00000000e201'$q$) = -1);
select t.ok('...nor its due date', t.changed($q$update public.internal_tasks set due_date = current_date where id = '00000000-0000-4000-8000-00000000e201'$q$) = -1);
select t.ok('...nor who it is assigned to', t.changed($q$update public.internal_tasks set assignee_user_id = '00000000-0000-4000-8000-00000000a005' where id = '00000000-0000-4000-8000-00000000e201'$q$) = -1);
select t.ok('...nor who can see it', t.changed($q$update public.internal_tasks set audience = 'account_manager_up' where id = '00000000-0000-4000-8000-00000000e201'$q$) = -1);
:as_am_work
select t.ok('account manager (work grant): can change status but not the title',
  t.changed($q$update public.internal_tasks set status_id = (select id from public.status_definitions where kind = 'internal' and key = 'to_do')
    where id = '00000000-0000-4000-8000-00000000e201'$q$) = 1
  and t.changed($q$update public.internal_tasks set title = 'renamed' where id = '00000000-0000-4000-8000-00000000e201'$q$) = -1);
:as_am_mgr
select t.ok('account manager (manage): can change title, due date, assignee and audience',
  t.changed($q$update public.internal_tasks set title = 'Weekly sync notes (v2)', due_date = current_date + 3,
    assignee_user_id = '00000000-0000-4000-8000-00000000a005', audience = 'all_staff' where id = '00000000-0000-4000-8000-00000000e201'$q$) = 1);
select t.ok('...an attempt to move the task to another client is accepted but ignored',
  t.changed($q$update public.internal_tasks set account_id = '00000000-0000-4000-8000-00000000c002' where id = '00000000-0000-4000-8000-00000000e201'$q$) = 1);
select t.ok('...the task still belongs to the same client',
  (select account_id = '00000000-0000-4000-8000-00000000c001' from public.internal_tasks where id = '00000000-0000-4000-8000-00000000e201'));
select t.ok('an attempt to turn an audit task into a manual one is accepted but ignored',
  t.changed($q$update public.internal_tasks set origin = 'manual', origin_service_key = null
    where id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001')$q$) = 1);
select t.ok('...it is still an audit task',
  (select origin = 'audit' and origin_service_key = 'zz_managed' from public.internal_tasks
   where id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001')));
select t.ok('account manager: cannot delete a task (admins only)',
  t.changed($q$delete from public.internal_tasks where id = '00000000-0000-4000-8000-00000000e201'$q$) = 0);
:as_admin
select t.ok('admin: can create and delete a task',
  t.changed($q$insert into public.internal_tasks (id, agency_id, account_id, title, status_id)
    values ('00000000-0000-4000-8000-00000000e202', '00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003', 'Admin task',
            (select id from public.status_definitions where kind = 'internal' and key = 'to_do'))$q$) = 1
  and t.changed($q$delete from public.internal_tasks where id = '00000000-0000-4000-8000-00000000e202'$q$) = 1);

-- ---------------------------------------------------------------------------------------
-- 6. Checklists
-- ---------------------------------------------------------------------------------------
:as_ads_c
select t.ok('ads manager with access: sees the project checklist (3 items) but none of the audit checklist',
  t.n($q$select 1 from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d201'$q$) = 3
  and t.n($q$select 1 from public.checklist_items where task_id is not null and task_id in (select id from t.task_ids)$q$) = 0);
select t.ok('ads manager: can tick an item',
  t.changed($q$update public.checklist_items set done = true where project_id = '00000000-0000-4000-8000-00000000d201' and position = 1$q$) = 1);
select t.ok('...and the database stamped who ticked it and when',
  (select done and done_by = '00000000-0000-4000-8000-00000000a005' and done_by_name = 'Test Ads Client' and done_at is not null
   from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d201' and position = 1));
select t.ok('ads manager: cannot claim that someone else ticked it',
  t.changed($q$update public.checklist_items set done_by = '00000000-0000-4000-8000-00000000a001' where project_id = '00000000-0000-4000-8000-00000000d201' and position = 1$q$) = -1);
select t.ok('ads manager: cannot back-date or rename the ticker',
  t.changed($q$update public.checklist_items set done_at = now() - interval '9 days' where project_id = '00000000-0000-4000-8000-00000000d201'$q$) = -1
  and t.changed($q$update public.checklist_items set done_by_name = 'Someone Else' where project_id = '00000000-0000-4000-8000-00000000d201'$q$) = -1);
select t.ok('editing a ticked item''s wording is allowed',
  t.changed($q$update public.checklist_items set body = 'Check spend (daily)' where project_id = '00000000-0000-4000-8000-00000000d201' and position = 1$q$) = 1);
select t.ok('...and it keeps its first ticker and tick time',
  (select done and done_by_name = 'Test Ads Client' and done_at is not null
   from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d201' and position = 1));
select t.ok('un-ticking is allowed', t.changed($q$update public.checklist_items set done = false where project_id = '00000000-0000-4000-8000-00000000d201' and position = 1$q$) = 1);
select t.ok('...and clears who and when',
  (select not done and done_by is null and done_by_name is null and done_at is null
   from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d201' and position = 1));
select t.ok('ads manager: can add an item, and cannot add one that claims to be already ticked by someone else',
  t.changed($q$insert into public.checklist_items (project_id, position, body) values ('00000000-0000-4000-8000-00000000d201', 4, 'Extra step')$q$) = 1
  and t.changed($q$insert into public.checklist_items (project_id, position, body, done_by) values ('00000000-0000-4000-8000-00000000d201', 5, 'Forged', '00000000-0000-4000-8000-00000000a001')$q$) = -1);
select t.ok('ads manager: can remove an item', t.changed($q$delete from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d201' and position = 4$q$) = 1);
select t.ok('ads manager: an item cannot be moved to another project',
  t.changed($q$update public.checklist_items set project_id = '00000000-0000-4000-8000-00000000d204' where project_id = '00000000-0000-4000-8000-00000000d201' and position = 2$q$) = -1);
select t.ok('ads manager: cannot see or touch another agency''s checklist',
  t.n($q$select 1 from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d204'$q$) = 0
  and t.changed($q$update public.checklist_items set done = true where project_id = '00000000-0000-4000-8000-00000000d204'$q$) = 0);
select t.ok('ads manager: cannot add an item to the audit checklist',
  t.fails($q$insert into public.checklist_items (task_id, position, body) values ((select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001'), 9, 'x')$q$, '42501'));
:as_admin
update public.role_permissions set allowed = false where role = 'ads_manager' and action = 'view_internal';
:as_ads_c
select t.ok('with "ads managers may see the internal side" switched off, an ads manager sees no checklist and no repeat settings',
  t.n($q$select 1 from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d201'$q$) = 0
  and t.n($q$select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d201'$q$) = 0);
:as_admin
update public.role_permissions set allowed = true where role = 'ads_manager' and action = 'view_internal';
:as_am_mgr
select t.ok('account manager: sees and can tick the audit checklist',
  t.n($q$select 1 from public.checklist_items where task_id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001')$q$) = 2
  and t.changed($q$update public.checklist_items set done = true where task_id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001') and position = 1$q$) = 1);
:as_ads_0
select t.ok('ads manager with no access: sees no checklist items', t.n($q$select 1 from public.checklist_items$q$) = 0);
:as_inactive
select t.ok('inactive staff member: sees no checklist items', t.n($q$select 1 from public.checklist_items$q$) = 0);
:as_agency
select t.ok('agency login: sees no checklist items and cannot add one',
  t.n($q$select 1 from public.checklist_items$q$) = 0
  and t.fails($q$insert into public.checklist_items (project_id, position, body) values ('00000000-0000-4000-8000-00000000d201', 7, 'x')$q$, '42501'));
:as_anon
select t.ok('signed out: no access to checklists', t.n($q$select 1 from public.checklist_items$q$) = -1);

-- ---------------------------------------------------------------------------------------
-- 7. Repeat settings: read only for everyone; only set_work_recurrence (admin) changes them
-- ---------------------------------------------------------------------------------------
:as_admin
select t.ok('even an admin cannot write repeat settings directly',
  t.changed($q$update public.work_recurrence set cadence_kind = 'monthly' where project_id = '00000000-0000-4000-8000-00000000d201'$q$) = -1
  and t.changed($q$delete from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d201'$q$) = -1
  and t.changed($q$insert into public.work_recurrence (project_id, cadence_kind, anchor_date) values ('00000000-0000-4000-8000-00000000d203', 'weekly', current_date)$q$) = -1);
:as_ads_c
select t.ok('ads manager: sees the project''s repeat setting, not the audit task''s, not another agency''s',
  t.n($q$select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d201'$q$) = 1
  and t.n($q$select 1 from public.work_recurrence where task_id is not null$q$) = 0
  and t.n($q$select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d204'$q$) = 0);
:as_agency
select t.ok('agency login: sees no repeat settings', t.n($q$select 1 from public.work_recurrence$q$) = 0);

:as_ads_c
select t.ok('set_work_recurrence: refused for an ads manager', t.fails($q$select public.set_work_recurrence('00000000-0000-4000-8000-00000000d202', null, 'weekly', null, current_date)$q$, '42501'));
:as_am_mgr
select t.ok('set_work_recurrence: refused for an account manager (D3)', t.fails($q$select public.set_work_recurrence('00000000-0000-4000-8000-00000000d202', null, 'weekly', null, current_date)$q$, '42501'));
select t.ok('clear_work_recurrence: refused for an account manager', t.fails($q$select public.clear_work_recurrence('00000000-0000-4000-8000-00000000d202', null)$q$, '42501'));
:as_agency
select t.ok('set_work_recurrence: refused for an agency login', t.fails($q$select public.set_work_recurrence('00000000-0000-4000-8000-00000000d202', null, 'weekly', null, current_date)$q$, '42501'));
:as_anon
select t.ok('set_work_recurrence: refused when signed out', t.fails($q$select public.set_work_recurrence('00000000-0000-4000-8000-00000000d202', null, 'weekly', null, current_date)$q$, '42501'));

:as_admin
select t.ok('admin: changing to every 10 days moves an off-schedule due date to the first scheduled date from today',
  public.set_work_recurrence('00000000-0000-4000-8000-00000000d202', null, 'every_n_days', 10, t.today() - 20) = t.today());
select t.ok('...the new due date and repeat settings were saved',
  (select internal_due_date = t.today() from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d202')
  and (select cadence_kind = 'every_n_days' and interval_days = 10 and anchor_date = t.today() - 20 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d202'));
select t.ok('admin: a due date that is already a scheduled date is kept',
  public.set_work_recurrence('00000000-0000-4000-8000-00000000d202', null, 'weekly', 99, t.today() - 14) = t.today());
-- The table itself refuses "every N days" without N, even if a future function forgets to check
-- (a missing value would otherwise slip through a CHECK that only tests the number's range).
:as_owner
select t.ok('the database itself refuses a repeat of "every N days" with no N (project repeat settings)',
  t.fails($q$insert into public.work_recurrence (project_id, cadence_kind, interval_days, anchor_date)
    values ('00000000-0000-4000-8000-00000000d203', 'every_n_days', null, current_date)$q$, '23514'));
select t.ok('...and for a template',
  t.fails($q$insert into public.service_work_templates (service_key, kind, cadence_kind, interval_days, template_id)
    values ('zz_nan', 'work', 'every_n_days', null, '00000000-0000-4000-8000-00000000e001')$q$, '23514'));
select t.ok('...and a weekly repeat that carries an interval is refused too',
  t.fails($q$insert into public.work_recurrence (project_id, cadence_kind, interval_days, anchor_date)
    values ('00000000-0000-4000-8000-00000000d203', 'weekly', 7, current_date)$q$, '23514'));
:as_admin
select t.ok('...and a weekly repeat ignores the interval it was handed',
  (select interval_days is null and cadence_kind = 'weekly' from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d202'));
-- A due date that is LATER than the next scheduled date, but still on the new schedule, must be kept
-- (an admin changing the repeat should not pull a deliberately later date back).
select t.ok('admin: puts the due date 10 days out by hand',
  t.changed($q$update public.project_internal set internal_due_date = public.schedule_off_weekend(t.today() + 10) where project_id = '00000000-0000-4000-8000-00000000d202'$q$) = 1);
select t.ok('admin: changing the repeat to a weekly schedule that includes that date keeps it',
  public.set_work_recurrence('00000000-0000-4000-8000-00000000d202', null, 'weekly', null, t.today() + 10 - 14) = public.schedule_off_weekend(t.today() + 10));
select t.ok('...and the stored due date really is still that date',
  (select internal_due_date = public.schedule_off_weekend(t.today() + 10) from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d202'));
select t.ok('admin: setting it again does not create a second row',
  (select count(*) from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d202') = 1);
select t.ok('admin: can put a repeat on a plain project; it gets the service template checklist only if it has a service',
  (select public.set_work_recurrence('00000000-0000-4000-8000-00000000d203', null, 'monthly', null, t.today())) is not null
  and not exists (select 1 from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d203'));
select t.ok('admin: can change the audit task''s repeat',
  public.set_work_recurrence(null, (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001'), 'weekly', null, t.today()) is not null);
select t.ok('...it is now weekly, still one row',
  (select cadence_kind = 'weekly' from public.work_recurrence where task_id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001'))
  and (select count(*) from public.work_recurrence where task_id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001')) = 1);
-- put the audit task back to monthly for the cycle tests
select public.set_work_recurrence(null, (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001'), 'monthly', null, t.today());
select t.ok('set_work_recurrence: an unknown kind is refused', t.fails($q$select public.set_work_recurrence('00000000-0000-4000-8000-00000000d203', null, 'yearly', null, current_date)$q$, '22023'));
select t.ok('set_work_recurrence: every 0 days is refused', t.fails($q$select public.set_work_recurrence('00000000-0000-4000-8000-00000000d203', null, 'every_n_days', 0, current_date)$q$, '22023'));
select t.ok('set_work_recurrence: every 366 days is refused', t.fails($q$select public.set_work_recurrence('00000000-0000-4000-8000-00000000d203', null, 'every_n_days', 366, current_date)$q$, '22023'));
select t.ok('set_work_recurrence: a missing start date is refused', t.fails($q$select public.set_work_recurrence('00000000-0000-4000-8000-00000000d203', null, 'weekly', null, null)$q$, '22023'));
select t.ok('set_work_recurrence: neither a project nor a task is refused', t.fails($q$select public.set_work_recurrence(null, null, 'weekly', null, current_date)$q$, '22023'));
select t.ok('set_work_recurrence: both a project and a task is refused',
  t.fails($q$select public.set_work_recurrence('00000000-0000-4000-8000-00000000d203', (select id from t.task_ids limit 1), 'weekly', null, current_date)$q$, '22023'));
select t.ok('set_work_recurrence: an unknown project is refused', t.fails($q$select public.set_work_recurrence(gen_random_uuid(), null, 'weekly', null, current_date)$q$, '22023'));
select public.clear_work_recurrence('00000000-0000-4000-8000-00000000d203', null);
select t.ok('admin: can switch a repeat off; the due date stays',
  not exists (select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d203')
  and (select internal_due_date is not null from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d203'));

-- ---------------------------------------------------------------------------------------
-- 8. Completing a cycle
-- ---------------------------------------------------------------------------------------
:as_owner
-- Scenario fixtures: a project 3 days late with the next date still ahead (S1), a project several
-- cycles behind (S2), and a project finished early (S3). Schedules are built from today so the
-- tests give the same answer on any day.
insert into public.work_recurrence (project_id, cadence_kind, anchor_date) values
  ('00000000-0000-4000-8000-00000000d206', 'weekly', t.today() - 10),
  ('00000000-0000-4000-8000-00000000d207', 'weekly', t.today() - 28),
  ('00000000-0000-4000-8000-00000000d208', 'weekly', t.today() - 4);
update public.project_internal set internal_due_date = t.today() - 3,  internal_status_id = (select id from public.status_definitions where kind = 'internal' and key = 'complete') where project_id = '00000000-0000-4000-8000-00000000d206';
update public.project_internal set internal_due_date = t.today() - 21 where project_id = '00000000-0000-4000-8000-00000000d207';
update public.project_internal set internal_due_date = t.today() + 3  where project_id = '00000000-0000-4000-8000-00000000d208';
insert into public.checklist_items (project_id, position, body, done) values
  ('00000000-0000-4000-8000-00000000d206', 1, 'Pull the report', true),
  ('00000000-0000-4000-8000-00000000d206', 2, 'Send the summary', false);

-- who may complete
:as_ads_0
select t.ok('complete: refused for an ads manager with no access', t.fails($q$select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', null, current_date, null)$q$, '42501'));
:as_agency
select t.ok('complete: refused for an agency login', t.fails($q$select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', null, current_date, null)$q$, '42501'));
:as_inactive
select t.ok('complete: refused for an inactive staff member', t.fails($q$select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', null, current_date, null)$q$, '42501'));
:as_anon
select t.ok('complete: refused when signed out', t.fails($q$select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', null, current_date, null)$q$, '42501'));
:as_owner
select t.ok('complete: refused with no signed-in person (a server job cannot complete work as nobody)',
  t.fails($q$select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', null, current_date, null)$q$, '42501'));
:as_ads_c
select t.ok('complete: refused for another agency''s project', t.fails($q$select public.complete_work_cycle('00000000-0000-4000-8000-00000000d204', null, current_date, null)$q$, '42501'));
select t.ok('complete: an ads manager cannot complete the account-manager-only audit task',
  t.fails($q$select public.complete_work_cycle(null, (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001'), current_date, null)$q$, '42501'));
select t.ok('complete: giving both a project and a task is refused',
  t.fails($q$select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', gen_random_uuid(), current_date, null)$q$, '22023'));
select t.ok('complete: giving neither is refused', t.fails($q$select public.complete_work_cycle(null, null, current_date, null)$q$, '22023'));
:as_am_mgr
select t.ok('complete: work that does not repeat says so', t.fails($q$select public.complete_work_cycle('00000000-0000-4000-8000-00000000d209', null, current_date, null)$q$, 'P0001'));
:as_ads_c
select t.ok('an ads manager cannot move the due date by hand (only the cycle completion does it)',
  t.changed($q$update public.project_internal set internal_due_date = current_date + 30 where project_id = '00000000-0000-4000-8000-00000000d206'$q$) = -1);

-- S1: three days late, the next scheduled date is still ahead
select t.ok('S1: an ads manager completes a cycle that is 3 days late; the schedule does not move',
  (select (r->>'already_done')::boolean = false and (r->>'cycle_number')::int = 1 and (r->>'late_days')::int = 3
          and (r->>'skipped_count')::int = 0 and (r->>'next_due')::date = public.schedule_off_weekend(t.today() + 4)
   from (select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', null, t.today() - 3, '  Wrapped up  ') as r) x));
:as_owner
select t.ok('S1: the next due date is the NEXT SCHEDULED date (today + 4), not "completion day + a week"',
  (select internal_due_date = public.schedule_off_weekend(t.today() + 4) from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d206'));
select t.ok('S1: the internal status went from Complete to Scheduled (migration 0034: the round is finished until it wakes up)',
  (select s.key = 'scheduled' from public.project_internal pi join public.status_definitions s on s.id = pi.internal_status_id where pi.project_id = '00000000-0000-4000-8000-00000000d206'));
select t.ok('S1: the cycle was recorded with who, when, lateness and the trimmed report',
  (select cycle_number = 1 and due_date = t.today() - 3 and completed_on = t.today() and late_days = 3
          and completed_by = '00000000-0000-4000-8000-00000000a005' and completed_by_name = 'Test Ads Client'
          and report = 'Wrapped up' and skipped_count = 0 and skipped_dates = '{}'
   from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d206'));
select t.ok('S1: the finished checklist was kept as a snapshot (both items, with what was ticked)',
  (select jsonb_array_length(checklist) = 2 and checklist->0->>'text' = 'Pull the report' and (checklist->0->>'done')::boolean
          and checklist->1->>'text' = 'Send the summary' and not (checklist->1->>'done')::boolean
   from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d206'));
select t.ok('S1: the live checklist was cleared for the next cycle (same items, nothing ticked)',
  (select count(*) = 2 and not bool_or(done) from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d206'));

-- S4: a double click
:as_ads_c
select t.ok('S4: clicking Complete twice records ONE cycle (the second call is told it is already done)',
  (select (r->>'already_done')::boolean and (r->>'next_due')::date = public.schedule_off_weekend(t.today() + 4)
   from (select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', null, t.today() - 3, null) as r) x)
  and (select count(*) from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d206') = 1);
select t.ok('S4: a stale or empty expected date is also treated as already done',
  (select (r->>'already_done')::boolean from (select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', null, null, null) as r) x)
  and (select count(*) from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d206') = 1);

-- S5: the second cycle, done by an account manager
:as_am_mgr
select t.ok('S5: the second cycle is number 2, on time, next due a week after the one before',
  (select (r->>'cycle_number')::int = 2 and (r->>'late_days')::int = 0 and (r->>'next_due')::date = public.schedule_off_weekend(t.today() + 11)
   from (select public.complete_work_cycle('00000000-0000-4000-8000-00000000d206', null, public.schedule_off_weekend(t.today() + 4), null) as r) x));
:as_owner
select t.ok('S5: history keeps both cycles, the second with no report',
  (select count(*) = 2 and bool_and(case when cycle_number = 2 then report is null and completed_by_name = 'Test AM Manage' else true end)
   from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d206'));

-- S2: several cycles behind: the missed dates are skipped and noted (D4b)
:as_ads_c
select t.ok('S2: three weeks late: missed dates are skipped and recorded, the next due date is the first scheduled date from today',
  (select (r->>'skipped_count')::int = 2 and (r->>'late_days')::int = 21 and (r->>'next_due')::date = public.schedule_off_weekend(t.today())
   from (select public.complete_work_cycle('00000000-0000-4000-8000-00000000d207', null, t.today() - 21, null) as r) x));
:as_owner
select t.ok('S2: the skipped dates are listed in the history',
  (select skipped_dates = array[public.schedule_off_weekend(t.today() - 14), public.schedule_off_weekend(t.today() - 7)] and skipped_count = 2 from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d207'));

-- S3: finished early
:as_ads_c
select t.ok('S3: finished early: no lateness, next due is the date after the current one',
  (select (r->>'late_days')::int = 0 and (r->>'skipped_count')::int = 0 and (r->>'next_due')::date = public.schedule_off_weekend(t.today() + 10)
   from (select public.complete_work_cycle('00000000-0000-4000-8000-00000000d208', null, t.today() + 3, null) as r) x));

-- S6: template-driven project: the checklist is rebuilt from the CURRENT template
:as_ads_c
update public.checklist_items set done = true where project_id = '00000000-0000-4000-8000-00000000d201' and position in (2, 3);
:as_admin
update public.work_template_items set body = 'Check spend (updated)' where template_id = '00000000-0000-4000-8000-00000000e001' and position = 1;
:as_ads_c
select t.ok('S6: completing the cycle of a templated project',
  (select (r->>'cycle_number')::int = 1 and (r->>'next_due')::date = public.schedule_off_weekend(t.today() + 14)
   from (select public.complete_work_cycle('00000000-0000-4000-8000-00000000d201', null, t.today() + 7, 'All good') as r) x));
select t.ok('S6: the checklist was rebuilt from the current template: 3 items, nothing ticked, new wording',
  (select count(*) = 3 and not bool_or(done) and bool_or(body = 'Check spend (updated)')
   from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d201'));
select t.ok('S6: the snapshot still records what was ticked in the finished cycle',
  (select (select count(*) from jsonb_array_elements(checklist) e where (e->>'done')::boolean) = 2
          and (select bool_and(e->>'done_by' = 'Test Ads Client') from jsonb_array_elements(checklist) e where (e->>'done')::boolean)
   from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d201'));

-- S7: the audit task, by an account manager (uses the task's actual due date at this point)
:as_am_mgr
select t.ok('S7: an account manager completes the monthly audit; next due is the following scheduled month date',
  (select (r->>'cycle_number')::int = 1
          and (r->>'next_due')::date = public.schedule_next_after('monthly', null, t.today(), tk.due_date)
   from public.internal_tasks tk,
        lateral (select public.complete_work_cycle(null, tk.id, tk.due_date, 'Audit done') as r) x
   where tk.id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001')));
select t.ok('S7: the audit checklist was rebuilt from the audit template and the status is Scheduled',
  (select count(*) = 2 and not bool_or(done) from public.checklist_items where task_id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001'))
  and (select s.key = 'scheduled' from public.internal_tasks tk join public.status_definitions s on s.id = tk.status_id
       where tk.id = (select id from t.task_ids where account_id = '00000000-0000-4000-8000-00000000c001')));

-- S10: absurdly late: the loop is capped and still finishes
:as_owner
insert into public.work_recurrence (project_id, cadence_kind, interval_days, anchor_date) values ('00000000-0000-4000-8000-00000000d209', 'every_n_days', 1, t.today() - 500);
update public.project_internal set internal_due_date = t.today() - 450 where project_id = '00000000-0000-4000-8000-00000000d209';
:as_am_mgr
select t.ok('S10: a daily task 450 days behind still completes, and the next due date is today',
  (select (r->>'next_due')::date = public.schedule_off_weekend(t.today()) from (select public.complete_work_cycle('00000000-0000-4000-8000-00000000d209', null, t.today() - 450, null) as r) x));
:as_owner
select t.ok('S10: at most 60 skipped dates are listed (the count is capped too)',
  (select cardinality(skipped_dates) = 60 and skipped_count >= 60 from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d209'));

-- ---------------------------------------------------------------------------------------
-- 9. The cycle history is append-only and private
-- ---------------------------------------------------------------------------------------
:as_admin
select t.ok('even an admin cannot add, change or delete cycle history directly',
  t.changed($q$insert into public.work_cycles (project_id, cycle_number, completed_on, completed_by_name) values ('00000000-0000-4000-8000-00000000d203', 1, current_date, 'x')$q$) = -1
  and t.changed($q$update public.work_cycles set report = 'rewritten' where project_id = '00000000-0000-4000-8000-00000000d206'$q$) = -1
  and t.changed($q$delete from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d206'$q$) = -1);
select t.ok('admin: sees all the history', (select count(*) from public.work_cycles) >= 7);
:as_ads_c
select t.ok('ads manager: sees the history of projects they can see, not the audit task''s, not another agency''s',
  t.n($q$select 1 from public.work_cycles where project_id = '00000000-0000-4000-8000-00000000d206'$q$) = 2
  and t.n($q$select 1 from public.work_cycles where task_id is not null$q$) = 0);
:as_am_mgr
select t.ok('account manager: sees the audit history', t.n($q$select 1 from public.work_cycles where task_id is not null$q$) = 1);
:as_ads_0
select t.ok('ads manager with no access: sees no history', t.n($q$select 1 from public.work_cycles$q$) = 0);
:as_agency
select t.ok('agency login: sees no history', t.n($q$select 1 from public.work_cycles$q$) = 0);
:as_anon
select t.ok('signed out: no access to history', t.n($q$select 1 from public.work_cycles$q$) = -1);

-- ---------------------------------------------------------------------------------------
-- 10. Clean up: removing a project or task removes its repeat settings, checklist and history
-- ---------------------------------------------------------------------------------------
:as_owner
delete from public.projects where id between '00000000-0000-4000-8000-00000000d201' and '00000000-0000-4000-8000-00000000d209';
delete from public.internal_tasks where account_id in ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000c003');
select t.ok('removing the projects and tasks removes their repeat settings, checklists and cycle history',
  not exists (select 1 from public.work_recurrence where project_id between '00000000-0000-4000-8000-00000000d201' and '00000000-0000-4000-8000-00000000d209'
                 or task_id in (select id from t.task_ids))
  and not exists (select 1 from public.checklist_items where project_id between '00000000-0000-4000-8000-00000000d201' and '00000000-0000-4000-8000-00000000d209'
                 or task_id in (select id from t.task_ids))
  and not exists (select 1 from public.work_cycles where project_id between '00000000-0000-4000-8000-00000000d201' and '00000000-0000-4000-8000-00000000d209'
                 or task_id in (select id from t.task_ids))
  and not exists (select 1 from public.internal_tasks where account_id in ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000c003')));
select t.ok('a template that a service uses cannot be deleted',
  t.fails($q$delete from public.work_templates where id = '00000000-0000-4000-8000-00000000e001'$q$, '23503'));
delete from public.service_work_templates where service_key like 'zz\_%';
delete from public.work_templates where id in ('00000000-0000-4000-8000-00000000e001', '00000000-0000-4000-8000-00000000e002', '00000000-0000-4000-8000-00000000e003');
select t.ok('removing a template removes its items',
  not exists (select 1 from public.work_template_items where template_id in ('00000000-0000-4000-8000-00000000e001', '00000000-0000-4000-8000-00000000e002', '00000000-0000-4000-8000-00000000e003')));
drop table t.task_ids;
