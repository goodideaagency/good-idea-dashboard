-- The answers from a service form, shown under "Project details" to the team and to the agency that
-- sent them. Until now they were only written into an internal note, which agencies cannot read.
-- One row per project; written only by the server (service role) when the form is submitted.

create table public.project_intake (
  project_id uuid primary key references public.projects (id) on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'array'), -- [{ "q": question, "a": answer }]
  created_at timestamptz not null default now()
);

alter table public.project_intake enable row level security;
revoke all on public.project_intake from public, anon, authenticated;
grant select on public.project_intake to authenticated;
grant all on public.project_intake to service_role;

-- Exactly who can see the project: its agency, and the staff who can see it.
create policy project_intake_read on public.project_intake for select to authenticated
  using (public.app_can_see_project(project_id));

-- Forms already submitted: every submission has been kept since migration 0020. Ours point at the
-- project id; ones sent while ClickUp held the work point at the task the project is imported from.
insert into public.project_intake (project_id, answers)
select distinct on (p.id) p.id, a.answers
from public.intake_submissions s
join public.projects p
  on p.id::text = s.external_ids ->> 'projectId'
  or p.legacy_clickup_client_task_id = s.external_ids ->> 'clientTaskId'
cross join lateral (
  select jsonb_agg(jsonb_build_object('q', r.value ->> 'question', 'a', r.value ->> 'answer') order by r.ordinality) as answers
  from jsonb_array_elements(s.raw_data -> 'readable') with ordinality r
  where coalesce(r.value ->> 'answer', '') not in ('', '—')
) a
where s.kind in ('managed_service_intake', 'service_request') and a.answers is not null
order by p.id, s.created_at desc;
