-- 0047: checklists and monthly audits become named templates that services point to, like forms.
--
--   * work_templates / work_template_items hold the content. Several services may use one template.
--   * service_work_templates now says which template a service uses and how often it repeats.
--   * service_template_items stays as a read-only view, so the functions that build and reset
--     project checklists keep working unchanged.
--   * A form can be picked for a service from the service's page, and a service can ask nothing.

create table public.work_templates (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('work', 'audit')),
  name       text not null check (length(btrim(name)) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, kind)
);

create table public.work_template_items (
  id          uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.work_templates (id) on delete cascade,
  position    integer not null default 0,
  body        text not null check (length(btrim(body)) between 1 and 500)
);
create index work_template_items_idx on public.work_template_items (template_id);

alter table public.service_work_templates add column template_id uuid;

-- Carry over what exists: one template for each service row, keeping its name and items.
do $$
declare
  r record;
  v uuid;
begin
  for r in select * from public.service_work_templates loop
    insert into public.work_templates (kind, name)
    values (r.kind, coalesce(r.title, case
      when r.kind = 'audit' then 'Account audit'
      when r.service_key = 'wl-ppc' then 'PPC weekly'
      when r.service_key = 'wl-meta-ads' then 'Meta Ads weekly'
      when r.service_key = 'ppc-account-audit' then 'PPC account audit'
      else r.service_key end))
    returning id into v;
    insert into public.work_template_items (template_id, position, body)
    select v, i.position, i.body from public.service_template_items i
    where i.service_key = r.service_key and i.kind = r.kind;
    update public.service_work_templates set template_id = v where service_key = r.service_key and kind = r.kind;
  end loop;
end
$$;

drop table public.service_template_items;
alter table public.service_work_templates alter column template_id set not null;
-- A template in use cannot be deleted, and a checklist cannot be used as an audit.
alter table public.service_work_templates add constraint service_work_templates_template_fk
  foreign key (template_id, kind) references public.work_templates (id, kind) on delete restrict;
alter table public.service_work_templates drop column title;

create view public.service_template_items with (security_invoker = true) as
  select i.id, s.service_key, s.kind, i.position, i.body
  from public.service_work_templates s
  join public.work_template_items i on i.template_id = s.template_id;

alter table public.work_templates      enable row level security;
alter table public.work_template_items enable row level security;
revoke all on public.work_templates, public.work_template_items, public.service_template_items from anon, public, authenticated;
grant select, insert, update, delete on public.work_templates, public.work_template_items to authenticated;
grant select on public.service_template_items to authenticated;
grant all on public.work_templates, public.work_template_items to service_role;
grant select on public.service_template_items to service_role;

create policy "work templates: staff read" on public.work_templates for select to authenticated
  using (public.app_staff_can('view_internal'));
create policy "work templates: admins write" on public.work_templates for all to authenticated
  using (public.app_staff_can('manage_forms_and_recurrence'))
  with check (public.app_staff_can('manage_forms_and_recurrence'));
create policy "work template items: staff read" on public.work_template_items for select to authenticated
  using (public.app_staff_can('view_internal'));
create policy "work template items: admins write" on public.work_template_items for all to authenticated
  using (public.app_staff_can('manage_forms_and_recurrence'))
  with check (public.app_staff_can('manage_forms_and_recurrence'));

