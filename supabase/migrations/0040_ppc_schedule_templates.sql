-- 0040: found by testing a monthly purchase. The schedule templates were filed under
-- 'white_label_ppc', a name no service in the catalog uses, so a purchased PPC service got no due
-- date, checklist or monthly audit. File them under 'wl-ppc' and let every price version share them.

insert into public.service_work_templates (service_key, kind, cadence_kind, interval_days, title, active)
select 'wl-ppc', t.kind, t.cadence_kind, t.interval_days, t.title, t.active
from public.service_work_templates t
where t.service_key = 'white_label_ppc'
  and not exists (select 1 from public.service_work_templates x where x.service_key = 'wl-ppc' and x.kind = t.kind);

update public.service_template_items set service_key = 'wl-ppc'
where service_key = 'white_label_ppc'
  and not exists (select 1 from public.service_template_items x where x.service_key = 'wl-ppc' and x.kind = service_template_items.kind);

delete from public.service_work_templates where service_key = 'white_label_ppc';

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
  -- Every price version of White Label PPC is the same work.
  v_key := case when new.service_key = 'wl-ppc' or new.service_key like 'wl-ppc-%' then 'wl-ppc' else new.service_key end;

  -- The recurring work on the project itself.
  select * into t from public.service_work_templates
  where service_key = v_key and kind = 'work' and active;
  if found then
    insert into public.work_recurrence (project_id, cadence_kind, interval_days, anchor_date)
    values (new.id, t.cadence_kind, t.interval_days, v_today);
    v_first := public.schedule_next_after(t.cadence_kind, t.interval_days, v_today, v_today);
    update public.project_internal set internal_due_date = v_first where project_id = new.id;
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
