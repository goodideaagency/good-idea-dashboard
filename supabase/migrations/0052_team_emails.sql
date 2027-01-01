-- 0052: emails for the team, and a daily run that does not need anyone signed in.
--
-- The team's alerts (0037) were in-app only. Four kinds now also send an email: a new request, a
-- client comment, being assigned, and due today. Each is queued in the same transaction as the alert,
-- so an email is never lost: if sending fails it stays queued and is tried again.
--
-- Also:
--   * an agency reopening a finished project now alerts the people who manage it
--   * the "due today" run can be started by the server's daily job, not only by a signed-in person
--
-- Only adds. Alerts that existed before this migration are not queued.
-- Rollback: drop trigger team_email_queue_add on public.notifications;
--   drop trigger team_notif_reopened on public.projects;
--   drop function public.team_email_enqueue(), public.team_notif_on_reopen(), public.claim_team_emails(integer);
--   drop table public.team_email_queue; and restore team_notif_due_today() from 0037.

create table public.team_email_queue (
  notification_id uuid primary key references public.notifications (id) on delete cascade,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts integer not null default 0,
  done_at timestamptz
);
create index team_email_queue_waiting on public.team_email_queue (created_at) where done_at is null;
-- Server only: row security is on and there are no policies.
alter table public.team_email_queue enable row level security;
revoke all on public.team_email_queue from public, anon, authenticated;
grant select, insert, update, delete on public.team_email_queue to service_role;

create function public.team_email_enqueue() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.team_email_queue (notification_id) values (new.id) on conflict do nothing;
  return new;
exception when others then
  raise warning 'team email not queued: %', sqlerrm;
  return new;
end;
$$;
create trigger team_email_queue_add after insert on public.notifications
  for each row when (new.team_type in ('request', 'comment', 'assigned', 'due'))
  execute function public.team_email_enqueue();

-- Hands each waiting email to exactly one sender. One that was handed out but never finished becomes
-- available again after ten minutes, up to five tries. Anything older than two days is too stale to send.
create function public.claim_team_emails(p_limit integer default 100)
returns table (notification_id uuid, user_id uuid, email text, team_type text, title text, body text,
               url text, project_id text, source_id uuid, account_name text, agency_name text)
language sql volatile security definer set search_path = public, pg_temp as $$
  with picked as (
    select q.notification_id
    from public.team_email_queue q
    where q.done_at is null and q.attempts < 5
      and q.created_at > now() - interval '2 days'
      and (q.claimed_at is null or q.claimed_at < now() - interval '10 minutes')
    order by q.created_at
    limit least(greatest(p_limit, 1), 500)
    for update skip locked
  ), claimed as (
    update public.team_email_queue q set claimed_at = now(), attempts = q.attempts + 1
    from picked where q.notification_id = picked.notification_id
    returning q.notification_id
  )
  select n.id, n.user_id, u.email::text, n.team_type, n.title, n.body, n.url, n.task_id, n.source_id, ac.name, ag.name
  from claimed c
  join public.notifications n on n.id = c.notification_id
  join public.staff s on s.user_id = n.user_id and s.active
  join auth.users u on u.id = n.user_id
  join public.projects p on p.id::text = n.task_id
  join public.accounts ac on ac.id = p.account_id and not ac.archived
  join public.agencies ag on ag.id = p.agency_id and not ag.archived
  order by n.created_at
$$;

-- The team's own changes carry a signed-in team member. A finished project going back to Scoping
-- without one is the agency reopening it.
create function public.team_notif_on_reopen() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.client_status_id is distinct from old.client_status_id
     and public.team_notif_actor() is null
     and exists (select 1 from public.status_definitions where id = old.client_status_id and is_done)
     and exists (select 1 from public.status_definitions where id = new.client_status_id and key = 'scoping') then
    perform public.team_notif_add(array(select public.team_notif_managers(new.id)), new.id, 'request',
      new.title || ' was reopened', null, null, new.id);
  end if;
  return new;
exception when others then
  raise warning 'team notification failed: %', sqlerrm;
  return new;
end;
$$;
create trigger team_notif_reopened after update of client_status_id on public.projects
  for each row execute function public.team_notif_on_reopen();

-- As in 0037, except that the server (no signed-in user) may also run it. Logged-out visitors still
-- cannot: they have no permission to call it at all.
create or replace function public.team_notif_due_today() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_today date := (now() at time zone 'America/New_York')::date; r record; n integer := 0;
begin
  if auth.uid() is not null and public.app_staff_role() is null then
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

revoke all on function public.team_email_enqueue(), public.team_notif_on_reopen(), public.claim_team_emails(integer)
  from public, anon, authenticated;
revoke all on function public.team_notif_due_today() from public, anon;
grant execute on function public.claim_team_emails(integer), public.team_notif_due_today(), public.wake_scheduled_work(integer)
  to service_role;
