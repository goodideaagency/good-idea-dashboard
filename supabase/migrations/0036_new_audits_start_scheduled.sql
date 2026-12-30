-- 0036_new_audits_start_scheduled.sql
--
-- An audit is In Progress, Scheduled or Complete (design, decision 0013). A new one was starting
-- in Queue, which the audit screens do not have. It now starts Scheduled, and wake_scheduled_work()
-- (migration 0034) moves it to In Progress five days before it is due.
--
-- Also moves any audit still sitting in Queue to Scheduled.
--
-- Rollback: drop trigger internal_tasks_audit_start on public.internal_tasks;
--           drop function public.audit_tasks_start_scheduled();

create function public.audit_tasks_start_scheduled()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.origin = 'audit' then
    select id into new.status_id from public.status_definitions where kind = 'internal' and key = 'scheduled';
  end if;
  return new;
end;
$$;

create trigger internal_tasks_audit_start
  before insert on public.internal_tasks
  for each row execute function public.audit_tasks_start_scheduled();

update public.internal_tasks set status_id =
  (select id from public.status_definitions where kind = 'internal' and key = 'scheduled')
where origin = 'audit'
  and status_id = (select id from public.status_definitions where kind = 'internal' and key = 'to_do');
