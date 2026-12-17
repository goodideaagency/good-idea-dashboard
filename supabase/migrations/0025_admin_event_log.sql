-- Remembers which admin notification emails have already been sent, so that
-- Stripe re-delivering an event, or retrying a failed payment for weeks, does
-- not email the team again for the same thing. One row per event; the key says
-- what happened (for example "payment_failed:in_123").
-- Only the service-role key (server-side) can read/write this table.
--
-- 0024 is reserved for the affiliates migration (already applied to production).

create table public.admin_event_log (
  event_key  text primary key,
  created_at timestamptz not null default now()
);

alter table public.admin_event_log enable row level security;
-- No policies on purpose: no logged-in user can read/write this directly.
