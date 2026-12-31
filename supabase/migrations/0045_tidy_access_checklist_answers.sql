-- Answers copied from earlier submissions list every access checkbox as Yes or No. Show them the way
-- new submissions are saved: one "Access Checklist" row naming the ticked ones.

update public.project_intake i
set answers = (
  select coalesce(jsonb_agg(x.e order by x.o), '[]'::jsonb)
  from (
    select r.value as e, r.ordinality as o
    from jsonb_array_elements(i.answers) with ordinality r
    where r.value ->> 'q' not like '% access provided'
    union all
    select jsonb_build_object('q', 'Access Checklist',
             'a', string_agg(regexp_replace(r.value ->> 'q', ' access provided$', ''), ', ' order by r.ordinality)),
           1000000
    from jsonb_array_elements(i.answers) with ordinality r
    where r.value ->> 'q' like '% access provided' and r.value ->> 'a' = 'Yes'
    having count(*) > 0
  ) x
)
where exists (select 1 from jsonb_array_elements(i.answers) e where e ->> 'q' like '% access provided');
