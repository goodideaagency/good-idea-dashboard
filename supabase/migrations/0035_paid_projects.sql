-- One-off projects an agency pays for in dollars instead of credits. One row
-- per paid Stripe Checkout Session, written as soon as the payment clears, so
-- a paid project can never be lost if the buyer leaves before filling in the
-- form. The unique session id makes the webhook and the return page safe to
-- run in either order.
--
-- 0026-0034 are used by the team workspace work, which is not in production.

create table public.paid_projects (
  id                     uuid primary key default gen_random_uuid(),
  agency_id              uuid not null references public.agencies(id) on delete cascade,
  account_id             uuid not null references public.accounts(id) on delete cascade,
  project_key            text not null,
  stripe_price_id        text not null,
  stripe_session_id      text not null unique,
  amount_cents           integer not null,
  status                 text not null default 'paid' check (status in ('paid', 'submitting', 'submitted')),
  claimed_at             timestamptz,
  clickup_task_id        text,
  clickup_client_task_id text,
  submitted_at           timestamptz,
  created_at             timestamptz not null default now()
);

create index paid_projects_agency_status on public.paid_projects (agency_id, status);

alter table public.paid_projects enable row level security;

-- Agencies may read their own rows. Every write goes through the service-role
-- key on the server.
create policy "members can view their paid projects"
  on public.paid_projects for select
  using ( agency_id in (select agency_id from public.agency_users where user_id = auth.uid()) );
