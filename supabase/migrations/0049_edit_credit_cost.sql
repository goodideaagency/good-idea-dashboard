-- Change what a credit-paid project costs, after the order. The agency's balance moves by the
-- difference in the same transaction: a higher cost is taken from their credits, a lower one is
-- given back. Either both happen or neither does.
create function public.set_project_credit_cost(p_project uuid, p_cost integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  p public.projects%rowtype;
  v_delta integer;
  v_who text;
  v_left integer;
begin
  if auth.uid() is null or not coalesce(public.app_staff_manages_project(p_project), false) then
    raise exception 'Only someone with manage access can change the cost.' using errcode = '42501';
  end if;
  if p_cost is null or p_cost < 0 or p_cost > 10000 then
    raise exception 'Enter a whole number of credits from 0 to 10000.' using errcode = '23514';
  end if;

  -- Locked until we finish, so two saves at once cannot both charge.
  select * into p from public.projects where id = p_project for update;
  if not found or p.credit_cost is null then
    raise exception 'This project was not paid for with credits.' using errcode = '23514';
  end if;

  v_delta := p_cost - p.credit_cost;
  if v_delta = 0 then
    return jsonb_build_object('ok', true, 'change', 0);
  end if;
  select display_name into v_who from public.staff where user_id = auth.uid();

  if v_delta > 0 then
    if not public.spend_agency_credits(p.agency_id, v_delta, 'task_cost_increase', p.account_id, p.id::text, v_who, p.title) then
      select coalesce(sum(remaining), 0) into v_left
      from public.credit_grants where agency_id = p.agency_id and expires_at > now();
      return jsonb_build_object('ok', false, 'needed', v_delta, 'available', v_left);
    end if;
  else
    perform public.grant_agency_credits(p.agency_id, -v_delta, 'task_cost_decrease', null, p.title, v_who, p.id::text);
  end if;

  update public.projects set credit_cost = p_cost where id = p.id;
  return jsonb_build_object('ok', true, 'change', v_delta);
end;
$$;

revoke execute on function public.set_project_credit_cost(uuid, integer) from public, anon;
grant execute on function public.set_project_credit_cost(uuid, integer) to authenticated, service_role;
