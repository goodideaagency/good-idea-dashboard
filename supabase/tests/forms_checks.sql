-- The form builder's database rules (migration 0043). Runs after roles_checks.sql in the same
-- rolled-back transaction and reuses its fake people:
--   a001 admin, a002 account manager, a005 ads manager, a008 agency login.

\o /dev/null
\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'
:as_owner

:as_admin
insert into public.form_definitions (id, name, draft_blocks, draft_services) values
  ('00000000-0000-4000-8000-00000000f001', 'ZZ One', '[{"id":"q1","t":"short","q":"First?"}]', array['zz_a', 'zz_b']),
  ('00000000-0000-4000-8000-00000000f002', 'ZZ Two', '[{"id":"q1","t":"short","q":"Other?"}]', array['zz_b']);
select t.ok('forms: a super admin can publish', public.team_publish_form('00000000-0000-4000-8000-00000000f001') = 1);
select t.ok('forms: publishing keeps the version and points the services at it',
  (select count(*) from public.form_versions where form_id = '00000000-0000-4000-8000-00000000f001') = 1
  and (select count(*) from public.form_services where form_id = '00000000-0000-4000-8000-00000000f001') = 2
  and (select not has_changes and published_version = 1 from public.form_definitions where id = '00000000-0000-4000-8000-00000000f001'));
-- Publish and check in separate statements: a statement does not see what a function it calls wrote.
select public.team_publish_form('00000000-0000-4000-8000-00000000f002');
select t.ok('forms: a service belongs to one form, and the latest publish wins',
  (select form_id from public.form_services where service_key = 'zz_b') = '00000000-0000-4000-8000-00000000f002'
  and (select draft_services from public.form_definitions where id = '00000000-0000-4000-8000-00000000f001') = array['zz_a']);
select public.team_publish_form('00000000-0000-4000-8000-00000000f001');
select t.ok('forms: publishing again makes a new version and keeps the old one',
  (select published_version from public.form_definitions where id = '00000000-0000-4000-8000-00000000f001') = 2
  and (select count(*) from public.form_versions where form_id = '00000000-0000-4000-8000-00000000f001') = 2);

:as_am_mgr
select t.ok('forms: an account manager sees none', t.n($q$select 1 from public.form_definitions$q$) = 0);
select t.ok('forms: an account manager cannot create one',
  t.fails($q$insert into public.form_definitions (name) values ('zz blocked')$q$, '42501'));
select t.ok('forms: an account manager cannot publish',
  t.fails($q$select public.team_publish_form('00000000-0000-4000-8000-00000000f001')$q$, '42501'));
:as_ads_c
select t.ok('forms: an ads manager sees none', t.n($q$select 1 from public.form_versions$q$) = 0);
:as_agency
select t.ok('forms: an agency login sees no forms, versions or service links',
  t.n($q$select 1 from public.form_definitions$q$) = 0 and t.n($q$select 1 from public.form_versions$q$) = 0
  and t.n($q$select 1 from public.form_services$q$) = 0);
select t.ok('forms: an agency login cannot point a service at another form',
  t.changed($q$update public.form_services set form_id = '00000000-0000-4000-8000-00000000f002'$q$) = 0);
:as_anon
select t.ok('forms: signed out cannot read', t.n($q$select 1 from public.form_definitions$q$) = -1);
select t.ok('forms: signed out cannot publish',
  t.fails($q$select public.team_publish_form('00000000-0000-4000-8000-00000000f001')$q$, '42501'));
:as_owner
delete from public.form_definitions where id in ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000f002');
