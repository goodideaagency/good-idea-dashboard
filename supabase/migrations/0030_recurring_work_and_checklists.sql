-- 0030_recurring_work_and_checklists.sql
--
-- Build step 4 of the team workspace (design sections 7 and 11): recurring work, checklists,
-- the cycle history, and the account-manager-only audit tasks.
--
-- WHAT THIS ADDS (nothing existing is dropped; one existing guard is re-created with one extra
-- line, see section 8):
--
--   * Schedule math. Three kinds of repeat: weekly, monthly, every N days. A schedule is fixed by
--     an ANCHOR date. The next due date NEVER depends on the day work was finished (decision D4).
--   * internal_tasks: internal-only tasks with no client side (the monthly audit, a manager's own
--     recurring tasks). Each has an audience: account_manager_up (hidden from ads managers) or
--     all_staff. Agencies have no access at all.
--   * work_recurrence: whether a project's internal side, or an internal task, repeats and how.
--     Only an admin can change it (decision D3), through set_work_recurrence().
--   * checklist_items: this cycle's checklist for a project or task.
--   * work_cycles: one row per finished cycle, append-only: due date, completed date, lateness,
--     who, a snapshot of the finished checklist, an optional report, any skipped dates.
--   * service_work_templates / service_template_items: per service, the repeat schedule and the
--     starting checklist. New projects of that service pick them up automatically (decision D5b:
--     one audit task per managed service per client, created when the service starts).
--   * complete_work_cycle(): ONE all-or-nothing operation: records the cycle, resets the checklist
--     from the template, sets the next due date, puts the internal status back to In Progress.
--     Safe to repeat: a double click cannot create two cycles.
--
-- HOW THE RULES ARE ENFORCED. Like 0026 to 0028, the database decides. Agencies have no
-- policy on any of these tables. Writes that are the system's job (the next due date after a
-- cycle, the checklist reset) are made by security-definer functions that first check the caller
-- is allowed to do that work. The two guards below recognise those writes by the database role
-- that is running them (current_user), which a signed-in person's own requests never have.
--
-- ROLLBACK (nothing else depends on these objects):
--   drop trigger if exists projects_setup_recurrence on public.projects;
--   drop function if exists public.projects_setup_recurrence();
--   drop function if exists public.complete_work_cycle(uuid, uuid, date, text);
--   drop function if exists public.set_work_recurrence(uuid, uuid, text, integer, date);
--   drop function if exists public.clear_work_recurrence(uuid, uuid);
--   drop table if exists public.work_cycles, public.checklist_items, public.work_recurrence,
--     public.service_template_items, public.service_work_templates, public.internal_tasks;
--   drop function if exists public.work_item_visible(uuid, uuid), public.app_staff_sees_task(uuid),
--     public.app_actor_name(), public.first_scheduled_on_or_after(text, integer, date, date),
--     public.schedule_next_after(text, integer, date, date);
--   and restore project_internal_guard() from 0027.

-- ---------------------------------------------------------------------------------------
-- 1. Schedule math. Pure functions: no tables, so they can be tested exhaustively.
-- ---------------------------------------------------------------------------------------

-- The first scheduled date STRICTLY AFTER p_after.
--   weekly       every 7 days from the anchor
--   every_n_days every p_interval days from the anchor
--   monthly      the anchor's day of the month; a day that a short month does not have (29 to 31)
--                falls on that month's last day
-- A date before the anchor returns the anchor itself.
create function public.schedule_next_after(p_kind text, p_interval integer, p_anchor date, p_after date)
returns date
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_n          integer;
  v_k          integer;
  v_anchor_day integer;
  v_first      date;
  v_last_day   integer;
  v_cand       date;
