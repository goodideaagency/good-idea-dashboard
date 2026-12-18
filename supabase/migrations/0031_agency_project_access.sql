-- 0031: what an AGENCY can read about its own projects, and room for requests that no longer
-- start in ClickUp.
--
-- Why this exists: the agency pages (Dashboard, Projects, a client's page) used to read tasks from
-- ClickUp. They now read the project tables built in 0027 to 0030. An agency login is not staff, so
-- it cannot use team_project_list(); and it may read only the client-facing side. This function is
-- that view: one row per project of the caller's own agency, with the client-facing status, due date,
-- the assigned person's name and plain job title (never a login id, never the internal side).
--
-- It changes nothing that already exists. Production is unaffected until the cutover.
--
-- Rollback:
--   alter table public.service_requests alter column clickup_task_id set not null;  -- only if no row has null
--   drop function if exists public.agency_project_list(uuid);

-- ---------------------------------------------------------------------------------------
-- 1. The agency's own project list (or one project)
-- ---------------------------------------------------------------------------------------
create function public.agency_project_list(p_project uuid default null)
returns table (
  id uuid, account_id uuid, account_name text, account_archived boolean,
  title text, service_key text,
  status_key text, status_label text, status_color text, status_sort integer, status_done boolean,
  due_date date, assignee_name text, assignee_title text, credit_cost integer,
  created_at timestamptz, updated_at timestamptz, closed_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p.id, p.account_id, ac.name, ac.archived,
    p.title, p.service_key,
    cs.key, cs.label, cs.color, cs.sort_order, cs.is_done,
    p.client_due_date,
    st.display_name,
    case when st.user_id is null then null
         else case st.role when 'ads_manager' then 'Ads Manager'
                           when 'account_manager' then 'Account Manager'
                           else 'Good Idea Team' end end,
    p.credit_cost,
    p.created_at, p.updated_at, p.closed_at
  from public.projects p
  join public.accounts ac on ac.id = p.account_id
  join public.status_definitions cs on cs.id = p.client_status_id
  left join public.staff st on st.user_id = p.client_assignee
  where (p_project is null or p.id = p_project)
    and p.agency_id in (select au.agency_id from public.agency_users au where au.user_id = auth.uid())
$$;

revoke all on function public.agency_project_list(uuid) from public, anon;
grant execute on function public.agency_project_list(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------
-- 2. Requests no longer start as a ClickUp task, so the ClickUp id may be empty.
--    (The column keeps its old name; imported history still fills it. UNIQUE still holds:
--    a unique column allows any number of empty values.)
-- ---------------------------------------------------------------------------------------
alter table public.service_requests alter column clickup_task_id drop not null;
