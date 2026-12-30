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
