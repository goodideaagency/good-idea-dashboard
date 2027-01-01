-- 0054: no update is dropped from a client email, and a failed client email is tried again.
--
-- Before: adding to an open batch was read-then-write in the app, so two changes at the same instant
-- could lose one; and a batch was marked sent even when the email provider refused the email.
-- Now: adding is a single statement, and closing a batch writes the alerts and queues the emails in one
-- transaction. An email leaves the queue only once it was accepted.
--
-- Only adds. Nothing here changes how the code before it behaves.
-- Rollback: drop function public.add_notification_change(uuid, text, text, jsonb, integer),
--   public.close_notification_batch(uuid, integer, uuid[], text, text, text, text, jsonb),
--   public.claim_client_emails(uuid, integer); drop table public.client_email_queue;

create table public.client_email_queue (
  notification_id uuid primary key references public.notifications (id) on delete cascade,
  batch_id uuid references public.notification_batches (id) on delete set null,
  subject text not null,
  details jsonb not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts integer not null default 0,
  done_at timestamptz
);
create index client_email_queue_waiting on public.client_email_queue (created_at) where done_at is null;
-- Server only: row security is on and there are no policies.
alter table public.client_email_queue enable row level security;
revoke all on public.client_email_queue from public, anon, authenticated;
grant select, insert, update, delete on public.client_email_queue to service_role;

-- Adds one change to the open batch, or opens one. Returns the batch id when the caller must schedule
-- it: it is new, or its time passed without it being sent (so its schedule was lost).
create function public.add_notification_change(p_account uuid, p_task text, p_category text, p_item jsonb, p_window integer)
returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_fires timestamptz := clock_timestamp() + make_interval(secs => p_window); v_id uuid; v_at timestamptz;
begin
  insert into public.notification_batches as b (account_id, task_id, category, items, fires_at)
  values (p_account, p_task, p_category, jsonb_build_array(p_item), v_fires)
  on conflict (task_id, category) where sent_at is null do update
    set items = b.items || excluded.items,
        fires_at = case when b.fires_at < now() - interval '2 minutes' then excluded.fires_at else b.fires_at end
  returning b.id, b.fires_at into v_id, v_at;
  return case when v_at = v_fires then v_id end;
end;
$$;

-- Closes a batch: alerts, queued emails and "sent" all happen, or none do. False means another change
-- arrived after the caller read the batch, so it must read again.
create function public.close_notification_batch(p_batch uuid, p_count integer, p_users uuid[], p_title text,
  p_body text, p_url text, p_subject text, p_details jsonb)
returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare b public.notification_batches;
begin
  select * into b from public.notification_batches where id = p_batch for update;
  if not found or b.sent_at is not null then return true; end if;
  if jsonb_array_length(b.items) <> p_count then return false; end if;
  with added as (
    insert into public.notifications (user_id, agency_id, account_id, task_id, title, body, url)
    select u, a.agency_id, a.id, b.task_id, p_title, p_body, p_url
    from unnest(p_users) u join public.accounts a on a.id = b.account_id
    returning id
  )
  insert into public.client_email_queue (notification_id, batch_id, subject, details)
  select id, b.id, p_subject, p_details from added;
  update public.notification_batches set sent_at = now() where id = b.id;
  return true;
end;
$$;

-- Hands each waiting email to exactly one sender, for one batch or for all. One that was handed out but
-- never finished becomes available again after ten minutes. Stops after eight tries or three days.
create function public.claim_client_emails(p_batch uuid default null, p_limit integer default 100)
returns table (notification_id uuid, email text, subject text, details jsonb, url text)
language sql volatile security definer set search_path = public, pg_temp as $$
  with picked as (
    select q.notification_id
    from public.client_email_queue q
    where q.done_at is null and q.attempts < 8
      and q.created_at > now() - interval '3 days'
      and (q.claimed_at is null or q.claimed_at < now() - interval '10 minutes')
      and (p_batch is null or q.batch_id = p_batch)
    order by q.created_at
    limit least(greatest(p_limit, 1), 500)
    for update skip locked
  ), claimed as (
    update public.client_email_queue q set claimed_at = now(), attempts = q.attempts + 1
    from picked where q.notification_id = picked.notification_id
    returning q.notification_id, q.subject, q.details
  )
  select c.notification_id, u.email::text, c.subject, c.details, n.url
  from claimed c
  join public.notifications n on n.id = c.notification_id
  join auth.users u on u.id = n.user_id
  order by n.created_at
$$;

revoke all on function public.add_notification_change(uuid, text, text, jsonb, integer),
  public.close_notification_batch(uuid, integer, uuid[], text, text, text, text, jsonb),
  public.claim_client_emails(uuid, integer) from public, anon, authenticated;
grant execute on function public.add_notification_change(uuid, text, text, jsonb, integer),
  public.close_notification_batch(uuid, integer, uuid[], text, text, text, text, jsonb),
  public.claim_client_emails(uuid, integer) to service_role;
