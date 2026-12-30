-- 0042: nothing repeating falls on a weekend (owner). A date that would land on a Saturday or Sunday
-- lands on the Monday after. The schedule itself does not move: the next one is still worked out from
-- the original day. A date a person types by hand is left as they typed it.

create function public.schedule_off_weekend(p_date date)
returns date
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_date + case extract(isodow from p_date)::integer when 6 then 2 when 7 then 1 else 0 end
$$;

-- The old function keeps working out the plain calendar dates, under a new name.
alter function public.schedule_next_after(text, integer, date, date) rename to schedule_raw_next_after;

create function public.schedule_next_after(p_kind text, p_interval integer, p_anchor date, p_after date)
returns date
language sql
immutable
set search_path = public, pg_temp
as $$
  select public.schedule_off_weekend(public.schedule_raw_next_after(p_kind, p_interval, p_anchor, p_after))
$$;

-- On or after p_from, counting a weekend date by the Monday it lands on.
create or replace function public.first_scheduled_on_or_after(p_kind text, p_interval integer, p_anchor date, p_from date)
returns date
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_raw date;
begin
  v_raw := public.schedule_raw_next_after(p_kind, p_interval, p_anchor, p_from - 3);
  while public.schedule_off_weekend(v_raw) < p_from loop
    v_raw := public.schedule_raw_next_after(p_kind, p_interval, p_anchor, v_raw);
  end loop;
  return public.schedule_off_weekend(v_raw);
end;
$$;

revoke all on function public.schedule_off_weekend(date), public.schedule_next_after(text, integer, date, date)
  from public, anon;
grant execute on function public.schedule_off_weekend(date), public.schedule_next_after(text, integer, date, date)
  to authenticated;

-- Repeating work already waiting on a weekend moves to the Monday.
update public.project_internal pi
set internal_due_date = public.schedule_off_weekend(pi.internal_due_date)
from public.work_recurrence r
where r.project_id = pi.project_id and r.active and extract(isodow from pi.internal_due_date) in (6, 7);

update public.internal_tasks t
set due_date = public.schedule_off_weekend(t.due_date)
from public.work_recurrence r
where r.task_id = t.id and r.active and extract(isodow from t.due_date) in (6, 7);
