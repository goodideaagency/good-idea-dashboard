-- 0053: a message from an archived agency still emails the team.
--
-- An agency is archived when its last plan ends, but its people can still sign in and write. 0052 left
-- those emails out, so nobody would have known. Only "due today" reminders skip archived work now.
-- Permissions on the function are unchanged by create or replace.
-- Rollback: restore claim_team_emails() from 0052.
create or replace function public.claim_team_emails(p_limit integer default 100)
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
  join public.accounts ac on ac.id = p.account_id
  join public.agencies ag on ag.id = p.agency_id
  where n.team_type <> 'due' or not (ac.archived or ag.archived)
  order by n.created_at
$$;