begin
  if p_kind not in ('weekly', 'monthly', 'every_n_days') then
    raise exception 'Unknown repeat kind: %', p_kind using errcode = '22023';
  end if;
  if p_anchor is null or p_after is null then
    return null;
  end if;
  if p_after < p_anchor then
    return p_anchor;
  end if;

  if p_kind in ('weekly', 'every_n_days') then
    v_n := case when p_kind = 'weekly' then 7 else p_interval end;
    if v_n is null or v_n < 1 then
      raise exception 'A repeat every N days needs N of at least 1.' using errcode = '22023';
    end if;
    return p_anchor + ((p_after - p_anchor) / v_n + 1) * v_n;
  end if;

  -- monthly
  v_anchor_day := extract(day from p_anchor)::integer;
  v_k := (extract(year from p_after)::integer - extract(year from p_anchor)::integer) * 12
       + (extract(month from p_after)::integer - extract(month from p_anchor)::integer);
  loop
    v_first    := (date_trunc('month', p_anchor) + make_interval(months => v_k))::date;
    v_last_day := extract(day from (v_first + interval '1 month' - interval '1 day'))::integer;
    v_cand     := v_first + (least(v_anchor_day, v_last_day) - 1);
    if v_cand > p_after then
      return v_cand;
    end if;
    v_k := v_k + 1;
  end loop;
end;
$$;

-- The first scheduled date ON OR AFTER p_from.
create function public.first_scheduled_on_or_after(p_kind text, p_interval integer, p_anchor date, p_from date)
returns date
language sql
immutable
set search_path = public, pg_temp
as $$
  select public.schedule_next_after(p_kind, p_interval, p_anchor, p_from - 1)
$$;

-- ---------------------------------------------------------------------------------------
-- 2. Who is acting, and what tasks they may see
-- ---------------------------------------------------------------------------------------
create function public.app_actor_name()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.display_name from public.staff s where s.user_id = auth.uid()
$$;

-- ---------------------------------------------------------------------------------------
-- 3. Internal tasks
-- ---------------------------------------------------------------------------------------
create table public.internal_tasks (
  id                 uuid primary key default gen_random_uuid(),
  agency_id          uuid not null references public.agencies (id) on delete cascade,
  account_id         uuid not null references public.accounts (id) on delete cascade,
  project_id         uuid references public.projects (id) on delete set null,
  title              text not null check (length(btrim(title)) between 1 and 200),
  -- account_manager_up: admins and account managers only (ads managers never see it).
  -- all_staff: any staff member who can see the client.
  audience           text not null default 'account_manager_up'
                     check (audience in ('account_manager_up', 'all_staff')),
  origin             text not null default 'manual' check (origin in ('manual', 'audit')),
  origin_service_key text,
  status_kind        text not null default 'internal' check (status_kind = 'internal'),
  status_id          uuid not null,
  due_date           date,
  assignee_user_id   uuid references public.staff (user_id) on delete set null,
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  foreign key (status_id, status_kind) references public.status_definitions (id, kind),
  check ((origin = 'audit') = (origin_service_key is not null))
);
-- D5b: one audit task per managed service per client.
create unique index internal_tasks_one_audit_per_service
  on public.internal_tasks (account_id, origin_service_key) where origin = 'audit';
create index internal_tasks_account_idx on public.internal_tasks (account_id);

-- A task is visible to: admins; staff who can see the client AND the task's audience; and the
-- person it is assigned to (still subject to the audience rule).
create function public.app_staff_sees_task(p_task uuid)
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
      from public.internal_tasks t
      join public.staff s on s.user_id = auth.uid() and s.active
      where t.id = p_task
        and public.app_staff_can('view_internal')
        and (t.audience = 'all_staff' or public.app_staff_can('view_am_only_tasks'))
        and (t.assignee_user_id = auth.uid() or public.app_staff_sees_account(t.account_id, t.agency_id))
    ),
    false)
$$;

