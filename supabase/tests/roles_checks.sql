-- Role tests, part 2 of 2: build a small fake company, then sign in as each role and check
-- what each can and cannot see or change. Runs after migration 0026, inside the rolled-back
-- transaction started by the test runner. See roles_pre.sql for the helpers.
--
-- Fake people (all ids are made up; emails use the reserved .invalid domain):
--   a001 admin            a002 account manager, MANAGE grant on agency A
--   a003 account manager, WORK grant on agency A      a004 ads manager, no grants
--   a005 ads manager, WORK grant on client A1         a006 ads manager, MANAGE-level grant on client A1
--   a007 account manager, INACTIVE, grant on agency A  a008 agency login only (not staff), owns agency A
--   a009 second admin (so the "last admin" guard can be tested without relying on real data)
-- Fake data: agency A has clients A1 and A2; agency B has client B1.

\set ON_ERROR_STOP on
\o /dev/null

-- ---------------------------------------------------------------------------------------
-- Fixtures (as the database owner, which bypasses the rules)
-- ---------------------------------------------------------------------------------------
insert into public.agencies (id, name) values
  ('00000000-0000-4000-8000-00000000b001', 'ZZ Test Agency A'),
  ('00000000-0000-4000-8000-00000000b002', 'ZZ Test Agency B');

insert into public.accounts (id, agency_id, name) values
  ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000b001', 'ZZ Client A1'),
  ('00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000b001', 'ZZ Client A2'),
  ('00000000-0000-4000-8000-00000000c003', '00000000-0000-4000-8000-00000000b002', 'ZZ Client B1');

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000a001', 't-admin@example.invalid',       '{}'),
  ('00000000-0000-4000-8000-00000000a002', 't-am-manage@example.invalid',   '{}'),
  ('00000000-0000-4000-8000-00000000a003', 't-am-work@example.invalid',     '{}'),
  ('00000000-0000-4000-8000-00000000a004', 't-ads-none@example.invalid',    '{}'),
  ('00000000-0000-4000-8000-00000000a005', 't-ads-client@example.invalid',  '{}'),
  ('00000000-0000-4000-8000-00000000a006', 't-ads-manage@example.invalid',  '{}'),
  ('00000000-0000-4000-8000-00000000a007', 't-am-inactive@example.invalid', '{}'),
  ('00000000-0000-4000-8000-00000000a008', 't-agency@example.invalid',
     '{"agency_id":"00000000-0000-4000-8000-00000000b001"}'),
  ('00000000-0000-4000-8000-00000000a009', 't-admin2@example.invalid',      '{}');

insert into public.staff (user_id, display_name, role, active) values
  ('00000000-0000-4000-8000-00000000a001', 'Test Admin',            'admin',           true),
  ('00000000-0000-4000-8000-00000000a009', 'Test Admin Two',        'admin',           true),
  ('00000000-0000-4000-8000-00000000a002', 'Test AM Manage',        'account_manager', true),
  ('00000000-0000-4000-8000-00000000a003', 'Test AM Work',          'account_manager', true),
  ('00000000-0000-4000-8000-00000000a004', 'Test Ads None',         'ads_manager',     true),
  ('00000000-0000-4000-8000-00000000a005', 'Test Ads Client',       'ads_manager',     true),
  ('00000000-0000-4000-8000-00000000a006', 'Test Ads Manage Level', 'ads_manager',     true),
  ('00000000-0000-4000-8000-00000000a007', 'Test AM Inactive',      'account_manager', false);

insert into public.staff_grants (staff_user_id, agency_id, level) values
  ('00000000-0000-4000-8000-00000000a002', '00000000-0000-4000-8000-00000000b001', 'manage'),
  ('00000000-0000-4000-8000-00000000a003', '00000000-0000-4000-8000-00000000b001', 'work'),
  ('00000000-0000-4000-8000-00000000a007', '00000000-0000-4000-8000-00000000b001', 'work');
