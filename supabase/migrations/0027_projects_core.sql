-- 0027_projects_core.sql
--
-- Team workspace, build step 2: projects (one project, two sides), statuses, internal
-- assignees, and the access rules around them. See
-- docs/projects/clickup-replacement/data-model-design.md (sections 3, 4, 5, 6).
--
-- ADDITIVE ONLY: new tables and functions. No existing table, policy or function changes
-- (the one touch to an earlier table: staff_grants.project_id gets its foreign key to projects).
-- It depends on migration 0026 (staff, grants, role_permissions and their helpers).
--
-- THE WALL. A project is two tables so row rules can keep the conversations apart:
--   projects          the client-facing side. Agency users of that agency can read it.
--   project_internal  the internal side. Only staff can read it; there is NO agency policy,
--                     so an agency can never read it, even through a buggy query.
--
-- Server jobs (webhooks, imports) run with no signed-in user (auth.uid() is null). The
-- column guards below let those through, because they run with the server's own key.
--
-- Rollback (nothing else depends on these yet):
--   drop function if exists public.project_assignee_label(uuid), public.team_project_list(uuid),
--     public.team_staff_directory(), public.app_staff_manages_project(uuid),
--     public.app_staff_sees_project(uuid);
--   drop table if exists public.project_internal_assignees, public.project_internal,
--     public.projects, public.status_definitions;
--   drop function if exists public.project_internal_guard(), public.projects_create_internal(),
--     public.projects_guard();

-- ---------------------------------------------------------------------------------------
-- 1. Statuses. Two kinds: what the agency sees (client) and the team's own (internal).
--    Starts as ClickUp's (owner, D1). An admin can edit these later.
-- ---------------------------------------------------------------------------------------
create table public.status_definitions (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('client', 'internal')),
  key        text not null check (key ~ '^[a-z0-9_]+$'),
  label      text not null check (length(btrim(label)) > 0),
  sort_order integer not null,
  color      text not null default 'gray',
  is_done    boolean not null default false,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kind, key),
  unique (id, kind)
);

insert into public.status_definitions (kind, key, label, sort_order, color, is_done) values
  ('client',   'scoping',     'Scoping',     10, 'purple', false),
  ('client',   'to_do',       'To Do',       20, 'gray',   false),
  ('client',   'in_progress', 'In Progress', 30, 'blue',   false),
  ('client',   'ongoing',     'Ongoing',     40, 'teal',   false),
  ('client',   'reviewing',   'Reviewing',   50, 'amber',  false),
  ('client',   'complete',    'Complete',    60, 'green',  true),
  ('internal', 'to_do',       'To Do',       10, 'gray',   false),
  ('internal', 'in_progress', 'In Progress', 20, 'blue',   false),
  ('internal', 'complete',    'Complete',    30, 'green',  true);

-- ---------------------------------------------------------------------------------------
-- 2. Projects (client-facing side)
-- ---------------------------------------------------------------------------------------
create table public.projects (
  id                 uuid primary key default gen_random_uuid(),
  agency_id          uuid not null references public.agencies (id) on delete cascade,
  account_id         uuid not null references public.accounts (id) on delete cascade,
  title              text not null check (length(btrim(title)) > 0),
  service_key        text,
  client_status_kind text not null default 'client' check (client_status_kind = 'client'),
  client_status_id   uuid not null,
  client_due_date    date,
  -- The staff member the AGENCY sees on the project (normally the account manager).
  client_assignee    uuid references public.staff (user_id) on delete set null,
  -- When on, every client-visible comment is shown under the client_assignee's name.
  -- Only account managers and admins may change it (design section 6).
  comments_as_assignee boolean not null default false,
  credit_cost        integer check (credit_cost is null or credit_cost >= 0),
  service_request_id uuid references public.service_requests (id) on delete set null,
  legacy_clickup_client_task_id text,
  created_at         timestamptz not null default now(),
  created_by         uuid references auth.users (id) on delete set null,
  updated_at         timestamptz not null default now(),
  closed_at          timestamptz,
  foreign key (client_status_id, client_status_kind)
    references public.status_definitions (id, kind)
);

create index projects_agency_idx  on public.projects (agency_id);
create index projects_account_idx on public.projects (account_id);
create index projects_status_idx  on public.projects (client_status_id);
create unique index projects_legacy_client_task_uq
  on public.projects (legacy_clickup_client_task_id) where legacy_clickup_client_task_id is not null;

