-- Credit and sign-up helper functions run with elevated rights and were callable by anyone holding the
-- public web key, because Postgres lets everyone run a new function unless told otherwise. The app
-- only ever calls them from the server (service key), so take that right away from everyone else.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('grant_agency_credits', 'spend_agency_credits', 'forfeit_agency_credits', 'email_has_account')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- What should show afterwards: anyone = false, signed_in = false, server = true.
select p.proname as function,
       has_function_privilege('anon', p.oid, 'execute') as anyone,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('service_role', p.oid, 'execute') as server
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('grant_agency_credits', 'spend_agency_credits', 'forfeit_agency_credits', 'email_has_account')
order by 1;