insert into public.staff_grants (staff_user_id, account_id, level) values
  ('00000000-0000-4000-8000-00000000a005', '00000000-0000-4000-8000-00000000c001', 'work'),
  ('00000000-0000-4000-8000-00000000a006', '00000000-0000-4000-8000-00000000c001', 'manage');

-- The design's who-can-do-what table (section 6), written out independently of the migration.
create table t.expected_perms (role text, action text, allowed boolean);
insert into t.expected_perms values
  ('admin','view_internal',true), ('admin','view_am_only_tasks',true), ('admin','edit_internal_work',true),
  ('admin','edit_client_status',true), ('admin','post_client_comment',true), ('admin','assign_and_set_due',true),
  ('admin','manage_forms_and_recurrence',true), ('admin','manage_staff_and_grants',true),
  ('account_manager','view_internal',true), ('account_manager','view_am_only_tasks',true),
  ('account_manager','edit_internal_work',true), ('account_manager','edit_client_status',true),
  ('account_manager','post_client_comment',true), ('account_manager','assign_and_set_due',true),
  ('account_manager','manage_forms_and_recurrence',false), ('account_manager','manage_staff_and_grants',false),
  ('ads_manager','view_internal',true), ('ads_manager','view_am_only_tasks',false),
  ('ads_manager','edit_internal_work',true), ('ads_manager','edit_client_status',true),
  ('ads_manager','post_client_comment',true), ('ads_manager','assign_and_set_due',false),
  ('ads_manager','manage_forms_and_recurrence',false), ('ads_manager','manage_staff_and_grants',false);