-- ---------------------------------------------------------------------------------------
-- 3. Internal side of a project: ONE row per project, staff only.
-- ---------------------------------------------------------------------------------------
create table public.project_internal (
  project_id           uuid primary key references public.projects (id) on delete cascade,
  internal_status_kind text not null default 'internal' check (internal_status_kind = 'internal'),
  internal_status_id   uuid not null,
  internal_due_date    date,
  legacy_clickup_internal_task_id text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (internal_status_id, internal_status_kind)
    references public.status_definitions (id, kind)
);

create unique index project_internal_legacy_task_uq
  on public.project_internal (legacy_clickup_internal_task_id) where legacy_clickup_internal_task_id is not null;

-- Who does the internal work (any staff member, any role: design D6). Only staff see this.
create table public.project_internal_assignees (
  project_id    uuid not null references public.projects (id) on delete cascade,
  staff_user_id uuid not null references public.staff (user_id) on delete cascade,
  assigned_at   timestamptz not null default now(),
  assigned_by   uuid references auth.users (id) on delete set null,
  primary key (project_id, staff_user_id)
);

create index project_internal_assignees_staff_idx on public.project_internal_assignees (staff_user_id);

-- Now that the table exists, grants on a single project get a real foreign key.
alter table public.staff_grants
  add constraint staff_grants_project_fk foreign key (project_id) references public.projects (id) on delete cascade;

-- ---------------------------------------------------------------------------------------
-- 4. Access helpers (SECURITY DEFINER, current login only, pinned search_path)
-- ---------------------------------------------------------------------------------------

-- Can the caller see this project? Admin: all. Otherwise: a grant on the project, its client
-- or its agency, OR being assigned to it (either side). Assignment gives access to that
-- project only.
create function public.app_staff_sees_project(p_project uuid)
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
      from public.projects p
      join public.staff s on s.user_id = auth.uid() and s.active
      where p.id = p_project
        and (
          p.client_assignee = auth.uid()
          or exists (select 1 from public.project_internal_assignees a
                     where a.project_id = p.id and a.staff_user_id = auth.uid())
          or exists (select 1 from public.staff_grants g
                     where g.staff_user_id = auth.uid()
                       and (g.project_id = p.id or g.account_id = p.account_id or g.agency_id = p.agency_id))
        )
    ),
    false)
$$;

-- Can the caller assign people and set due dates on this project? Needs the role permission
-- AND a manage grant covering the project (admins always can).
create function public.app_staff_manages_project(p_project uuid)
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
        from public.projects p
        join public.staff_grants g on g.staff_user_id = auth.uid() and g.level = 'manage'
        join public.staff s on s.user_id = g.staff_user_id and s.active
        where p.id = p_project
          and (g.project_id = p.id or g.account_id = p.account_id or g.agency_id = p.agency_id)
      )
    ),
    false)
$$;

-- ---------------------------------------------------------------------------------------
-- 5. Guards: defaults, bookkeeping, and the column-level rules RLS cannot express.
-- ---------------------------------------------------------------------------------------
create function public.projects_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_agency uuid;
  v_done   boolean;
begin
  select a.agency_id into v_agency from public.accounts a where a.id = new.account_id;
  if v_agency is distinct from new.agency_id then
    raise exception 'That client does not belong to that agency.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if new.client_status_id is null then
      select s.id into new.client_status_id
      from public.status_definitions s where s.kind = 'client' and s.key = 'to_do';
    end if;
    if auth.uid() is not null then
      new.created_by := auth.uid();
    end if;
    select s.is_done into v_done from public.status_definitions s where s.id = new.client_status_id;
    if coalesce(v_done, false) and new.closed_at is null then
      new.closed_at := now();
    end if;
    return new;
  end if;

  -- UPDATE
  new.id := old.id;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.updated_at := clock_timestamp();

  if new.client_status_id is distinct from old.client_status_id then
    select s.is_done into v_done from public.status_definitions s where s.id = new.client_status_id;
    new.closed_at := case when coalesce(v_done, false) then coalesce(old.closed_at, now()) else null end;
  elsif auth.uid() is not null then
    new.closed_at := old.closed_at;   -- closed_at follows the status; people cannot set it by hand
  end if;

  if auth.uid() is null then
    return new;   -- server jobs (webhooks, imports)
  end if;

  if public.app_staff_role() is null then
    raise exception 'Only team members can change a project.' using errcode = '42501';
  end if;

  if (new.agency_id is distinct from old.agency_id or new.account_id is distinct from old.account_id)
     and not public.app_is_admin() then
    raise exception 'Only an admin can move a project to another client.' using errcode = '42501';
  end if;

  if (new.client_status_id is distinct from old.client_status_id
      or new.client_due_date is distinct from old.client_due_date)
     and not public.app_staff_can('edit_client_status') then
    raise exception 'Your role cannot change the client status or due date.' using errcode = '42501';
  end if;

  if (new.title is distinct from old.title
      or new.client_assignee is distinct from old.client_assignee
      or new.service_key is distinct from old.service_key
      or new.credit_cost is distinct from old.credit_cost)
     and not public.app_staff_manages_project(old.id) then
    raise exception 'Only someone with manage access can change the title, assignee or cost.' using errcode = '42501';
  end if;

  if new.comments_as_assignee is distinct from old.comments_as_assignee
     and coalesce(public.app_staff_role(), '') not in ('admin', 'account_manager') then
    raise exception 'Only account managers and admins can switch comments-as-assignee.' using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger projects_guard
  before insert or update on public.projects
  for each row execute function public.projects_guard();

