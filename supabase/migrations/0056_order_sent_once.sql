-- 0056: sending the same order form twice (a double-click, a retry, the back button) makes one project.
-- Each order takes its key before anything is created; a second send finds the key and goes to the
-- project the first one made. Only the server reads or writes this table.
-- Rollback: drop table public.order_submissions;
create table public.order_submissions (
  key         text primary key,
  project_id  uuid references public.projects(id) on delete cascade,
  claimed_at  timestamptz not null default now()
);
create index order_submissions_project_idx on public.order_submissions (project_id);
alter table public.order_submissions enable row level security;
revoke all on public.order_submissions from public, anon, authenticated;
grant select, insert, update, delete on public.order_submissions to service_role;