-- Shortcuts for switching identity.
\set as_anon    'reset role; select set_config(''request.jwt.claims'', '''', true); set local role anon;'
\set as_agency  'reset role; select t.as_user(''00000000-0000-4000-8000-00000000a008''); set local role authenticated;'
\set as_admin   'reset role; select t.as_user(''00000000-0000-4000-8000-00000000a001''); set local role authenticated;'
\set as_am_mgr  'reset role; select t.as_user(''00000000-0000-4000-8000-00000000a002''); set local role authenticated;'
\set as_am_work 'reset role; select t.as_user(''00000000-0000-4000-8000-00000000a003''); set local role authenticated;'
\set as_ads_0   'reset role; select t.as_user(''00000000-0000-4000-8000-00000000a004''); set local role authenticated;'
\set as_ads_c   'reset role; select t.as_user(''00000000-0000-4000-8000-00000000a005''); set local role authenticated;'
\set as_ads_m   'reset role; select t.as_user(''00000000-0000-4000-8000-00000000a006''); set local role authenticated;'
\set as_inactive 'reset role; select t.as_user(''00000000-0000-4000-8000-00000000a007''); set local role authenticated;'

-- ---------------------------------------------------------------------------------------
-- A. The migration only ADDS things (checked as the database owner)
-- ---------------------------------------------------------------------------------------
reset role;

-- Deliberate exception: migration 0047 replaces the workspace's own service_template_items table with
-- a read-only view over shared templates, so that table's rules go with it.
-- zz_shared_templates_checks.sql proves who can read and write templates now.
select t.ok('every pre-existing policy is still there, unchanged',
  (select count(*) from t.policy_before b
   where b.tablename <> 'service_template_items' and not exists (
     select 1 from pg_policies p
     where p.schemaname = 'public' and p.tablename = b.tablename and p.policyname = b.policyname
       and p.cmd = b.cmd and p.roles::text = b.roles
       and coalesce(p.qual, '') = b.qual and coalesce(p.with_check, '') = b.with_check)) = 0);

-- One deliberate exception: migration 0046 adds a read-only rule to account_files (the workspace's own
-- table) so the team's account quick view works. zz_account_profile_checks.sql proves what it allows.
select t.ok('no policy was added to any table that existed before (agencies, accounts and the rest are untouched)',
  (select count(*) from pg_policies p
   where p.schemaname = 'public' and p.tablename in (select relname from t.table_before)
     and p.policyname <> 'account_files_team_read'
     and p.tablename not in ('service_template_items', 'work_templates', 'work_template_items')) =
  (select count(*) from t.policy_before where policyname <> 'account_files_team_read'
     and tablename not in ('service_template_items', 'work_templates', 'work_template_items')));

-- One deliberate exception: migration 0030 re-creates project_internal_guard() with a single extra
-- rule (the system's own writes after a completed cycle). projects_checks.sql still proves every
-- original rule of that guard behaves as before.
-- Another: migration 0038 makes handle_new_user() skip the agency for an invited team member.
-- team_member_checks.sql proves an ordinary sign-up still gets its agency.
-- And 0039 stops intake answers announcing themselves; team_notification_checks.sql covers it.
-- And 0040 lets the PPC price versions share a schedule; template_key_checks.sql covers it.
-- And 0047 stops a form publish unlinking a service that waits for a draft; zz_shared_templates_checks.sql.
-- And 0057 announces new monthly services too; team_notification_checks.sql covers it.
-- And 0053 corrects who claim_team_emails() covers; team_email_checks.sql covers both.
-- And 0052 lets the daily job raise the due-today alerts; team_email_checks.sql covers it.
select t.ok('every pre-existing function has identical code',
  (select count(*) from t.function_before b
   where b.sig not like '%project_internal_guard%' and b.sig not like '%handle_new_user%' and b.sig not like '%team_notif_on_message()%' and b.sig not like '%projects_setup_recurrence%' and b.sig not like '%set_work_recurrence%' and b.sig not like '%complete_work_cycle%' and b.sig not like '%schedule_next_after%' and b.sig not like '%first_scheduled_on_or_after%' and b.sig not like '%team_publish_form%' and b.sig not like '%team_notif_due_today%' and b.sig not like '%claim_team_emails%' and b.sig not like '%team_notif_on_request%' and not exists (
     select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.oid::regprocedure::text = b.sig
       and md5(pg_get_functiondef(p.oid)) = b.h)) = 0);

select t.ok('every pre-existing table keeps its row-security setting',
  (select count(*) from t.table_before b
   join pg_class c on c.relname = b.relname and c.relnamespace = 'public'::regnamespace
   where c.relrowsecurity is distinct from b.relrowsecurity and b.relname <> 'service_template_items') = 0);

select t.ok('the three new tables have row security switched on',
  (select count(*) from pg_class
   where oid in ('public.staff'::regclass, 'public.staff_grants'::regclass, 'public.role_permissions'::regclass)
     and relrowsecurity) = 3);

select t.ok('every new helper function pins its search_path (a known attack on security-definer functions)',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('app_staff_role','app_is_admin','app_staff_can','app_staff_sees_agency',
                       'app_staff_sees_account','app_staff_manages_account',
                       'team_visible_agencies','team_visible_accounts','staff_guard')
     and (p.prosecdef is not true or coalesce(p.proconfig::text, '') not like '%search_path%')) = 0);

select t.ok('admins who already have a login were carried into staff as admins',
  not exists (
    select 1 from public.admins a
    join auth.users u on lower(u.email) = lower(a.email)
    left join public.staff s on s.user_id = u.id and s.role = 'admin'
    where s.user_id is null));

select t.ok('role_permissions matches the design table exactly (24 rows, no differences either way)',
  (select count(*) from public.role_permissions) = 24
  and not exists (select role, action, allowed from public.role_permissions
                  except select role, action, allowed from t.expected_perms)
  and not exists (select role, action, allowed from t.expected_perms
                  except select role, action, allowed from public.role_permissions));

-- Data rules (as the database owner)
select t.ok('a grant with two scopes is refused',
  t.fails($q$insert into public.staff_grants (staff_user_id, agency_id, account_id, level) values
    ('00000000-0000-4000-8000-00000000a004','00000000-0000-4000-8000-00000000b001','00000000-0000-4000-8000-00000000c001','work')$q$, '23514'));
select t.ok('a grant with no scope is refused',
  t.fails($q$insert into public.staff_grants (staff_user_id, level) values ('00000000-0000-4000-8000-00000000a004','work')$q$, '23514'));
select t.ok('a grant with an unknown level is refused',
  t.fails($q$insert into public.staff_grants (staff_user_id, agency_id, level) values
    ('00000000-0000-4000-8000-00000000a004','00000000-0000-4000-8000-00000000b002','owner')$q$, '23514'));
select t.ok('the same grant cannot be added twice',
  t.fails($q$insert into public.staff_grants (staff_user_id, agency_id, level) values
    ('00000000-0000-4000-8000-00000000a002','00000000-0000-4000-8000-00000000b001','work')$q$, '23505'));
select t.ok('a staff member with an unknown role is refused',
  t.fails($q$insert into public.staff (user_id, display_name, role) values
    ('00000000-0000-4000-8000-00000000a008','Nobody','superuser')$q$, '23514'));
select t.ok('a staff member with a blank name is refused',
  t.fails($q$insert into public.staff (user_id, display_name, role) values
    ('00000000-0000-4000-8000-00000000a008','   ','admin')$q$, '23514'));

-- Cleaning up: deleting an agency removes its grants; deleting a login removes its staff row.
insert into public.agencies (id, name) values ('00000000-0000-4000-8000-00000000b0ff', 'ZZ Temp Agency');
insert into public.staff_grants (staff_user_id, agency_id, level)
  values ('00000000-0000-4000-8000-00000000a004', '00000000-0000-4000-8000-00000000b0ff', 'work');
delete from public.agencies where id = '00000000-0000-4000-8000-00000000b0ff';
select t.ok('deleting an agency also removes the grants on it',
  not exists (select 1 from public.staff_grants where agency_id = '00000000-0000-4000-8000-00000000b0ff'));

insert into auth.users (id, email, raw_user_meta_data)
  values ('00000000-0000-4000-8000-00000000a0ff', 't-temp@example.invalid', '{}');
insert into public.staff (user_id, display_name, role) values ('00000000-0000-4000-8000-00000000a0ff', 'Temp', 'ads_manager');
delete from auth.users where id = '00000000-0000-4000-8000-00000000a0ff';
select t.ok('deleting a login also removes its staff row',
  not exists (select 1 from public.staff where user_id = '00000000-0000-4000-8000-00000000a0ff'));

-- ---------------------------------------------------------------------------------------
-- B. Anonymous visitors (not signed in) get nothing
-- ---------------------------------------------------------------------------------------
:as_anon
select t.ok('anonymous: cannot read staff',            t.n('select 1 from public.staff') = -1);
select t.ok('anonymous: cannot read grants',           t.n('select 1 from public.staff_grants') = -1);
select t.ok('anonymous: cannot read role permissions', t.n('select 1 from public.role_permissions') = -1);
select t.ok('anonymous: cannot list agencies for the team screen',
  t.fails('select * from public.team_visible_agencies()', '42501'));
select t.ok('anonymous: cannot ask who is an admin',
  t.fails('select public.app_is_admin()', '42501'));

-- ---------------------------------------------------------------------------------------
-- C. An agency login (a customer, not staff): sees none of the team data, and its own pages still work
-- ---------------------------------------------------------------------------------------
:as_agency
select t.ok('agency login: sees no staff rows',            t.n('select 1 from public.staff') = 0);
select t.ok('agency login: sees no grants',                t.n('select 1 from public.staff_grants') = 0);
select t.ok('agency login: sees no role permissions',      t.n('select 1 from public.role_permissions') = 0);
select t.ok('agency login: team agency list is empty',     t.n('select 1 from public.team_visible_agencies()') = 0);
select t.ok('agency login: team client list is empty',     t.n('select 1 from public.team_visible_accounts()') = 0);
select t.ok('agency login: is not staff',                  public.app_staff_role() is null);
select t.ok('agency login: cannot make themselves staff',
  t.fails($q$insert into public.staff (user_id, display_name, role) values
    ('00000000-0000-4000-8000-00000000a008','Me','admin')$q$, '42501'));
select t.ok('agency login: cannot give themselves access',
  t.fails($q$insert into public.staff_grants (staff_user_id, agency_id, level) values
    ('00000000-0000-4000-8000-00000000a008','00000000-0000-4000-8000-00000000b002','manage')$q$, '42501'));
select t.ok('agency login: their own agency page still works (exactly 1 agency, existing rule unchanged)',
  t.n('select 1 from public.agencies') = 1);
select t.ok('agency login: their own clients still work (exactly 2, existing rule unchanged)',
  t.n('select 1 from public.accounts') = 2);

-- ---------------------------------------------------------------------------------------
-- D. Admin
-- ---------------------------------------------------------------------------------------
:as_admin
select t.ok('admin: is an admin',                       public.app_staff_role() = 'admin' and public.app_is_admin());
select t.ok('admin: sees every staff member',           t.n('select 1 from public.staff') >= 9);
select t.ok('admin: sees both test agencies',
  t.n($q$select 1 from public.team_visible_agencies() where id in
    ('00000000-0000-4000-8000-00000000b001','00000000-0000-4000-8000-00000000b002')$q$) = 2);
select t.ok('admin: sees all three test clients',
  t.n($q$select 1 from public.team_visible_accounts() where id in
    ('00000000-0000-4000-8000-00000000c001','00000000-0000-4000-8000-00000000c002','00000000-0000-4000-8000-00000000c003')$q$) = 3);
select t.ok('admin: can do everything in the permissions table',
  public.app_staff_can('manage_staff_and_grants') and public.app_staff_can('manage_forms_and_recurrence')
  and public.app_staff_can('view_am_only_tasks'));
select t.ok('admin: can add a grant',
  t.changed($q$insert into public.staff_grants (staff_user_id, agency_id, level) values
    ('00000000-0000-4000-8000-00000000a004','00000000-0000-4000-8000-00000000b002','work')$q$) = 1);
select t.ok('admin: can remove that grant',
  t.changed($q$delete from public.staff_grants where staff_user_id = '00000000-0000-4000-8000-00000000a004'$q$) = 1);
-- Staff management as a signed-in admin (through the rules, not as the database owner).
select t.ok('admin: can add a staff member',
  t.changed($q$insert into public.staff (user_id, display_name, role) values
    ('00000000-0000-4000-8000-00000000a008', 'Temp Staff', 'ads_manager')$q$) = 1);
select t.ok('admin: can change a staff member''s role',
  t.changed($q$update public.staff set role = 'account_manager' where user_id = '00000000-0000-4000-8000-00000000a008'$q$) = 1);
select t.ok('admin: can remove a staff member (the lock-out guard does not get in the way of ordinary removals)',
  t.changed($q$delete from public.staff where user_id = '00000000-0000-4000-8000-00000000a008'$q$) = 1);

-- ---------------------------------------------------------------------------------------
-- E. Account manager with a MANAGE grant on agency A
-- ---------------------------------------------------------------------------------------
:as_am_mgr
select t.ok('account manager: has the account manager role and is not an admin',
  public.app_staff_role() = 'account_manager' and not public.app_is_admin());
select t.ok('account manager: team agency list has exactly agency A and nothing else (not even their own personal agency)',
  t.n('select 1 from public.team_visible_agencies()') = 1
  and t.n($q$select 1 from public.team_visible_agencies() where id = '00000000-0000-4000-8000-00000000b001'$q$) = 1);
select t.ok('account manager: sees A1 and A2 but not B1',
  t.n($q$select 1 from public.team_visible_accounts() where id in
    ('00000000-0000-4000-8000-00000000c001','00000000-0000-4000-8000-00000000c002')$q$) = 2
  and t.n($q$select 1 from public.team_visible_accounts() where id = '00000000-0000-4000-8000-00000000c003'$q$) = 0);
select t.ok('account manager: sees only their own staff row and their own grant',
  t.n('select 1 from public.staff') = 1 and t.n('select 1 from public.staff_grants') = 1);
select t.ok('account manager: can read the permissions table (24 rows)',
  t.n('select 1 from public.role_permissions') = 24);
select t.ok('account manager: may view the internal side, the monthly audit task, and change client status',
  public.app_staff_can('view_internal') and public.app_staff_can('view_am_only_tasks')
  and public.app_staff_can('edit_client_status') and public.app_staff_can('assign_and_set_due'));
select t.ok('account manager: may NOT manage forms/recurrence or staff',
  not public.app_staff_can('manage_forms_and_recurrence') and not public.app_staff_can('manage_staff_and_grants'));
select t.ok('account manager with a manage grant: can assign inside agency A, not agency B',
  public.app_staff_manages_account('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000b001')
  and not public.app_staff_manages_account('00000000-0000-4000-8000-00000000c003', '00000000-0000-4000-8000-00000000b002'));
select t.ok('account manager: cannot add staff',
  t.fails($q$insert into public.staff (user_id, display_name, role) values
    ('00000000-0000-4000-8000-00000000a008','X','admin')$q$, '42501'));
select t.ok('account manager: cannot give anyone access',
  t.fails($q$insert into public.staff_grants (staff_user_id, agency_id, level) values
    ('00000000-0000-4000-8000-00000000a004','00000000-0000-4000-8000-00000000b001','manage')$q$, '42501'));
select t.ok('account manager: cannot change the permissions table',
  t.changed('update public.role_permissions set allowed = true') = 0);
select t.ok('account manager: cannot change or remove staff',
  t.changed($q$update public.staff set role = 'admin'$q$) = 0 and t.changed('delete from public.staff') = 0);
select t.ok('account manager: cannot widen or delete their own grants',
  t.changed($q$update public.staff_grants set agency_id = '00000000-0000-4000-8000-00000000b002'$q$) = 0
  and t.changed('delete from public.staff_grants') = 0);

-- ---------------------------------------------------------------------------------------
-- F. Account manager with only a WORK grant: sees the agency but cannot assign
-- ---------------------------------------------------------------------------------------
:as_am_work
select t.ok('account manager (work grant): sees agency A and its clients',
  t.n($q$select 1 from public.team_visible_agencies() where id = '00000000-0000-4000-8000-00000000b001'$q$) = 1
  and t.n('select 1 from public.team_visible_accounts()') = 2);
select t.ok('account manager (work grant): the role allows assigning, but without a manage grant they still cannot',
  public.app_staff_can('assign_and_set_due')
  and not public.app_staff_manages_account('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000b001'));

-- ---------------------------------------------------------------------------------------
-- G. Ads manager with NO grants: sees nothing
-- ---------------------------------------------------------------------------------------
:as_ads_0
select t.ok('ads manager (no grants): has the ads manager role',  public.app_staff_role() = 'ads_manager');
select t.ok('ads manager (no grants): sees no agencies and no clients',
  t.n('select 1 from public.team_visible_agencies()') = 0 and t.n('select 1 from public.team_visible_accounts()') = 0);
select t.ok('ads manager: may do task work and change client status (MVP setting), may NOT see the monthly audit task',
  public.app_staff_can('view_internal') and public.app_staff_can('edit_internal_work')
  and public.app_staff_can('edit_client_status') and public.app_staff_can('post_client_comment')
  and not public.app_staff_can('view_am_only_tasks'));
select t.ok('ads manager: may NOT assign people, manage forms/recurrence, or manage staff',
  not public.app_staff_can('assign_and_set_due') and not public.app_staff_can('manage_forms_and_recurrence')
  and not public.app_staff_can('manage_staff_and_grants'));
select t.ok('ads manager: cannot see other staff or anyone else''s grants',
  t.n('select 1 from public.staff') = 1 and t.n('select 1 from public.staff_grants') = 0);

-- ---------------------------------------------------------------------------------------
-- H. Ads manager with a grant on ONE client: sees only that client
-- ---------------------------------------------------------------------------------------
:as_ads_c
select t.ok('ads manager (one client): sees exactly client A1, not A2 or B1',
  t.n('select 1 from public.team_visible_accounts()') = 1
  and t.n($q$select 1 from public.team_visible_accounts() where id = '00000000-0000-4000-8000-00000000c001'$q$) = 1);
select t.ok('ads manager (one client): sees only agency A''s name for labelling, not agency B',
  t.n('select 1 from public.team_visible_agencies()') = 1
  and t.n($q$select 1 from public.team_visible_agencies() where id = '00000000-0000-4000-8000-00000000b001'$q$) = 1);
select t.ok('ads manager (one client): a client grant does not open the agency''s other clients to assign',
  not public.app_staff_manages_account('00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000b001'));

-- ---------------------------------------------------------------------------------------
-- I. Ads manager with a MANAGE-level grant: the role still blocks assigning
-- ---------------------------------------------------------------------------------------
:as_ads_m
select t.ok('ads manager with a manage-level grant: still cannot assign (the role does not allow it)',
  not public.app_staff_manages_account('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000b001'));

-- ---------------------------------------------------------------------------------------
-- J. Inactive staff lose everything
-- ---------------------------------------------------------------------------------------
:as_inactive
select t.ok('inactive staff: have no role',                          public.app_staff_role() is null);
select t.ok('inactive staff: see no agencies or clients',
  t.n('select 1 from public.team_visible_agencies()') = 0 and t.n('select 1 from public.team_visible_accounts()') = 0);
select t.ok('inactive staff: cannot read the permissions table',     t.n('select 1 from public.role_permissions') = 0);
select t.ok('inactive staff: cannot do anything in the permissions table',
  not public.app_staff_can('view_internal') and not public.app_staff_can('edit_client_status'));

-- ---------------------------------------------------------------------------------------
-- K. Permissions are settings: flip one row and behaviour changes, then flip it back
-- ---------------------------------------------------------------------------------------
:as_admin
select t.ok('admin: can change a permission (stop ads managers changing the client status)',
  t.changed($q$update public.role_permissions set allowed = false where role = 'ads_manager' and action = 'edit_client_status'$q$) = 1);
:as_ads_0
select t.ok('after that one change, an ads manager can no longer change client status (nothing was rewritten)',
  not public.app_staff_can('edit_client_status') and public.app_staff_can('edit_internal_work'));
:as_admin
select t.ok('admin: can put it back',
  t.changed($q$update public.role_permissions set allowed = true where role = 'ads_manager' and action = 'edit_client_status'$q$) = 1);
:as_ads_0
select t.ok('and an ads manager can change client status again',
  public.app_staff_can('edit_client_status'));

-- Assigning needs BOTH the role permission and a manage grant.
:as_admin
select t.ok('admin: allows ads managers to assign (a settings change)',
  t.changed($q$update public.role_permissions set allowed = true where role = 'ads_manager' and action = 'assign_and_set_due'$q$) = 1);
:as_ads_m
select t.ok('with the permission on, the ads manager holding a MANAGE grant can now assign on that client',
  public.app_staff_manages_account('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000b001'));
:as_ads_c
select t.ok('with the permission on, the ads manager holding only a WORK grant still cannot',
  not public.app_staff_manages_account('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000b001'));

-- ---------------------------------------------------------------------------------------
-- L. Lock-out protection (as the database owner)
-- ---------------------------------------------------------------------------------------
reset role;
select t.ok('cannot deactivate every admin at once',
  t.fails($q$update public.staff set active = false where role = 'admin'$q$, 'P0001'));
select t.ok('cannot demote every admin at once',
  t.fails($q$update public.staff set role = 'ads_manager' where role = 'admin'$q$, 'P0001'));
select t.ok('cannot delete every admin at once',
  t.fails($q$delete from public.staff where role = 'admin'$q$, 'P0001'));
select t.ok('after those refusals, the admins are all still active',
  (select count(*) from public.staff where role = 'admin' and active) >= 2);
select t.ok('a staff row cannot be moved to a different login',
  t.fails($q$update public.staff set user_id = '00000000-0000-4000-8000-00000000a008'
             where user_id = '00000000-0000-4000-8000-00000000a003'$q$, 'P0001'));
select t.ok('one admin can still be removed while another remains',
  t.changed($q$delete from public.staff where user_id = '00000000-0000-4000-8000-00000000a009'$q$) = 1);