-- Every project gets its internal side automatically.
create function public.projects_create_internal()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.project_internal (project_id, internal_status_id)
  select new.id, s.id from public.status_definitions s where s.kind = 'internal' and s.key = 'to_do';
  return new;
end;
$$;

create trigger projects_create_internal
  after insert on public.projects
  for each row execute function public.projects_create_internal();

create function public.project_internal_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.project_id := old.project_id;
  new.created_at := old.created_at;
  new.updated_at := clock_timestamp();

  if auth.uid() is null then
    return new;
  end if;

  if new.internal_status_id is distinct from old.internal_status_id
     and not public.app_staff_can('edit_internal_work') then
    raise exception 'Your role cannot change the internal status.' using errcode = '42501';
  end if;

  if new.internal_due_date is distinct from old.internal_due_date
     and not public.app_staff_manages_project(old.project_id) then
    raise exception 'Only someone with manage access can set the internal due date.' using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger project_internal_guard
  before update on public.project_internal
  for each row execute function public.project_internal_guard();

-- ---------------------------------------------------------------------------------------
-- 6. Row rules
-- ---------------------------------------------------------------------------------------
alter table public.status_definitions         enable row level security;
alter table public.projects                   enable row level security;
alter table public.project_internal           enable row level security;
alter table public.project_internal_assignees enable row level security;

revoke all on public.status_definitions, public.projects, public.project_internal,
  public.project_internal_assignees from anon, public;
grant select, insert, update, delete on public.status_definitions, public.projects,
  public.project_internal, public.project_internal_assignees to authenticated;

-- Statuses: everyone signed in can read the client statuses (agencies show them); only staff
-- can read the internal ones. Only admins change them.
create policy "statuses: read client kinds, staff read all"
  on public.status_definitions for select to authenticated
  using (kind = 'client' or public.app_staff_role() is not null);
create policy "statuses: admins add"    on public.status_definitions for insert to authenticated
  with check (public.app_is_admin());
create policy "statuses: admins change" on public.status_definitions for update to authenticated
  using (public.app_is_admin()) with check (public.app_is_admin());
create policy "statuses: admins remove" on public.status_definitions for delete to authenticated
  using (public.app_is_admin());

-- Projects. Agency users read their own agency's projects. Staff read what their access allows.
create policy "projects: agency members read their own"
  on public.projects for select to authenticated
  using (agency_id in (select au.agency_id from public.agency_users au where au.user_id = auth.uid()));
create policy "projects: staff read what they can see"
  on public.projects for select to authenticated
  using (public.app_staff_sees_project(id));
create policy "projects: managers create"
  on public.projects for insert to authenticated
  with check (public.app_staff_manages_account(account_id, agency_id));
create policy "projects: staff update (the guard decides which fields)"
  on public.projects for update to authenticated
  using (public.app_staff_sees_project(id))
  with check (public.app_staff_sees_project(id));
create policy "projects: admins delete"
  on public.projects for delete to authenticated
  using (public.app_is_admin());

-- Internal side: staff only. NO agency policy exists, so agencies get nothing.
create policy "internal: staff read what they can see"
  on public.project_internal for select to authenticated
  using (public.app_staff_can('view_internal') and public.app_staff_sees_project(project_id));
