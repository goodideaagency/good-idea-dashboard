-- 0041: checklists for one-time services, and one template for every price version of a service.
--
--   * A work template can be 'once': the project starts with its checklist and gets no schedule.
--   * template_key() says which template a service name uses. Every White Label PPC price version
--     uses 'wl-ppc', both when a project is created and when a finished round resets its checklist.
-- The checklist wording itself is business content, loaded as data, not here.

alter table public.service_work_templates drop constraint service_work_templates_cadence_kind_check;
alter table public.service_work_templates add constraint service_work_templates_cadence_kind_check
  check (cadence_kind in ('weekly', 'monthly', 'every_n_days', 'once'));
alter table public.service_work_templates add constraint service_work_templates_once_is_work
  check (cadence_kind <> 'once' or kind = 'work');

create function public.template_key(p_service text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_service = 'wl-ppc' or p_service like 'wl-ppc-%' or p_service = 'white_label_ppc' then 'wl-ppc'
    else p_service
  end
$$;

create or replace function public.projects_setup_recurrence()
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
  v_key    text;
begin
  if new.service_key is null then
    return new;
  end if;
  v_key := public.template_key(new.service_key);

  -- The checklist on the project itself. A repeating service also gets its schedule; a one-time
  -- service ('once') gets the checklist only.
  select * into t from public.service_work_templates
  where service_key = v_key and kind = 'work' and active;
  if found then
    if t.cadence_kind <> 'once' then
      insert into public.work_recurrence (project_id, cadence_kind, interval_days, anchor_date)
      values (new.id, t.cadence_kind, t.interval_days, v_today);
      v_first := public.schedule_next_after(t.cadence_kind, t.interval_days, v_today, v_today);
      update public.project_internal set internal_due_date = v_first where project_id = new.id;
    end if;
    insert into public.checklist_items (project_id, position, body)
    select new.id, ti.position, ti.body from public.service_template_items ti
    where ti.service_key = v_key and ti.kind = 'work';
  end if;

  -- The account-manager-only audit task, once per managed service per client.
  select * into t from public.service_work_templates
  where service_key = v_key and kind = 'audit' and active;
  if found and not exists (
       select 1 from public.internal_tasks
       where account_id = new.account_id and origin = 'audit' and origin_service_key = v_key) then
    select id into v_status from public.status_definitions where kind = 'internal' and key = 'to_do';
    v_first := public.schedule_next_after(t.cadence_kind, t.interval_days, v_today, v_today);
    insert into public.internal_tasks (
      agency_id, account_id, project_id, title, audience, origin, origin_service_key, status_id, due_date)
    values (
      new.agency_id, new.account_id, new.id, coalesce(t.title, 'Account audit'),
      'account_manager_up', 'audit', v_key, v_status, v_first)
    returning id into v_task;
    insert into public.work_recurrence (task_id, cadence_kind, interval_days, anchor_date)
    values (v_task, t.cadence_kind, t.interval_days, v_today);
    insert into public.checklist_items (task_id, position, body)
    select v_task, ti.position, ti.body from public.service_template_items ti
    where ti.service_key = v_key and ti.kind = 'audit';
  end if;
  return new;
end;
$$;

create or replace function public.set_work_recurrence(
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
    select pi.internal_due_date, public.template_key(p.service_key) into v_current, v_service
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
    select pi.internal_due_date, public.template_key(p.service_key) into v_due, v_service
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
