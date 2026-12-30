-- 0037_team_notifications.sql
--
-- Notifications for the team workspace (design: notifications mockup). They go in the same
-- `notifications` table the agency side uses, one row per person; team rows carry team_type.
-- They are written by database triggers, so every way of doing something raises them.
-- A problem while writing a notification never blocks the change that caused it.
--
-- Who gets what:
--   agency comment, team update, status change   the project's owners and account managers, and admins
--   assigned                                      the person assigned
--   due today, scheduled work back                the project's owners
--   new request, ready to close, audit due        account managers and admins only
-- Nobody is told about their own action.
--
-- Rollback: drop the triggers and functions named team_notif_*, then
--   alter table public.notifications drop column team_type, drop column actor_name, drop column source_id;

alter table public.notifications
  add column team_type text check (team_type in
    ('comment', 'update', 'assigned', 'due', 'active', 'status', 'request', 'ready', 'audit')),
  add column actor_name text,
  add column source_id uuid;

create index notifications_source_idx on public.notifications (source_id) where source_id is not null;

-- ---- who ---------------------------------------------------------------------------------
create function public.team_notif_owners(p_project uuid) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select client_assignee from public.projects where id = p_project and client_assignee is not null
  union
  select staff_user_id from public.project_internal_assignees where project_id = p_project
$$;

create function public.team_notif_managers(p_project uuid) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select s.user_id from public.staff s where s.active and s.role = 'admin'
  union
  select s.user_id
  from public.projects p
  join public.staff_grants g on g.level = 'manage'
    and (g.project_id = p.id or g.account_id = p.account_id or g.agency_id = p.agency_id)
  join public.staff s on s.user_id = g.staff_user_id and s.active and s.role = 'account_manager'
  where p.id = p_project
$$;

-- ---- write -------------------------------------------------------------------------------
create function public.team_notif_add(
  p_users uuid[], p_project uuid, p_type text, p_title text,
  p_body text default null, p_actor text default null, p_source uuid default null)
returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.notifications (user_id, agency_id, account_id, task_id, title, body, url, team_type, actor_name, source_id)
  select s.user_id, p.agency_id, p.account_id, p.id::text, p_title, p_body,
         '/team/projects/' || p.id, p_type, p_actor, p_source
  from public.projects p
  join public.staff s on s.user_id = any (p_users) and s.active
  where p.id = p_project
    and s.user_id is distinct from auth.uid()
    and (p_type not in ('request', 'ready', 'audit') or s.role <> 'ads_manager')
    -- the same thing twice within a few minutes (for example a synced status) is one notification
    and not exists (
      select 1 from public.notifications n
      where n.user_id = s.user_id and n.task_id = p.id::text and n.team_type = p_type
        and n.title = p_title and n.source_id is not distinct from p_source
        and n.created_at > now() - interval '5 minutes')
$$;

