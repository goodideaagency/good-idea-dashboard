-- 0038_team_members.sql
--
-- What the Team page needs (design: team page mockup).
--
-- 1. A login invited as a TEAM MEMBER must not get an agency of its own. handle_new_user (0004)
--    creates one for every new login; it now skips logins marked team_invite. The mark is only a
--    "do not create an agency": it gives no access to anything (access comes from the staff table,
--    which only an admin can write), so someone marking their own sign-up gains nothing.
-- 2. team_save_member changes a person's role and access in one go. It runs with the caller's own
--    rights, so the row rules of 0026 still apply: only an admin can change anything.
--
-- Rollback: restore handle_new_user from 0004, and drop function public.team_save_member.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  new_agency_id uuid;
  provided_agency uuid;
begin
  if new.raw_user_meta_data->>'team_invite' = 'true' then
    return new;
  end if;

  begin
    provided_agency := nullif(new.raw_user_meta_data->>'agency_id', '')::uuid;
  exception when others then
    provided_agency := null;
  end;

  if provided_agency is not null then
    -- Admin-created: attach to the specified agency.
    insert into public.agency_users (user_id, agency_id, role)
    values (new.id, provided_agency, 'owner')
    on conflict do nothing;
    return new;
  end if;

  -- Self-signup: create a fresh agency (unchanged behavior).
  insert into public.agencies (name)
  values (
    coalesce(
      nullif(new.raw_user_meta_data->>'agency_name', ''),
      split_part(new.email, '@', 1)
    )
  )
  returning id into new_agency_id;

  insert into public.agency_users (user_id, agency_id, role)
  values (new.id, new_agency_id, 'owner');

  return new;
end;
$$;

-- Role and access for one team member.
--   admin            sees everything already; their grants are left as they are (a grant is also
--                    what names an agency's account manager).
--   account_manager  "manage" on each ticked agency, client or project. An agency has one account
--                    manager: ticking it removes everyone else's "manage" on it, and hands them
--                    the client-facing role on that agency's open projects.
--   ads_manager      "work" on each ticked agency, client or project.
create function public.team_save_member(
  p_user uuid, p_role text, p_agencies uuid[], p_accounts uuid[], p_projects uuid[])
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_old text;
  v_level text;
  v_previous uuid[];
  v_agency uuid;
begin
  if not public.app_is_admin() then
    raise exception 'Only an admin can change team access.' using errcode = '42501';
  end if;
  select role into v_old from public.staff where user_id = p_user;
  if v_old is null then
    raise exception 'That person is not on the team.';
  end if;
  if p_user = auth.uid() and p_role <> v_old then
    raise exception 'You cannot change your own role.' using errcode = '42501';
  end if;

  p_agencies := coalesce(p_agencies, '{}');
  p_accounts := coalesce(p_accounts, '{}');
  p_projects := coalesce(p_projects, '{}');

  update public.staff set role = p_role where user_id = p_user and role <> p_role;
  if p_role = 'admin' then
    return;
  end if;
  v_level := case p_role when 'account_manager' then 'manage' else 'work' end;

  delete from public.staff_grants g
  where g.staff_user_id = p_user
    and not (g.level = v_level and (
      g.agency_id = any (p_agencies) or g.account_id = any (p_accounts) or g.project_id = any (p_projects)));

  insert into public.staff_grants (staff_user_id, agency_id, level, created_by)
  select p_user, x, v_level, auth.uid() from unnest(p_agencies) x
  where not exists (select 1 from public.staff_grants g where g.staff_user_id = p_user and g.agency_id = x);
  insert into public.staff_grants (staff_user_id, account_id, level, created_by)
  select p_user, x, v_level, auth.uid() from unnest(p_accounts) x
  where not exists (select 1 from public.staff_grants g where g.staff_user_id = p_user and g.account_id = x);
  insert into public.staff_grants (staff_user_id, project_id, level, created_by)
  select p_user, x, v_level, auth.uid() from unnest(p_projects) x
  where not exists (select 1 from public.staff_grants g where g.staff_user_id = p_user and g.project_id = x);

  if p_role = 'account_manager' then
    foreach v_agency in array p_agencies loop
      select array_agg(staff_user_id) into v_previous from public.staff_grants
      where agency_id = v_agency and level = 'manage' and staff_user_id <> p_user;
      continue when v_previous is null;

      update public.projects p set client_assignee = p_user
      from public.status_definitions sd
      where p.agency_id = v_agency and p.client_assignee = any (v_previous)
        and sd.id = p.client_status_id and not sd.is_done;

      delete from public.staff_grants
      where agency_id = v_agency and level = 'manage' and staff_user_id = any (v_previous);
    end loop;
  end if;
end;
$$;

revoke all on function public.team_save_member(uuid, text, uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.team_save_member(uuid, text, uuid[], uuid[], uuid[]) to authenticated;
