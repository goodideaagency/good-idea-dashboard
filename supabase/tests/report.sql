-- Final step of every test run: print the results and fail loudly if any check failed.
-- (Each checks file silences its own output with "\o /dev/null"; this puts it back.)
\o
reset role;
\pset tuples_only off
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed, count(*) as total
from t.results;
select case when ok then 'PASS' else 'FAIL' end as result, label from t.results order by n;
do $$
begin
  if exists (select 1 from t.results where not ok) then
    raise exception 'ROLE TESTS FAILED (see the FAIL rows above)';
  end if;
end $$;
