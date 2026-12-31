-- Every price version of White Label PPC shares one schedule (migration 0040). Runs AFTER
-- roles_checks.sql in the same rolled-back transaction and reuses its fake agency and client.
-- Own fixtures: projects 5xx.

\o /dev/null
reset role; select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);

-- Make sure there is a PPC checklist and audit (rolled back with everything else).
:as_admin
select public.team_save_service_work('wl-ppc', k.kind,
  (select template_id from public.service_work_templates s where s.service_key = 'wl-ppc' and s.kind = k.kind),
  k.name, array['ZZ first item'], k.cadence, null)
from (values ('work', 'ZZ PPC weekly', 'weekly'), ('audit', 'ZZ PPC audit', 'monthly')) as k(kind, name, cadence);
:as_owner
delete from public.internal_tasks where account_id = '00000000-0000-4000-8000-00000000c001' and origin = 'audit';

insert into public.projects (id, agency_id, account_id, title, service_key) values
  ('00000000-0000-4000-8000-00000000d501', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001',
   'ZZ Template 501', 'wl-ppc-digitac-1000');

select t.ok('a PPC price version gets the weekly schedule and a due date',
  exists (select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d501')
  and (select internal_due_date is not null from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d501'));
select t.ok('...and the monthly audit, filed once under wl-ppc',
  (select count(*) from public.internal_tasks
   where account_id = '00000000-0000-4000-8000-00000000c001' and origin = 'audit' and origin_service_key = 'wl-ppc') = 1);
select t.ok('nothing is left filed under the old name',
  not exists (select 1 from public.service_work_templates where service_key = 'white_label_ppc'));

-- One-time services (migration 0041): the checklist, and no schedule.
:as_admin
select public.team_save_service_work('zz-once', 'work', null, 'ZZ once', array['ZZ one-time item'], 'once', null);
:as_owner
insert into public.projects (id, agency_id, account_id, title, service_key) values
  ('00000000-0000-4000-8000-00000000d502', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001',
   'ZZ Template 502', 'zz-once');
select t.ok('a one-time service starts with its checklist',
  (select count(*) from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d502') = 1);
select t.ok('...and gets no repeat and no due date',
  not exists (select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d502')
  and (select internal_due_date is null from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d502'));
:as_admin
select t.ok('an audit cannot be one-time', t.fails(
  $q$select public.team_save_service_work('zz-once', 'audit', null, 'ZZ', array['x'], 'once', null)$q$, '23514'));

-- A finished round on a price version resets from the shared PPC template.
select public.team_save_service_work('wl-ppc', 'work',
  (select template_id from public.service_work_templates where service_key = 'wl-ppc' and kind = 'work'),
  'ZZ PPC weekly', array['ZZ new weekly item'], 'weekly', null);
select public.complete_work_cycle('00000000-0000-4000-8000-00000000d501', null,
  (select internal_due_date from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d501'), null);
:as_owner
select t.ok('the next round of a PPC price version takes the current PPC checklist',
  (select array_agg(body) from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d501') = array['ZZ new weekly item']);
