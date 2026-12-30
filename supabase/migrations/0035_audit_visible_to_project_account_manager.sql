-- 0035_audit_visible_to_project_account_manager.sql
--
-- The monthly audit belongs to the project's account manager (owner, 2026-12-20). Before this,
-- someone named as a project's account manager but without access to the whole client could
-- see the project and not its audit.
--
-- One function is replaced; no table or data changes. Ads managers still never see audits
-- (they lack view_am_only_tasks), and agencies never see internal tasks.
--
-- Rollback: re-create app_staff_sees_task as written in 0030.

create or replace function public.app_staff_sees_task(p_task uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.app_is_admin()
    or exists (
      select 1
      from public.internal_tasks t
      join public.staff s on s.user_id = auth.uid() and s.active
      where t.id = p_task
        and public.app_staff_can('view_internal')
        and (t.audience = 'all_staff' or public.app_staff_can('view_am_only_tasks'))
        and (
          t.assignee_user_id = auth.uid()
          or public.app_staff_sees_account(t.account_id, t.agency_id)
          or (t.origin = 'audit' and exists (
                select 1 from public.projects p
                where p.id = t.project_id and p.client_assignee = auth.uid()))
        )
    ),
    false)
$$;