-- Can the signed-in person see this project's internal side, or this task? (Exactly one is given.)
create function public.work_item_visible(p_project uuid, p_task uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_project is not null and p_task is null then
      coalesce(public.app_staff_sees_project(p_project) and public.app_staff_can('view_internal'), false)
    when p_task is not null and p_project is null then
      coalesce(public.app_staff_sees_task(p_task), false)
    else false
  end
$$;

-- Guard. SECURITY INVOKER on purpose: current_user is the database role running the statement.
-- A signed-in person's requests run as 'authenticated'; the system functions below run as their
-- owner, so their writes pass. Anything else (the owner, a server job) is not a person's request.
create function public.internal_tasks_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := clock_timestamp();
    new.updated_at := new.created_at;
    if auth.uid() is null or current_user <> 'authenticated' then
      return new;
    end if;
    new.created_by := auth.uid();
    if new.origin <> 'manual' then
      raise exception 'Audit tasks are created automatically.' using errcode = '42501';
    end if;
    if not (public.app_staff_can('assign_and_set_due')
            and public.app_staff_manages_account(new.account_id, new.agency_id)) then
      raise exception 'Only an admin or an account manager with manage access can create internal tasks.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- update
  new.id                 := old.id;
  new.agency_id          := old.agency_id;
  new.account_id         := old.account_id;
  new.created_at         := old.created_at;
  new.created_by         := old.created_by;
  new.origin             := old.origin;
  new.origin_service_key := old.origin_service_key;
  new.updated_at         := clock_timestamp();

  if auth.uid() is null or current_user <> 'authenticated' then
    return new;
  end if;

  if new.status_id is distinct from old.status_id and not public.app_staff_can('edit_internal_work') then
    raise exception 'Your role cannot change the status of this task.' using errcode = '42501';
  end if;
  if (new.title, new.audience, new.due_date, new.assignee_user_id, new.project_id)
     is distinct from (old.title, old.audience, old.due_date, old.assignee_user_id, old.project_id)
     and not (public.app_staff_can('assign_and_set_due')
              and public.app_staff_manages_account(old.account_id, old.agency_id)) then
    raise exception 'Only someone with manage access can change the title, audience, due date or assignee.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger internal_tasks_guard
  before insert or update on public.internal_tasks
  for each row execute function public.internal_tasks_guard();

-- ---------------------------------------------------------------------------------------
-- 4. Repeat settings, checklists, cycle history, templates
-- ---------------------------------------------------------------------------------------
create table public.work_recurrence (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid unique references public.projects (id) on delete cascade,
  task_id       uuid unique references public.internal_tasks (id) on delete cascade,
  cadence_kind  text not null check (cadence_kind in ('weekly', 'monthly', 'every_n_days')),
  interval_days integer,
  anchor_date   date not null,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check ((project_id is null) <> (task_id is null)),
  check ((cadence_kind = 'every_n_days' and interval_days is not null and interval_days between 1 and 365)
         or (cadence_kind <> 'every_n_days' and interval_days is null))
);

create table public.checklist_items (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid references public.projects (id) on delete cascade,
  task_id      uuid references public.internal_tasks (id) on delete cascade,
  position     integer not null default 0,
  body         text not null check (length(btrim(body)) between 1 and 500),
  done         boolean not null default false,
  done_by      uuid references auth.users (id) on delete set null,
  done_by_name text,
  done_at      timestamptz,
  created_at   timestamptz not null default now(),
  check ((project_id is null) <> (task_id is null))
);
create index checklist_items_project_idx on public.checklist_items (project_id) where project_id is not null;
create index checklist_items_task_idx    on public.checklist_items (task_id)    where task_id is not null;

-- Who ticked an item, and when, is stamped by the database. A person cannot claim someone else did.
create function public.checklist_items_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := clock_timestamp();
  else
    new.id         := old.id;
    new.project_id := old.project_id;
    new.task_id    := old.task_id;
    new.created_at := old.created_at;
  end if;

  if new.done then
    if tg_op = 'INSERT' or not old.done then
      new.done_by      := auth.uid();
      new.done_by_name := coalesce(public.app_actor_name(), 'System');
      new.done_at      := clock_timestamp();
    else
      new.done_by      := old.done_by;
      new.done_by_name := old.done_by_name;
      new.done_at      := old.done_at;
    end if;
  else
    new.done_by      := null;
    new.done_by_name := null;
    new.done_at      := null;
  end if;
  return new;
end;
$$;

create trigger checklist_items_guard
  before insert or update on public.checklist_items
  for each row execute function public.checklist_items_guard();

-- One row per finished cycle. Nobody writes here directly; complete_work_cycle() does.
create table public.work_cycles (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid references public.projects (id) on delete cascade,
  task_id           uuid references public.internal_tasks (id) on delete cascade,
  cycle_number      integer not null check (cycle_number >= 1),
  due_date          date,
  completed_on      date not null,
  completed_at      timestamptz not null default now(),
  completed_by      uuid references auth.users (id) on delete set null,
  completed_by_name text not null,
  late_days         integer not null default 0 check (late_days >= 0),
  checklist         jsonb not null default '[]'::jsonb,
  report            text check (report is null or length(report) <= 20000),
  skipped_dates     date[] not null default '{}',
  skipped_count     integer not null default 0 check (skipped_count >= 0),
  check ((project_id is null) <> (task_id is null))
);
create unique index work_cycles_project_number on public.work_cycles (project_id, cycle_number) where project_id is not null;
create unique index work_cycles_task_number    on public.work_cycles (task_id, cycle_number)    where task_id is not null;

create table public.service_work_templates (
  service_key   text not null check (length(btrim(service_key)) > 0),
  kind          text not null check (kind in ('work', 'audit')),
  cadence_kind  text not null check (cadence_kind in ('weekly', 'monthly', 'every_n_days')),
  interval_days integer,
  title         text check (title is null or length(btrim(title)) between 1 and 200),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (service_key, kind),
  check ((cadence_kind = 'every_n_days' and interval_days is not null and interval_days between 1 and 365)
         or (cadence_kind <> 'every_n_days' and interval_days is null))
);

create table public.service_template_items (
  id          uuid primary key default gen_random_uuid(),
  service_key text not null,
  kind        text not null,
  position    integer not null default 0,
  body        text not null check (length(btrim(body)) between 1 and 500),
  foreign key (service_key, kind) references public.service_work_templates (service_key, kind) on delete cascade
);
create index service_template_items_idx on public.service_template_items (service_key, kind);

-- ---------------------------------------------------------------------------------------
-- 5. Row rules
-- ---------------------------------------------------------------------------------------
alter table public.internal_tasks          enable row level security;
alter table public.work_recurrence         enable row level security;
alter table public.checklist_items         enable row level security;
alter table public.work_cycles             enable row level security;
alter table public.service_work_templates  enable row level security;
alter table public.service_template_items  enable row level security;

revoke all on public.internal_tasks, public.work_recurrence, public.checklist_items, public.work_cycles,
  public.service_work_templates, public.service_template_items from anon, public, authenticated;

-- internal tasks: see what you may; the guard decides which fields you may change.
grant select, insert, update, delete on public.internal_tasks to authenticated;
create policy "tasks: staff read what they can see" on public.internal_tasks for select to authenticated
  using (public.app_staff_sees_task(id));
create policy "tasks: managers create manual tasks" on public.internal_tasks for insert to authenticated
  with check (origin = 'manual'
              and public.app_staff_can('assign_and_set_due')
              and public.app_staff_manages_account(account_id, agency_id));
create policy "tasks: staff update (the guard decides which fields)" on public.internal_tasks for update to authenticated
  using (public.app_staff_sees_task(id)) with check (public.app_staff_sees_task(id));
create policy "tasks: admins delete" on public.internal_tasks for delete to authenticated
  using (public.app_is_admin());

-- repeat settings: read only. Changes go through set_work_recurrence() (admin only).
grant select on public.work_recurrence to authenticated;
create policy "recurrence: staff read what they can see" on public.work_recurrence for select to authenticated
  using (public.work_item_visible(project_id, task_id));

-- checklist: anyone who may do the work may tick, add, edit and remove items. Who ticked and when
-- are stamped by the guard, so those columns are not writable.
grant select on public.checklist_items to authenticated;
grant insert (project_id, task_id, position, body, done) on public.checklist_items to authenticated;
grant update (position, body, done) on public.checklist_items to authenticated;
grant delete on public.checklist_items to authenticated;
create policy "checklist: staff read what they can see" on public.checklist_items for select to authenticated
  using (public.work_item_visible(project_id, task_id));
create policy "checklist: workers add" on public.checklist_items for insert to authenticated
  with check (public.app_staff_can('edit_internal_work') and public.work_item_visible(project_id, task_id));
create policy "checklist: workers change" on public.checklist_items for update to authenticated
  using (public.app_staff_can('edit_internal_work') and public.work_item_visible(project_id, task_id))
  with check (public.app_staff_can('edit_internal_work') and public.work_item_visible(project_id, task_id));
create policy "checklist: workers remove" on public.checklist_items for delete to authenticated
  using (public.app_staff_can('edit_internal_work') and public.work_item_visible(project_id, task_id));

-- cycle history: read only for people who can see the item. Nobody edits or deletes it.
grant select on public.work_cycles to authenticated;
create policy "cycles: staff read what they can see" on public.work_cycles for select to authenticated
  using (public.work_item_visible(project_id, task_id));

-- templates: every staff member can read them; only an admin writes (decision D3).
grant select, insert, update, delete on public.service_work_templates, public.service_template_items to authenticated;
create policy "templates: staff read" on public.service_work_templates for select to authenticated
  using (public.app_staff_can('view_internal'));
create policy "templates: admins add" on public.service_work_templates for insert to authenticated
  with check (public.app_staff_can('manage_forms_and_recurrence'));
create policy "templates: admins change" on public.service_work_templates for update to authenticated
  using (public.app_staff_can('manage_forms_and_recurrence'))
  with check (public.app_staff_can('manage_forms_and_recurrence'));
create policy "templates: admins remove" on public.service_work_templates for delete to authenticated
  using (public.app_staff_can('manage_forms_and_recurrence'));
create policy "template items: staff read" on public.service_template_items for select to authenticated
  using (public.app_staff_can('view_internal'));
create policy "template items: admins add" on public.service_template_items for insert to authenticated
  with check (public.app_staff_can('manage_forms_and_recurrence'));
create policy "template items: admins change" on public.service_template_items for update to authenticated
  using (public.app_staff_can('manage_forms_and_recurrence'))
  with check (public.app_staff_can('manage_forms_and_recurrence'));
create policy "template items: admins remove" on public.service_template_items for delete to authenticated
  using (public.app_staff_can('manage_forms_and_recurrence'));

-- ---------------------------------------------------------------------------------------
-- 6. Setting a repeat (admin only)
-- ---------------------------------------------------------------------------------------
create function public.set_work_recurrence(
  p_project uuid, p_task uuid, p_kind text, p_interval integer, p_anchor date
)
returns date
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today   date := (now() at time zone 'America/New_York')::date;
  v_current date;
  v_due     date;
  v_service text;
  v_kind    text;
begin
  if auth.uid() is null or not public.app_staff_can('manage_forms_and_recurrence') then
    raise exception 'Only an admin can change how work repeats.' using errcode = '42501';
  end if;
  if (p_project is null) = (p_task is null) then
    raise exception 'Give exactly one of a project or a task.' using errcode = '22023';
  end if;
  if p_kind not in ('weekly', 'monthly', 'every_n_days') then
    raise exception 'Unknown repeat kind: %', p_kind using errcode = '22023';
  end if;
  if p_anchor is null then
    raise exception 'A repeat needs a start (anchor) date.' using errcode = '22023';
  end if;
  if p_kind = 'every_n_days' and (p_interval is null or p_interval < 1 or p_interval > 365) then
    raise exception 'Repeat every N days: N must be between 1 and 365.' using errcode = '22023';
  end if;
  if p_kind <> 'every_n_days' then
    p_interval := null;
  end if;

  if p_project is not null then
    select pi.internal_due_date, p.service_key into v_current, v_service
    from public.project_internal pi join public.projects p on p.id = pi.project_id
    where pi.project_id = p_project for update of pi;
    if not found then raise exception 'That project could not be found.' using errcode = '22023'; end if;
    v_kind := 'work';
  else
    select t.due_date, t.origin_service_key into v_current, v_service
    from public.internal_tasks t where t.id = p_task for update;
    if not found then raise exception 'That task could not be found.' using errcode = '22023'; end if;
    v_kind := 'audit';
  end if;

  -- A project and a task each have their own unique row, so each has its own upsert.
  if p_project is not null then
    insert into public.work_recurrence (project_id, cadence_kind, interval_days, anchor_date)
    values (p_project, p_kind, p_interval, p_anchor)
    on conflict (project_id) do update
      set cadence_kind = excluded.cadence_kind, interval_days = excluded.interval_days,
          anchor_date = excluded.anchor_date, active = true, updated_at = clock_timestamp();
  else
    insert into public.work_recurrence (task_id, cadence_kind, interval_days, anchor_date)
    values (p_task, p_kind, p_interval, p_anchor)
    on conflict (task_id) do update
      set cadence_kind = excluded.cadence_kind, interval_days = excluded.interval_days,
          anchor_date = excluded.anchor_date, active = true, updated_at = clock_timestamp();
  end if;

  -- The due date: keep it if it is already one of the new scheduled dates, otherwise the first
  -- scheduled date from today. An overdue item stays overdue until its cycle is completed.
  if v_current is not null
     and public.first_scheduled_on_or_after(p_kind, p_interval, p_anchor, v_current) = v_current then
    v_due := v_current;
  else
    v_due := public.first_scheduled_on_or_after(p_kind, p_interval, p_anchor, v_today);
  end if;

  if p_project is not null then
    update public.project_internal set internal_due_date = v_due where project_id = p_project;
    if not exists (select 1 from public.checklist_items where project_id = p_project) then
      insert into public.checklist_items (project_id, position, body)
      select p_project, ti.position, ti.body from public.service_template_items ti
      where ti.service_key = v_service and ti.kind = 'work';
    end if;
  else
    update public.internal_tasks set due_date = v_due where id = p_task;
    if v_service is not null and not exists (select 1 from public.checklist_items where task_id = p_task) then
      insert into public.checklist_items (task_id, position, body)
      select p_task, ti.position, ti.body from public.service_template_items ti
      where ti.service_key = v_service and ti.kind = v_kind;
    end if;
  end if;
  return v_due;
end;
$$;

create function public.clear_work_recurrence(p_project uuid, p_task uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.app_staff_can('manage_forms_and_recurrence') then
    raise exception 'Only an admin can change how work repeats.' using errcode = '42501';
  end if;
  if (p_project is null) = (p_task is null) then
    raise exception 'Give exactly one of a project or a task.' using errcode = '22023';
  end if;
  delete from public.work_recurrence where project_id = p_project or task_id = p_task;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- 7. Completing a cycle. ONE all-or-nothing operation (design section 7).
-- ---------------------------------------------------------------------------------------
-- p_expected_due is the due date the person was looking at. If the item has already moved on
-- (a double click, or two people finishing it), nothing happens and {"already_done": true} comes
-- back, so a cycle can never be recorded twice.
create function public.complete_work_cycle(
  p_project uuid, p_task uuid, p_expected_due date, p_report text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today     date := (now() at time zone 'America/New_York')::date;
  v_rec       public.work_recurrence%rowtype;
  v_due       date;
  v_next      date;
  v_first     date;
  v_d         date;
  v_skipped   date[] := '{}';
  v_skipped_n integer := 0;
  v_cycle     integer;
  v_snapshot  jsonb;
  v_service   text;
  v_kind      text;
  v_inprog    uuid;
  v_name      text;
  v_tpl       integer;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.' using errcode = '42501';
  end if;
  if (p_project is null) = (p_task is null) then
    raise exception 'Give exactly one of a project or a task.' using errcode = '22023';
  end if;
  if not public.app_staff_can('edit_internal_work') or not public.work_item_visible(p_project, p_task) then
    raise exception 'You do not have permission to complete this work.' using errcode = '42501';
  end if;

  -- Lock the repeat row so two people finishing at once take turns.
  select * into v_rec from public.work_recurrence
  where (project_id = p_project or task_id = p_task) and active
  for update;
  if not found then
    raise exception 'This work does not repeat.';
  end if;

  if p_project is not null then
    select pi.internal_due_date, p.service_key into v_due, v_service
    from public.project_internal pi join public.projects p on p.id = pi.project_id
    where pi.project_id = p_project for update of pi;
    v_kind := 'work';
  else
    select t.due_date, t.origin_service_key into v_due, v_service
    from public.internal_tasks t where t.id = p_task for update;
    v_kind := 'audit';
  end if;

  if v_due is distinct from p_expected_due then
    return jsonb_build_object('already_done', true, 'next_due', v_due);
  end if;

  -- Next due date: the next scheduled date after this cycle's. If that date has ALSO already
  -- passed (decision D4b), it is skipped and noted, and the next due date is the first scheduled
  -- date from today. The schedule never moves because of when work was finished.
  if v_due is null then
    v_first := public.first_scheduled_on_or_after(v_rec.cadence_kind, v_rec.interval_days, v_rec.anchor_date, v_today);
  else
    v_next := public.schedule_next_after(v_rec.cadence_kind, v_rec.interval_days, v_rec.anchor_date, v_due);
    if v_next >= v_today then
      v_first := v_next;
    else
      v_first := public.first_scheduled_on_or_after(v_rec.cadence_kind, v_rec.interval_days, v_rec.anchor_date, v_today);
      v_d := v_next;
      while v_d < v_first and v_skipped_n < 400 loop
        v_skipped_n := v_skipped_n + 1;
        if v_skipped_n <= 60 then
          v_skipped := v_skipped || v_d;
        end if;
        v_d := public.schedule_next_after(v_rec.cadence_kind, v_rec.interval_days, v_rec.anchor_date, v_d);
      end loop;
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'text', c.body, 'done', c.done, 'done_by', c.done_by_name, 'done_at', c.done_at)
           order by c.position, c.created_at), '[]'::jsonb)
    into v_snapshot
  from public.checklist_items c
  where (p_project is not null and c.project_id = p_project) or (p_task is not null and c.task_id = p_task);

  select coalesce(max(cycle_number), 0) + 1 into v_cycle
  from public.work_cycles where (project_id = p_project or task_id = p_task);

  v_name := coalesce(public.app_actor_name(), 'Staff');

  insert into public.work_cycles (
    project_id, task_id, cycle_number, due_date, completed_on, completed_at, completed_by,
    completed_by_name, late_days, checklist, report, skipped_dates, skipped_count)
  values (
    p_project, p_task, v_cycle, v_due, v_today, clock_timestamp(), auth.uid(),
    v_name, greatest(0, v_today - coalesce(v_due, v_today)), v_snapshot,
    nullif(btrim(coalesce(p_report, '')), ''), v_skipped, v_skipped_n);

  -- Reset the checklist: from the service's template if it has one, otherwise un-tick everything.
  select count(*) into v_tpl from public.service_template_items ti
  where v_service is not null and ti.service_key = v_service and ti.kind = v_kind;
  if v_tpl > 0 then
    delete from public.checklist_items
    where (p_project is not null and project_id = p_project) or (p_task is not null and task_id = p_task);
    if p_project is not null then
      insert into public.checklist_items (project_id, position, body)
      select p_project, ti.position, ti.body from public.service_template_items ti
      where ti.service_key = v_service and ti.kind = v_kind;
    else
      insert into public.checklist_items (task_id, position, body)
      select p_task, ti.position, ti.body from public.service_template_items ti
      where ti.service_key = v_service and ti.kind = v_kind;
    end if;
  else
    update public.checklist_items set done = false
    where ((p_project is not null and project_id = p_project) or (p_task is not null and task_id = p_task))
      and done;
  end if;

  -- Next due date, and the status goes back from Complete to In Progress.
  select id into v_inprog from public.status_definitions where kind = 'internal' and key = 'in_progress';
  if p_project is not null then
    update public.project_internal set internal_due_date = v_first, internal_status_id = v_inprog
    where project_id = p_project;
  else
    update public.internal_tasks set due_date = v_first, status_id = v_inprog where id = p_task;
  end if;

  return jsonb_build_object(
    'already_done', false, 'cycle_number', v_cycle, 'next_due', v_first,
    'skipped_count', v_skipped_n, 'late_days', greatest(0, v_today - coalesce(v_due, v_today)));
