-- 0057: tell account managers when an agency starts a monthly service.
--
-- 0037 announced a new project only when it starts in Scoping. Monthly services start as Ongoing, so
-- the people who manage that agency heard nothing in the app or by email. Same alert type, so the
-- same people get it and the email queue (0052) already carries it.
--
-- A project that carries an old date is being copied in from ClickUp, not ordered: no alert.
--
-- Rollback: restore team_notif_on_request() from 0037.

create or replace function public.team_notif_on_request() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_key text;
begin
  select key into v_key from public.status_definitions where id = new.client_status_id;
  if v_key in ('scoping', 'ongoing') and new.created_at > now() - interval '1 hour' then
    perform public.team_notif_add(array(select public.team_notif_managers(new.id)), new.id, 'request',
      case when v_key = 'ongoing' then coalesce(new.requested_by_name || ' started a new service: ', 'New service started: ') || new.title
           else coalesce(new.requested_by_name || ' requested a new project: ', 'New project requested: ') || new.title end,
      null, new.requested_by_name);
  end if;
  return new;
exception when others then
  raise warning 'team notification failed: %', sqlerrm;
  return new;
end;
$$;
