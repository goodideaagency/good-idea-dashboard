-- Shared checklist and audit templates, and picking a form for a service (migration 0047).
-- Runs last in the rolled-back transaction and reuses the fake people, agency and client from
-- roles_checks.sql. Own fixtures: services 'zz-share-*', project 601, forms f1xx.

\o /dev/null
\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'

:as_admin
select public.team_save_service_work('zz-share-a', 'work', null, 'ZZ shared', array['One', '  ', 'Two'], 'weekly', null);
select public.team_save_service_work('zz-share-b', 'work',
  (select id from public.work_templates where name = 'ZZ shared'), 'ZZ shared', array['One', 'Two'], 'monthly', null);
select t.ok('templates: two services can use one checklist, each with its own repeat',
  (select count(distinct template_id) = 1 and count(distinct cadence_kind) = 2 from public.service_work_templates where service_key like 'zz-share-%'));
select t.ok('templates: blank lines are dropped and both services see the items',
  (select count(*) from public.service_template_items where service_key like 'zz-share-%') = 4);
select public.team_save_service_work('zz-share-b', 'work',
  (select id from public.work_templates where name = 'ZZ shared'), 'ZZ shared', array['One', 'Two', 'Three'], 'monthly', null);
select t.ok('templates: an edit made from one service reaches the other',
  (select count(*) from public.service_template_items where service_key = 'zz-share-a') = 3);

select public.team_save_service_work('zz-share-b', 'work', null, 'ZZ shared copy', array['Own'], 'monthly', null);
select t.ok('templates: a separate copy leaves the original alone',
  (select count(*) from public.service_template_items where service_key = 'zz-share-a') = 3
  and (select count(*) from public.service_template_items where service_key = 'zz-share-b') = 1);
select t.ok('templates: one in use cannot be deleted',
  t.fails($q$delete from public.work_templates where name = 'ZZ shared copy'$q$, '23503'));
select public.team_save_service_work(null, 'work', null, 'ZZ unused', array['x'], null, null);
select t.ok('templates: one can be made before any service uses it, and deleted',
  t.changed($q$delete from public.work_templates where name = 'ZZ unused'$q$) = 1);
select t.ok('templates: a checklist cannot be saved as an audit', t.fails(
  $q$select public.team_save_service_work('zz-share-a', 'audit', (select id from public.work_templates where name = 'ZZ shared'), 'x', '{}', 'monthly', null)$q$, 'P0002'));

select public.team_save_service_work('zz-share-a', 'audit', null, 'ZZ monthly look', array['Look'], 'monthly', null);
insert into public.projects (id, agency_id, account_id, title, service_key) values
  ('00000000-0000-4000-8000-00000000d601', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001',
   'ZZ Share 601', 'zz-share-a');
:as_owner
select t.ok('templates: a new project takes the chosen checklist and the audit is named after its template',
  (select count(*) from public.checklist_items where project_id = '00000000-0000-4000-8000-00000000d601') = 3
  and exists (select 1 from public.internal_tasks where origin_service_key = 'zz-share-a' and title = 'ZZ monthly look'));

:as_am_mgr
select t.ok('templates: an account manager cannot save one', t.fails(
  $q$select public.team_save_service_work(null, 'work', null, 'ZZ no', '{}', null, null)$q$, '42501'));
select t.ok('templates: an account manager cannot delete or change one',
  t.changed($q$update public.work_templates set name = 'x' where name = 'ZZ shared'$q$) = 0
  and t.changed($q$delete from public.work_templates where name = 'ZZ shared'$q$) = 0);
:as_agency
select t.ok('templates: an agency sees none', t.n($q$select 1 from public.work_templates$q$) = 0);
select t.ok('templates: an agency cannot save one', t.fails(
  $q$select public.team_save_service_work(null, 'work', null, 'ZZ no', '{}', null, null)$q$, '42501'));

-- Forms -------------------------------------------------------------------------------
:as_admin
insert into public.form_definitions (id, name, draft_blocks, draft_services) values
  ('00000000-0000-4000-8000-00000000f101', 'ZZ Live',  '[{"id":"q1","t":"short","q":"First?"}]', array['zz-f-a']),
  ('00000000-0000-4000-8000-00000000f102', 'ZZ Draft', '[{"id":"q1","t":"short","q":"Other?"}]', '{}');
select public.team_publish_form('00000000-0000-4000-8000-00000000f101');
select public.team_set_service_form(array['zz-f-b'], '00000000-0000-4000-8000-00000000f101');
select t.ok('forms: choosing a published form applies at once',
  (select form_id from public.form_services where service_key = 'zz-f-b') = '00000000-0000-4000-8000-00000000f101'
  and (select draft_services from public.form_definitions where id = '00000000-0000-4000-8000-00000000f101') = array['zz-f-a', 'zz-f-b']);
select public.team_set_service_form(array['zz-f-b'], '00000000-0000-4000-8000-00000000f102');
select t.ok('forms: choosing a draft keeps the live questions until it is published',
  (select form_id from public.form_services where service_key = 'zz-f-b') = '00000000-0000-4000-8000-00000000f101'
  and (select draft_services from public.form_definitions where id = '00000000-0000-4000-8000-00000000f102') = array['zz-f-b']);
select public.team_publish_form('00000000-0000-4000-8000-00000000f101');
select t.ok('forms: publishing the old form does not unlink a service waiting for a draft',
  (select form_id from public.form_services where service_key = 'zz-f-b') = '00000000-0000-4000-8000-00000000f101');
select public.team_publish_form('00000000-0000-4000-8000-00000000f102');
select t.ok('forms: publishing the draft moves the service to it',
  (select form_id from public.form_services where service_key = 'zz-f-b') = '00000000-0000-4000-8000-00000000f102'
  and (select form_id from public.form_services where service_key = 'zz-f-a') = '00000000-0000-4000-8000-00000000f101');
select public.team_set_service_form(array['zz-f-a'], null);
select t.ok('forms: a service can be set to ask nothing',
  exists (select 1 from public.form_services where service_key = 'zz-f-a' and form_id is null)
  and (select draft_services from public.form_definitions where id = '00000000-0000-4000-8000-00000000f101') = '{}');
select t.ok('forms: an unused form can be deleted',
  t.changed($q$delete from public.form_definitions where id = '00000000-0000-4000-8000-00000000f101'$q$) = 1);
:as_am_mgr
select t.ok('forms: an account manager cannot choose one', t.fails(
  $q$select public.team_set_service_form(array['zz-f-a'], null)$q$, '42501'));
:as_owner
\o