end;
$$;

-- ---------------------------------------------------------------------------------------
-- 7b. New projects pick up their service's template automatically (decision D5b)
-- ---------------------------------------------------------------------------------------
create function public.projects_setup_recurrence()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today  date := (now() at time zone 'America/New_York')::date;
  t        public.service_work_templates%rowtype;
  v_first  date;
  v_task   uuid;
  v_status uuid;
begin
  if new.service_key is null then
    return new;
  end if;

  -- The recurring work on the project itself.
  select * into t from public.service_work_templates
  where service_key = new.service_key and kind = 'work' and active;
  if found then
    insert into public.work_recurrence (project_id, cadence_kind, interval_days, anchor_date)
    values (new.id, t.cadence_kind, t.interval_days, v_today);
    v_first := public.schedule_next_after(t.cadence_kind, t.interval_days, v_today, v_today);
    update public.project_internal set internal_due_date = v_first where project_id = new.id;
    insert into public.checklist_items (project_id, position, body)
    select new.id, ti.position, ti.body from public.service_template_items ti
    where ti.service_key = new.service_key and ti.kind = 'work';
  end if;

  -- The account-manager-only audit task, once per managed service per client.
  select * into t from public.service_work_templates
  where service_key = new.service_key and kind = 'audit' and active;
  if found and not exists (
       select 1 from public.internal_tasks
       where account_id = new.account_id and origin = 'audit' and origin_service_key = new.service_key) then
    select id into v_status from public.status_definitions where kind = 'internal' and key = 'to_do';
    v_first := public.schedule_next_after(t.cadence_kind, t.interval_days, v_today, v_today);
    insert into public.internal_tasks (
      agency_id, account_id, project_id, title, audience, origin, origin_service_key, status_id, due_date)
    values (
      new.agency_id, new.account_id, new.id, coalesce(t.title, 'Account audit'),
      'account_manager_up', 'audit', new.service_key, v_status, v_first)
    returning id into v_task;
    insert into public.work_recurrence (task_id, cadence_kind, interval_days, anchor_date)
    values (v_task, t.cadence_kind, t.interval_days, v_today);
    insert into public.checklist_items (task_id, position, body)
    select v_task, ti.position, ti.body from public.service_template_items ti
    where ti.service_key = new.service_key and ti.kind = 'audit';
  end if;
  return new;
