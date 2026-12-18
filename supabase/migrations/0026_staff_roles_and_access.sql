-- 0026_staff_roles_and_access.sql
--
-- Team workspace, build step 1: staff, roles, access grants, and the database rules that
-- enforce them. See docs/projects/clickup-replacement/data-model-design.md (sections 4 and 6).
--
-- ADDITIVE ONLY. It adds new tables and functions. It does NOT alter any existing table,
-- policy, trigger or function, so everything agencies see today is unchanged. In particular
-- it adds NO policy to `agencies` or `accounts`: those policies also drive each agency's own
-- dashboard, and widening them would let a staff member who is also an agency owner see other
-- agencies' clients inside the agency pages. The team workspace reads agencies and clients
-- through the scoped functions `team_visible_agencies()` and `team_visible_accounts()` below.
--
-- Not built here (later steps): projects, comments, recurrence, audit log, forms.
--
-- Rollback (everything this file creates; safe because nothing else depends on it yet):
--   drop function if exists public.team_visible_accounts(), public.team_visible_agencies(),
--     public.app_staff_manages_account(uuid, uuid), public.app_staff_sees_account(uuid, uuid),
--     public.app_staff_sees_agency(uuid), public.app_staff_can(text), public.app_is_admin(),
--     public.app_staff_role();
--   drop table if exists public.staff_grants, public.role_permissions, public.staff;
--   drop function if exists public.staff_guard();

-- ---------------------------------------------------------------------------------------
-- 1. Staff: one row per Good Idea team member, tied to a login.
-- ---------------------------------------------------------------------------------------
create table public.staff (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) > 0),
  role         text not null check (role in ('admin', 'account_manager', 'ads_manager')),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

comment on table public.staff is
  'Good Idea team members. Role decides what they can do; staff_grants decides which agencies, clients or projects they can see.';

-- ---------------------------------------------------------------------------------------
-- 2. Access grants: which agency, client or project a staff member can see.
--    Exactly one of agency_id / account_id / project_id is set. (An account is a client.)
--    project_id has no foreign key yet because projects do not exist until the next step.
-- ---------------------------------------------------------------------------------------
create table public.staff_grants (
  id            uuid primary key default gen_random_uuid(),
  staff_user_id uuid not null references public.staff (user_id) on delete cascade,
  agency_id     uuid references public.agencies (id) on delete cascade,
  account_id    uuid references public.accounts (id) on delete cascade,
  project_id    uuid,
  level         text not null check (level in ('work', 'manage')),
  created_at    timestamptz not null default now(),
  created_by    uuid references auth.users (id) on delete set null,
  constraint staff_grants_exactly_one_scope check (num_nonnulls(agency_id, account_id, project_id) = 1)
);

create unique index staff_grants_agency_uq  on public.staff_grants (staff_user_id, agency_id)  where agency_id  is not null;
create unique index staff_grants_account_uq on public.staff_grants (staff_user_id, account_id) where account_id is not null;
create unique index staff_grants_project_uq on public.staff_grants (staff_user_id, project_id) where project_id is not null;

comment on table public.staff_grants is
  'work = see and update inside the scope. manage = also assign people and set due dates (only roles allowed assign_and_set_due can use it).';

-- ---------------------------------------------------------------------------------------
-- 3. Role permissions: the role-by-action table from design section 6, kept as DATA so a
--    change later (for example stopping ads managers from changing the client status) is one
--    row, not a rewrite. Admins can always do everything regardless of these rows.
-- ---------------------------------------------------------------------------------------
create table public.role_permissions (
  role    text not null check (role in ('admin', 'account_manager', 'ads_manager')),
  action  text not null check (action in (
            'view_internal',                -- see the internal side of a project
            'view_am_only_tasks',           -- see account-manager-only tasks (the monthly audit)
            'edit_internal_work',           -- internal status, checklist, notes
            'edit_client_status',           -- client status and client due date
            'post_client_comment',          -- comment to the client
            'assign_and_set_due',           -- assign people, set due dates (also needs a manage grant)
            'manage_forms_and_recurrence',  -- form builder and recurrence settings
            'manage_staff_and_grants'       -- add staff, change roles and grants
          )),
  allowed boolean not null,
  primary key (role, action)
);