create policy "internal: staff update (the guard decides which fields)"
  on public.project_internal for update to authenticated
  using (public.app_staff_can('edit_internal_work') and public.app_staff_sees_project(project_id))
  with check (public.app_staff_can('edit_internal_work') and public.app_staff_sees_project(project_id));

create policy "assignees: staff read what they can see"
  on public.project_internal_assignees for select to authenticated
  using (public.app_staff_can('view_internal') and public.app_staff_sees_project(project_id));
create policy "assignees: managers add"
  on public.project_internal_assignees for insert to authenticated
  with check (public.app_staff_manages_project(project_id));
create policy "assignees: managers remove"
  on public.project_internal_assignees for delete to authenticated
  using (public.app_staff_manages_project(project_id));

-- ---------------------------------------------------------------------------------------
-- 7. Read functions for the team screens (joined, safe columns, scoped to what the caller
--    may see). Agency logins get nothing from these.
-- ---------------------------------------------------------------------------------------

-- Names of active team members, for showing and choosing assignees. Active staff only.
create function public.team_staff_directory()
returns table (user_id uuid, display_name text, role text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.user_id, s.display_name, s.role
  from public.staff s
  where s.active and public.app_staff_role() is not null
$$;

-- One row per project the caller may see (or just p_project). Internal columns come back only
-- if the caller's role may view the internal side.
create function public.team_project_list(p_project uuid default null)
returns table (
  id uuid, agency_id uuid, agency_name text, account_id uuid, account_name text,
  title text, service_key text,
  client_status_id uuid, client_status_key text, client_status_label text, client_status_color text,
  client_status_sort integer, client_status_done boolean,
  client_due_date date, client_assignee uuid, client_assignee_name text,
  comments_as_assignee boolean, credit_cost integer,
  internal_status_id uuid, internal_status_key text, internal_status_label text, internal_status_color text,
  internal_due_date date, internal_assignees jsonb,
  created_at timestamptz, updated_at timestamptz, closed_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p.id, p.agency_id, ag.name, p.account_id, ac.name,
    p.title, p.service_key,
    cs.id, cs.key, cs.label, cs.color, cs.sort_order, cs.is_done,
    p.client_due_date, p.client_assignee, st.display_name,
    p.comments_as_assignee, p.credit_cost,
    isd.id, isd.key, isd.label, isd.color,
    pi.internal_due_date,
    case when public.app_staff_can('view_internal') then
      (select coalesce(jsonb_agg(jsonb_build_object('user_id', s2.user_id, 'name', s2.display_name, 'role', s2.role)
                                 order by s2.display_name), '[]'::jsonb)
       from public.project_internal_assignees a
       join public.staff s2 on s2.user_id = a.staff_user_id
       where a.project_id = p.id)
    else '[]'::jsonb end,
    p.created_at, p.updated_at, p.closed_at
  from public.projects p
  join public.agencies ag on ag.id = p.agency_id
  join public.accounts ac on ac.id = p.account_id
  join public.status_definitions cs on cs.id = p.client_status_id
  left join public.staff st on st.user_id = p.client_assignee
  left join public.project_internal pi
         on pi.project_id = p.id and public.app_staff_can('view_internal')
  left join public.status_definitions isd on isd.id = pi.internal_status_id
  where (p_project is null or p.id = p_project)
    and public.app_staff_sees_project(p.id)
$$;

-- What an AGENCY sees about the person assigned to its project: a name and a plain job title,
-- never a login id and never the internal assignees. Also works for staff who can see the project.
create function public.project_assignee_label(p_project uuid)
returns table (display_name text, role_title text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.display_name,
         case s.role when 'ads_manager' then 'Ads Manager'
                     when 'account_manager' then 'Account Manager'
                     else 'Good Idea Team' end
  from public.projects p
  join public.staff s on s.user_id = p.client_assignee
  where p.id = p_project
    and (
      p.agency_id in (select au.agency_id from public.agency_users au where au.user_id = auth.uid())
      or public.app_staff_sees_project(p.id)
    )
$$;

revoke all on function
  public.app_staff_sees_project(uuid), public.app_staff_manages_project(uuid),
  public.team_staff_directory(), public.team_project_list(uuid), public.project_assignee_label(uuid),
  public.projects_guard(), public.projects_create_internal(), public.project_internal_guard()
  from public, anon;
grant execute on function
  public.app_staff_sees_project(uuid), public.app_staff_manages_project(uuid),
  public.team_staff_directory(), public.team_project_list(uuid), public.project_assignee_label(uuid)
  to authenticated;