end;
$$;

-- Named so it runs after projects_create_internal (alphabetical), which makes the internal side.
create trigger projects_setup_recurrence
  after insert on public.projects
  for each row execute function public.projects_setup_recurrence();

-- ---------------------------------------------------------------------------------------
-- 8. The existing internal-side guard (from 0027), re-created with ONE extra rule:
--    changes made by the system functions above are allowed to set the next due date and the
--    status after a completed cycle. Everything else in it is unchanged. Now SECURITY INVOKER so
--    it can tell a person's own request (role 'authenticated') from those functions.
-- ---------------------------------------------------------------------------------------
create or replace function public.project_internal_guard()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  new.project_id := old.project_id;
  new.created_at := old.created_at;
  new.updated_at := clock_timestamp();

  if auth.uid() is null or current_user <> 'authenticated' then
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

-- ---------------------------------------------------------------------------------------
-- 9. Who may run what
-- ---------------------------------------------------------------------------------------
revoke all on function
  public.schedule_next_after(text, integer, date, date),
  public.first_scheduled_on_or_after(text, integer, date, date),
  public.app_actor_name(),
  public.app_staff_sees_task(uuid),
  public.work_item_visible(uuid, uuid),
  public.set_work_recurrence(uuid, uuid, text, integer, date),
  public.clear_work_recurrence(uuid, uuid),
  public.complete_work_cycle(uuid, uuid, date, text),
  public.internal_tasks_guard(),
  public.checklist_items_guard(),
  public.projects_setup_recurrence()
  from public, anon;

grant execute on function
  public.schedule_next_after(text, integer, date, date),
  public.first_scheduled_on_or_after(text, integer, date, date),
  public.app_actor_name(),
  public.app_staff_sees_task(uuid),
  public.work_item_visible(uuid, uuid),
  public.set_work_recurrence(uuid, uuid, text, integer, date),
  public.clear_work_recurrence(uuid, uuid),
  public.complete_work_cycle(uuid, uuid, date, text)
  to authenticated;
