-- 0039: two things found by testing a purchase end to end.
--
-- 1. A new project goes to the account manager who manages its client, else its agency. Before this it
--    had no account manager until someone set one.
-- 2. The intake form's answers are saved as the project's first update. "New project requested" already
--    announces it, so the answers no longer announce themselves a second time.

create function public.projects_default_manager()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.client_assignee is null then
    select s.user_id into new.client_assignee
    from public.staff_grants g
    join public.staff s on s.user_id = g.staff_user_id
    where s.active and s.role = 'account_manager' and g.level = 'manage'
      and (g.account_id = new.account_id or g.agency_id = new.agency_id)
    order by (g.account_id is null), s.display_name
    limit 1;
  end if;
  return new;
end;
$$;

revoke all on function public.projects_default_manager() from public, anon, authenticated;

create trigger projects_default_manager before insert on public.projects
  for each row execute function public.projects_default_manager();

create or replace function public.team_notif_on_message() returns trigger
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
  elsif not (new.author_user_id is null and new.author_name = 'Intake form') then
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