create function public.team_notif_snippet(p_body text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select nullif(left(btrim(regexp_replace(regexp_replace(coalesce(p_body, ''), '\*\*|__', '', 'g'), '\s+', ' ', 'g')), 200), '')
$$;

-- The signed-in team member's name, or null when nobody on the team did it.
create function public.team_notif_actor() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select display_name from public.staff where user_id = auth.uid()
$$;

-- ---- events ------------------------------------------------------------------------------
create function public.team_notif_on_message() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_title text;
begin
  select title into v_title from public.projects where id = new.project_id;
  if tg_table_name = 'project_comments' then
    if new.author_kind = 'agency' then
      perform public.team_notif_add(
        array(select public.team_notif_owners(new.project_id) union select public.team_notif_managers(new.project_id)),
        new.project_id, 'comment', new.author_name || ' commented on ' || v_title,
        public.team_notif_snippet(new.body), new.author_name, new.id);
    end if;
  else
    perform public.team_notif_add(
      array(select public.team_notif_owners(new.project_id) union select public.team_notif_managers(new.project_id)),
      new.project_id, 'update', new.author_name || ' posted an update on ' || v_title,
      public.team_notif_snippet(new.body), new.author_name, new.id);
  end if;
  return new;
exception when others then
  raise warning 'team notification failed: %', sqlerrm;
  return new;
end;
$$;

-- An edited or deleted message must not live on inside a notification.
create function public.team_notif_on_message_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.notifications
     set body = case when new.deleted_at is null then public.team_notif_snippet(new.body) end
   where source_id = new.id;
  return new;
exception when others then
  raise warning 'team notification failed: %', sqlerrm;
  return new;
end;
$$;

create trigger team_notif_comment after insert on public.project_comments
  for each row execute function public.team_notif_on_message();
create trigger team_notif_note after insert on public.project_notes
  for each row execute function public.team_notif_on_message();
create trigger team_notif_comment_change after update of body, deleted_at on public.project_comments
  for each row execute function public.team_notif_on_message_change();
create trigger team_notif_note_change after update of body, deleted_at on public.project_notes
  for each row execute function public.team_notif_on_message_change();

create function public.team_notif_on_assign() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_project uuid; v_user uuid; v_title text; v_actor text := public.team_notif_actor();
begin
  if tg_table_name = 'projects' then
    if new.client_assignee is null or (tg_op = 'UPDATE' and new.client_assignee is not distinct from old.client_assignee) then
      return new;
    end if;
    v_project := new.id; v_user := new.client_assignee;
  else
    v_project := new.project_id; v_user := new.staff_user_id;
  end if;
  select title into v_title from public.projects where id = v_project;
  perform public.team_notif_add(array[v_user], v_project, 'assigned',
    case when v_actor is null then 'You were assigned to ' || v_title else v_actor || ' assigned you to ' || v_title end,
    null, v_actor);
  return new;
exception when others then
  raise warning 'team notification failed: %', sqlerrm;
  return new;
end;
$$;

create trigger team_notif_assignee after insert on public.project_internal_assignees
  for each row execute function public.team_notif_on_assign();
create trigger team_notif_account_manager after insert or update of client_assignee on public.projects
  for each row execute function public.team_notif_on_assign();

create function public.team_notif_on_internal_status() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old text; v_new text; v_label text; v_title text; v_client_done boolean; v_actor text := public.team_notif_actor();
begin
  if new.internal_status_id is not distinct from old.internal_status_id then return new; end if;
  select key into v_old from public.status_definitions where id = old.internal_status_id;
  select key, label into v_new, v_label from public.status_definitions where id = new.internal_status_id;
  select p.title, sd.is_done into v_title, v_client_done
    from public.projects p join public.status_definitions sd on sd.id = p.client_status_id
    where p.id = new.project_id;

  if v_old = 'scheduled' and v_new = 'in_progress' then
    perform public.team_notif_add(array(select public.team_notif_owners(new.project_id)),
      new.project_id, 'active', v_title || ' is back in progress');
  elsif v_actor is null or v_new = 'scheduled' then
    return new;
  elsif v_new = 'complete' and not v_client_done then
    perform public.team_notif_add(array(select public.team_notif_managers(new.project_id)
        union select client_assignee from public.projects where id = new.project_id and client_assignee is not null),
      new.project_id, 'ready', v_title || ' is ready to close', null, v_actor);
  else
    perform public.team_notif_add(
      array(select public.team_notif_owners(new.project_id) union select public.team_notif_managers(new.project_id)),
      new.project_id, 'status', v_actor || ' changed ' || v_title || ' to ' || v_label, null, v_actor);
  end if;
  return new;
exception when others then
  raise warning 'team notification failed: %', sqlerrm;
  return new;
end;
$$;

create trigger team_notif_internal_status after update of internal_status_id on public.project_internal
  for each row execute function public.team_notif_on_internal_status();

create function public.team_notif_on_client_status() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_label text; v_actor text := public.team_notif_actor();
begin
  if v_actor is null or new.client_status_id is not distinct from old.client_status_id then return new; end if;
  select label into v_label from public.status_definitions where id = new.client_status_id;
  perform public.team_notif_add(
    array(select public.team_notif_owners(new.id) union select public.team_notif_managers(new.id)),
    new.id, 'status', v_actor || ' changed ' || new.title || ' to ' || v_label, null, v_actor);
  return new;
exception when others then
  raise warning 'team notification failed: %', sqlerrm;
  return new;
end;
$$;

create trigger team_notif_client_status after update of client_status_id on public.projects
  for each row execute function public.team_notif_on_client_status();

create function public.team_notif_on_request() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.status_definitions where id = new.client_status_id and key = 'scoping') then
    perform public.team_notif_add(array(select public.team_notif_managers(new.id)), new.id, 'request',
      case when new.requested_by_name is null then 'New project requested: ' || new.title
           else new.requested_by_name || ' requested a new project: ' || new.title end,
      null, new.requested_by_name);
  end if;
  return new;
