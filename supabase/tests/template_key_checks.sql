-- Every price version of White Label PPC shares one schedule (migration 0040). Runs AFTER
-- roles_checks.sql in the same rolled-back transaction and reuses its fake agency and client.
-- Own fixtures: projects 5xx.

\o /dev/null
reset role; select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);

insert into public.service_work_templates (service_key, kind, cadence_kind, title) values
  ('wl-ppc', 'work', 'weekly', null), ('wl-ppc', 'audit', 'monthly', 'Monthly account audit')
on conflict (service_key, kind) do nothing;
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
insert into public.service_work_templates (service_key, kind, cadence_kind) values ('zz-once', 'work', 'once');
insert into public.service_template_items (service_key, kind, position, body) values ('zz-once', 'work', 0, 'ZZ one-time item');
insert into public.projects (id, agency_id, account_id, title, service_key) values
  ('00000000-0000-4000-8000-00000000d502', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001',
   'ZZ Template 502', 'zz-once');
select t.ok('a one-time service starts with its checklist',
  (select count(*) from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d502') = 1);
select t.ok('...and gets no repeat and no due date',
  not exists (select 1 from public.work_recurrence where project_id = '00000000-0000-4000-8000-00000000d502')
  and (select internal_due_date is null from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d502'));
select t.ok('an audit cannot be one-time', t.fails(
  $q$insert into public.service_work_templates (service_key, kind, cadence_kind) values ('zz-once', 'audit', 'once')$q$, '23514'));

-- A finished round on a price version resets from the shared PPC template.
delete from public.service_template_items where service_key = 'wl-ppc' and kind = 'work';
insert into public.service_template_items (service_key, kind, position, body) values ('wl-ppc', 'work', 0, 'ZZ new weekly item');
:as_admin
select public.complete_work_cycle('00000000-0000-4000-8000-00000000d501', null,
  (select internal_due_date from public.project_internal where project_id = '00000000-0000-4000-8000-00000000d501'), null);
:as_owner
select t.ok('the next round of a PPC price version takes the current PPC checklist',
  (select array_agg(body) from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d501') = array['ZZ new weekly item']);