insert into public.role_permissions (role, action, allowed) values
  ('admin',           'view_internal',               true),
  ('admin',           'view_am_only_tasks',          true),
  ('admin',           'edit_internal_work',          true),
  ('admin',           'edit_client_status',          true),
  ('admin',           'post_client_comment',         true),
  ('admin',           'assign_and_set_due',          true),
  ('admin',           'manage_forms_and_recurrence', true),
  ('admin',           'manage_staff_and_grants',     true),

  ('account_manager', 'view_internal',               true),
  ('account_manager', 'view_am_only_tasks',          true),
  ('account_manager', 'edit_internal_work',          true),
  ('account_manager', 'edit_client_status',          true),
  ('account_manager', 'post_client_comment',         true),
  ('account_manager', 'assign_and_set_due',          true),
  ('account_manager', 'manage_forms_and_recurrence', false),   -- D3: admin only
  ('account_manager', 'manage_staff_and_grants',     false),

  ('ads_manager',     'view_internal',               true),
  ('ads_manager',     'view_am_only_tasks',          false),   -- D5: the audit is not for ads managers
  ('ads_manager',     'edit_internal_work',          true),
  ('ads_manager',     'edit_client_status',          true),    -- MVP only (D2): expected to tighten later
  ('ads_manager',     'post_client_comment',         true),
  ('ads_manager',     'assign_and_set_due',          false),
  ('ads_manager',     'manage_forms_and_recurrence', false),
  ('ads_manager',     'manage_staff_and_grants',     false);

-- ---------------------------------------------------------------------------------------
-- 4. Guard: there must always be at least one active admin, and a staff row cannot be
--    re-pointed at a different login. Stops an accidental lock-out.
-- ---------------------------------------------------------------------------------------
create function public.staff_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'A staff row cannot be moved to a different login.';
  end if;

  if (tg_op = 'DELETE' and old.role = 'admin' and old.active)
     or (tg_op = 'UPDATE' and old.role = 'admin' and old.active and not (new.role = 'admin' and new.active)) then
    if not exists (
      select 1 from public.staff s
      where s.role = 'admin' and s.active and s.user_id <> old.user_id
    ) then
      raise exception 'There must always be at least one active admin.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger staff_guard
  before update or delete on public.staff
  for each row execute function public.staff_guard();

-- ---------------------------------------------------------------------------------------
-- 5. Helper functions. SECURITY DEFINER so they can read staff and staff_grants without the
--    caller needing access to those tables, and so the rules on those tables cannot loop.
--    They only ever look at the CURRENT login (auth.uid()), so they leak nothing.
-- ---------------------------------------------------------------------------------------

-- The caller's staff role, or null if they are not active staff.
create function public.app_staff_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.role from public.staff s where s.user_id = auth.uid() and s.active
$$;

create function public.app_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.app_staff_role() = 'admin', false)
$$;

-- Can the caller do this action? Admins always can (they cannot lock themselves out of
-- their own settings); everyone else follows role_permissions.
create function public.app_staff_can(p_action text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.app_is_admin()
    or exists (
      select 1 from public.role_permissions rp
      where rp.role = public.app_staff_role()
        and rp.action = p_action
        and rp.allowed
    ),
    false)
$$;

-- Can the caller see this agency? Admin: all. Otherwise only with a grant on the agency.
create function public.app_staff_sees_agency(p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.app_is_admin()
    or exists (
      select 1
      from public.staff_grants g
      join public.staff s on s.user_id = g.staff_user_id
      where g.staff_user_id = auth.uid() and s.active
        and g.agency_id = p_agency
    ),
    false)
$$;

-- Can the caller see this client? Admin: all. Otherwise a grant on the client itself or on
-- its agency.
create function public.app_staff_sees_account(p_account uuid, p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.app_is_admin()
    or exists (
      select 1
      from public.staff_grants g
      join public.staff s on s.user_id = g.staff_user_id
      where g.staff_user_id = auth.uid() and s.active
        and (g.account_id = p_account or g.agency_id = p_agency)
    ),
    false)
$$;

-- Can the caller assign people and set due dates for this client? Needs BOTH the role
-- permission and a "manage" grant covering the client (admins always can).
create function public.app_staff_manages_account(p_account uuid, p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.app_is_admin()
    or (
      public.app_staff_can('assign_and_set_due')
      and exists (
        select 1
        from public.staff_grants g
        join public.staff s on s.user_id = g.staff_user_id
        where g.staff_user_id = auth.uid() and s.active
          and g.level = 'manage'
          and (g.account_id = p_account or g.agency_id = p_agency)
      )
    ),
    false)
$$;