exception when others then
  raise warning 'team notification failed: %', sqlerrm;
  return new;
end;
$$;

create trigger team_notif_request after insert on public.projects
  for each row execute function public.team_notif_on_request();

create function public.team_notif_on_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old text; v_new text; v_title text; v_am uuid;
begin
  if new.origin <> 'audit' or new.project_id is null or new.status_id is not distinct from old.status_id then return new; end if;
  select key into v_old from public.status_definitions where id = old.status_id;
  select key into v_new from public.status_definitions where id = new.status_id;
  if v_old = 'scheduled' and v_new = 'in_progress' then
    select title, client_assignee into v_title, v_am from public.projects where id = new.project_id;
    perform public.team_notif_add(
      array(select public.team_notif_managers(new.project_id) union select v_am where v_am is not null),
      new.project_id, 'audit', 'Monthly audit is due: ' || v_title);
  end if;
  return new;
exception when others then
  raise warning 'team notification failed: %', sqlerrm;
  return new;
end;
$$;

create trigger team_notif_audit after update of status_id on public.internal_tasks
  for each row execute function public.team_notif_on_audit();

-- "Due today" is about the calendar, not an action, so team pages ask for it as they load.
create function public.team_notif_due_today() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_today date := (now() at time zone 'America/New_York')::date; r record; n integer := 0;
begin
  if public.app_staff_role() is null then
    raise exception 'Only team members can run this.' using errcode = '42501';
  end if;
  for r in
    select p.id, p.title, p.agency_id, p.account_id, o.user_id
    from public.project_internal pi
    join public.projects p on p.id = pi.project_id
    join public.status_definitions sd on sd.id = pi.internal_status_id and sd.key not in ('complete', 'scheduled')
    cross join lateral (select public.team_notif_owners(p.id) as user_id) o
    join public.staff s on s.user_id = o.user_id and s.active
    where pi.internal_due_date = v_today
  loop
    insert into public.notifications (user_id, agency_id, account_id, task_id, title, url, team_type)
    select r.user_id, r.agency_id, r.account_id, r.id::text, r.title || ' is due today', '/team/projects/' || r.id, 'due'
    where not exists (
      select 1 from public.notifications x
      where x.user_id = r.user_id and x.task_id = r.id::text and x.team_type = 'due'
        and (x.created_at at time zone 'America/New_York')::date = v_today);
    if found then n := n + 1; end if;
  end loop;
  return n;
end;
$$;

-- These run only from the triggers above. Nobody may call them to make up notifications.
revoke all on function
  public.team_notif_owners(uuid), public.team_notif_managers(uuid),
  public.team_notif_add(uuid[], uuid, text, text, text, text, uuid), public.team_notif_actor(),
  public.team_notif_snippet(text), public.team_notif_on_message(), public.team_notif_on_message_change(),
  public.team_notif_on_assign(), public.team_notif_on_internal_status(), public.team_notif_on_client_status(),
  public.team_notif_on_request(), public.team_notif_on_audit(), public.team_notif_due_today()
from public, anon, authenticated;
grant execute on function public.team_notif_due_today() to authenticated;
