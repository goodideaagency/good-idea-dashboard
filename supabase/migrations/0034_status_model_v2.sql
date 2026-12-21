-- 0034_status_model_v2.sql
--
-- Team workspace: the status model the owner approved on 2026-12-21 (decisions 0011, 0012, 0013).
--   * Statuses: the word "To Do" becomes "Queue" (the KEY stays to_do so nothing that refers to it breaks).
--     Internal statuses gain Scoping, Scheduled and Reviewing. In Progress is green.
--   * Scheduled: when a repeating round is finished the internal status becomes Scheduled (the
--     agency keeps seeing Ongoing). wake_scheduled_work() returns it to In Progress a few days
--     before it is due. Safe to run any number of times.
--   * Sync status: a per-project switch (default off) that lets the internal status also move the
--     client status. Only account managers and admins can change the switch (the same people who
--     assign work). The status copying itself is done by the app, not here.
--   * Requested by: the agency person who asked for a project, shown to the team.
--   * Ads managers can finish their part (internal Complete) but cannot close a project for the
--     agency (client Complete).
--
-- ADDITIVE except: statuses are renamed in place, and two functions are replaced
-- (complete_work_cycle, team_project_list; the latter gains two columns at the end).
--
-- Rollback (staging only, nothing depends on it yet):
--   update status_definitions set label='To Do' where key='to_do';
--   delete from status_definitions where kind='internal' and key in ('scoping','scheduled','reviewing')
--     and not exists (select 1 from project_internal where internal_status_id=status_definitions.id);
--   drop function if exists public.wake_scheduled_work(integer);
--   drop trigger if exists project_internal_sync_guard on public.project_internal;
--   drop trigger if exists projects_complete_guard on public.projects;
--   drop function if exists public.project_internal_sync_guard(), public.projects_complete_guard();
--   alter table public.project_internal drop column sync_status;
--   alter table public.projects drop column requested_by_name;
--   then restore complete_work_cycle (0030) and team_project_list (0027).

-- 1. Statuses
update public.status_definitions set label = 'Queue' where key = 'to_do';
update public.status_definitions set color = 'green' where key = 'in_progress';
update public.status_definitions set sort_order = 20 where kind = 'internal' and key = 'to_do';
update public.status_definitions set sort_order = 40 where kind = 'internal' and key = 'in_progress';
update public.status_definitions set sort_order = 60 where kind = 'internal' and key = 'complete';
insert into public.status_definitions (kind, key, label, sort_order, color, is_done) values
  ('internal', 'scoping',   'Scoping',   10, 'purple', false),
  ('internal', 'scheduled', 'Scheduled', 30, 'teal',   false),
  ('internal', 'reviewing', 'Reviewing', 50, 'amber',  false)
on conflict (kind, key) do nothing;

-- 2. New columns
alter table public.project_internal add column sync_status boolean not null default false;
alter table public.projects add column requested_by_name text
  check (requested_by_name is null or length(btrim(requested_by_name)) between 1 and 120);

-- 3. Guards
create function public.project_internal_sync_guard()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.sync_status is distinct from old.sync_status
     and auth.uid() is not null and current_user = 'authenticated'
     and not public.app_staff_can('assign_and_set_due') then
    raise exception 'Only an account manager or admin can change Sync status.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger project_internal_sync_guard
  before update on public.project_internal
  for each row execute function public.project_internal_sync_guard();

create function public.projects_complete_guard()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare v_done boolean;
begin
  if new.client_status_id is distinct from old.client_status_id
     and auth.uid() is not null and current_user = 'authenticated'
     and public.app_staff_role() = 'ads_manager' then
    select s.is_done into v_done from public.status_definitions s where s.id = new.client_status_id;
    if coalesce(v_done, false) then
      raise exception 'Only an account manager or admin can close a project for the agency.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger projects_complete_guard
  before update on public.projects
  for each row execute function public.projects_complete_guard();

-- 4. Finishing a round now leaves the work Scheduled (was: In Progress)
create or replace function public.complete_work_cycle(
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
  -- v0.2 (decision 0011): a finished round rests as Scheduled until shortly before the next due date.
  select id into v_inprog from public.status_definitions where kind = 'internal' and key = 'scheduled';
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

-- 5. Waking scheduled work. p_lead = how many days before the due date it comes back.
create or replace function public.wake_scheduled_work(p_lead integer default 5)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today  date := (now() at time zone 'America/New_York')::date;
  v_sched  uuid;
  v_prog   uuid;
  n1 integer; n2 integer;
begin
  if auth.uid() is not null and public.app_staff_role() is null then
    raise exception 'Only team members can run this.' using errcode = '42501';
  end if;
  select id into v_sched from public.status_definitions where kind = 'internal' and key = 'scheduled';
  select id into v_prog  from public.status_definitions where kind = 'internal' and key = 'in_progress';
  update public.project_internal set internal_status_id = v_prog
   where internal_status_id = v_sched and internal_due_date is not null
     and internal_due_date - greatest(p_lead, 0) <= v_today;
  get diagnostics n1 = row_count;
  update public.internal_tasks set status_id = v_prog
   where status_id = v_sched and due_date is not null
     and due_date - greatest(p_lead, 0) <= v_today;
  get diagnostics n2 = row_count;
  return n1 + n2;
end;
$$;
revoke all on function public.wake_scheduled_work(integer) from public, anon;
grant execute on function public.wake_scheduled_work(integer) to authenticated;

-- 6. The team project list gains sync_status and requested_by_name (new columns at the end)
drop function public.team_project_list(uuid);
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
  created_at timestamptz, updated_at timestamptz, closed_at timestamptz,
  internal_sync_status boolean, requested_by_name text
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
    p.created_at, p.updated_at, p.closed_at,
    coalesce(pi.sync_status, false), p.requested_by_name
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
revoke all on function public.team_project_list(uuid) from public, anon;
grant execute on function public.team_project_list(uuid) to authenticated;