-- ---------------------------------------------------------------------------------------
-- 6. Scoped read paths for the team workspace. They return only safe columns (no Stripe
--    customer id, no ClickUp ids) and only what the caller's grants allow. An agency login
--    gets nothing from them. The agency pages keep using the tables directly, unchanged.
-- ---------------------------------------------------------------------------------------
create function public.team_visible_agencies()
returns table (id uuid, name text, archived boolean, created_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  -- An agency is listed if the caller has full access to it, OR holds a grant on one of its
  -- clients (so the team screen can label that client with its agency's name). The second
  -- case shows the agency's name only; it does not open the agency's other clients.
  select a.id, a.name, a.archived, a.created_at
  from public.agencies a
  where public.app_staff_sees_agency(a.id)
     or exists (
       select 1
       from public.staff_grants g
       join public.staff s on s.user_id = g.staff_user_id
       join public.accounts c on c.id = g.account_id
       where g.staff_user_id = auth.uid() and s.active
         and c.agency_id = a.id
     )
$$;

create function public.team_visible_accounts()
returns table (id uuid, agency_id uuid, name text, website text, archived boolean, created_at timestamptz, logo_url text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id, c.agency_id, c.name, c.website, c.archived, c.created_at, c.logo_url
  from public.accounts c
  where public.app_staff_sees_account(c.id, c.agency_id)
$$;

-- ---------------------------------------------------------------------------------------
-- 7. Row rules on the new tables.
--    Only signed-in users can touch them at all; anonymous visitors get nothing. Agency
--    logins match no policy, so they see nothing. Staff see their own row and grants; only
--    admins can change anything.
-- ---------------------------------------------------------------------------------------
alter table public.staff            enable row level security;
alter table public.staff_grants     enable row level security;
alter table public.role_permissions enable row level security;

revoke all on public.staff, public.staff_grants, public.role_permissions from anon, public;
grant select, insert, update, delete on public.staff, public.staff_grants, public.role_permissions to authenticated;

create policy "staff: see own row, admins see all"
  on public.staff for select to authenticated
  using (user_id = auth.uid() or public.app_is_admin());
create policy "staff: admins add"
  on public.staff for insert to authenticated
  with check (public.app_is_admin());
create policy "staff: admins change"
  on public.staff for update to authenticated
  using (public.app_is_admin()) with check (public.app_is_admin());
create policy "staff: admins remove"
  on public.staff for delete to authenticated
  using (public.app_is_admin());

create policy "grants: see own, admins see all"
  on public.staff_grants for select to authenticated
  using (staff_user_id = auth.uid() or public.app_is_admin());
create policy "grants: admins add"
  on public.staff_grants for insert to authenticated
  with check (public.app_is_admin());
create policy "grants: admins change"
  on public.staff_grants for update to authenticated
  using (public.app_is_admin()) with check (public.app_is_admin());
create policy "grants: admins remove"
  on public.staff_grants for delete to authenticated
  using (public.app_is_admin());

create policy "permissions: active staff can read"
  on public.role_permissions for select to authenticated
  using (public.app_staff_role() is not null);
create policy "permissions: admins add"
  on public.role_permissions for insert to authenticated
  with check (public.app_is_admin());
create policy "permissions: admins change"
  on public.role_permissions for update to authenticated
  using (public.app_is_admin()) with check (public.app_is_admin());
create policy "permissions: admins remove"
  on public.role_permissions for delete to authenticated
  using (public.app_is_admin());

-- Function access: signed-in users only (the rules above call these as the signed-in user).
revoke all on function
  public.app_staff_role(), public.app_is_admin(), public.app_staff_can(text),
  public.app_staff_sees_agency(uuid), public.app_staff_sees_account(uuid, uuid),
  public.app_staff_manages_account(uuid, uuid),
  public.team_visible_agencies(), public.team_visible_accounts(),
  public.staff_guard()
  from public, anon;
grant execute on function
  public.app_staff_role(), public.app_is_admin(), public.app_staff_can(text),
  public.app_staff_sees_agency(uuid), public.app_staff_sees_account(uuid, uuid),
  public.app_staff_manages_account(uuid, uuid),
  public.team_visible_agencies(), public.team_visible_accounts()
  to authenticated;

-- ---------------------------------------------------------------------------------------
-- 8. Carry today's admins over. Each admin who already has a login becomes an admin staff
--    member. (The app's admin gate keeps reading `admins` until a later step switches it
--    over; until then, keep the two lists in step when adding an admin.)
-- ---------------------------------------------------------------------------------------
insert into public.staff (user_id, display_name, role)
select u.id,
       coalesce(nullif(btrim(u.raw_user_meta_data ->> 'name'), ''), split_part(u.email, '@', 1)),
       'admin'
from public.admins a
join auth.users u on lower(u.email) = lower(a.email)
on conflict (user_id) do nothing;