-- Save a template and, when a service is given, point the service at it, in one step.
create function public.team_save_service_work(
  p_service text, p_kind text, p_template uuid, p_name text, p_items text[], p_cadence text, p_interval integer
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id uuid := p_template;
begin
  if not public.app_staff_can('manage_forms_and_recurrence') then
    raise exception 'Only an admin can change templates.' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.work_templates (kind, name) values (p_kind, btrim(p_name)) returning id into v_id;
  else
    update public.work_templates set name = btrim(p_name), updated_at = now() where id = v_id and kind = p_kind;
    if not found then
      raise exception 'That template could not be found.' using errcode = 'P0002';
    end if;
  end if;

  delete from public.work_template_items where template_id = v_id;
  insert into public.work_template_items (template_id, position, body)
  select v_id, u.n - 1, btrim(u.body)
  from unnest(coalesce(p_items, '{}')) with ordinality as u(body, n)
  where length(btrim(u.body)) > 0;

  if p_service is not null then
    insert into public.service_work_templates (service_key, kind, cadence_kind, interval_days, template_id, active)
    values (p_service, p_kind, p_cadence, case when p_cadence = 'every_n_days' then p_interval end, v_id, true)
    on conflict (service_key, kind) do update
      set cadence_kind = excluded.cadence_kind, interval_days = excluded.interval_days,
          template_id = excluded.template_id, active = true, updated_at = now();
  end if;
  return v_id;
end
$$;
revoke all on function public.team_save_service_work(text, text, uuid, text, text[], text, integer) from public, anon;
grant execute on function public.team_save_service_work(text, text, uuid, text, text[], text, integer) to authenticated, service_role;

-- The audit task is named after its template.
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
  v_title  text;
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
    select name into v_title from public.work_templates where id = t.template_id;
    v_first := public.schedule_next_after(t.cadence_kind, t.interval_days, v_today, v_today);
    insert into public.internal_tasks (
      agency_id, account_id, project_id, title, audience, origin, origin_service_key, status_id, due_date)
    values (
      new.agency_id, new.account_id, new.id, coalesce(v_title, 'Account audit'),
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

-- ---------------------------------------------------------------------------------------
-- Forms
-- ---------------------------------------------------------------------------------------
-- A row with no form means the service asks nothing (even where the code has built-in questions).
alter table public.form_services alter column form_id drop not null;
grant delete on public.form_definitions to authenticated;

-- Choose the form for a service. A published form applies at once; a draft applies when published.
create function public.team_set_service_form(p_services text[], p_form uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  f public.form_definitions;
begin
  if not public.app_is_admin() then
    raise exception 'only a Super Admin can change forms' using errcode = '42501';
  end if;
  if p_form is not null then
    select * into f from public.form_definitions where id = p_form for update;
    if not found then
      raise exception 'form not found' using errcode = 'P0002';
    end if;
  end if;

  update public.form_definitions o
     set draft_services = array(
           select u.s from unnest(o.draft_services) with ordinality as u(s, n)
            where not (u.s = any (p_services)) order by u.n)
   where o.draft_services && p_services and o.id is distinct from p_form;

  if p_form is null then
    insert into public.form_services (service_key, form_id)
    select distinct k, null::uuid from unnest(p_services) as k
    on conflict (service_key) do update set form_id = null;
    return;
  end if;

  update public.form_definitions
     set draft_services = draft_services
         || array(select distinct k from unnest(p_services) as k where not (k = any (f.draft_services)))
   where id = p_form;
  if f.published_version is not null then
    insert into public.form_services (service_key, form_id)
    select distinct k, p_form from unnest(p_services) as k
    on conflict (service_key) do update set form_id = excluded.form_id;
  end if;
end
$$;
revoke all on function public.team_set_service_form(text[], uuid) from public, anon;
grant execute on function public.team_set_service_form(text[], uuid) to authenticated, service_role;

-- As before, except publishing a form no longer unlinks a service that is waiting for another,
-- still unpublished, form.
create or replace function public.team_publish_form(p_form uuid)
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  f public.form_definitions;
  v integer;
begin
  if not public.app_is_admin() then
    raise exception 'only a Super Admin can publish forms' using errcode = '42501';
  end if;
  select * into f from public.form_definitions where id = p_form for update;
  if not found then
    raise exception 'form not found' using errcode = 'P0002';
  end if;

  v := coalesce(f.published_version, 0) + 1;
  insert into public.form_versions (form_id, version, name, blocks, published_by)
  values (f.id, v, f.name, f.draft_blocks, auth.uid());

  -- A service that another form is showing today moves here, and leaves that form's list. Another
  -- form's unpublished choice is left alone.
  update public.form_definitions o
     set draft_services = array(
           select s from unnest(o.draft_services) as s
            where s not in (select fs.service_key from public.form_services fs
                             where fs.form_id = o.id and fs.service_key = any (f.draft_services)))
   where o.id in (select fs.form_id from public.form_services fs
                   where fs.service_key = any (f.draft_services) and fs.form_id <> f.id);

  delete from public.form_services fs
   where fs.form_id = f.id
     and not (fs.service_key = any (f.draft_services))
     and not exists (select 1 from public.form_definitions o
                      where o.id <> f.id and fs.service_key = any (o.draft_services));
  insert into public.form_services (service_key, form_id)
  select distinct k, f.id from unnest(f.draft_services) as k
  on conflict (service_key) do update set form_id = excluded.form_id;

  update public.form_definitions
     set published_version = v, has_changes = false, updated_at = now(), updated_by = auth.uid()
   where id = f.id;
  return v;
end
$$;
