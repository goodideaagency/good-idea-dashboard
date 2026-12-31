-- Affiliate / referral tracking (see src/lib/affiliates.ts).
--
-- An affiliate is a partner who refers agencies to Good Idea and earns a
-- commission on what those agencies pay. Each affiliate carries its OWN
-- terms (a percentage or a flat amount, for a set time or ongoing), so each
-- partner is just a row -- nothing is hardcoded.
--
-- Purely additive: no existing column or table is changed, so this is safe to
-- run before or after the matching code is deployed.

create table public.affiliates (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  -- Referral code members enter at signup / get in their link (?ref=CODE).
  -- Always stored uppercase.
  code            text not null unique check (code = upper(code) and length(code) between 3 and 32),
  contact_email   text,

  -- Commission terms.
  --   percent: commission_value is a percentage of collected fees (10 = 10%)
  --   flat:    commission_value is dollars paid per referred agency, per month
  --            in which that agency has collected fees inside the window
  commission_type   text not null check (commission_type in ('percent', 'flat')),
  commission_value  numeric(10, 2) not null check (commission_value >= 0),
  -- How long commission runs, counted from the date the agency was referred.
  -- NULL = for as long as the referred agency keeps paying.
  commission_months integer check (commission_months is null or commission_months > 0),

  -- Introductory discount the referred agency gets on each managed service
  -- (a Stripe coupon is created from these on first use). 0 = no discount.
  intro_discount_cents  integer not null default 0 check (intro_discount_cents >= 0),
  intro_discount_months integer not null default 0 check (intro_discount_months >= 0),

  -- Inactive = no NEW referrals or intro discounts, but commission on agencies
  -- already referred keeps being tracked.
  active          boolean not null default true,
  notes           text,
  created_at      timestamptz not null default now()
);

alter table public.affiliates enable row level security;
-- No policies on purpose: only the server-role key (admin pages / signup) touches this.

-- Which affiliate referred an agency, when, and how it was attributed.
--   code   = they used the referral code/link at signup
--   manual = an admin tagged it (an introduction that signed up without the code)
alter table public.agencies
  add column affiliate_id     uuid references public.affiliates(id) on delete set null,
  add column referred_at      timestamptz,
  add column referral_source  text check (referral_source in ('code', 'manual'));

create index agencies_affiliate_idx on public.agencies (affiliate_id);

-- A monthly commission statement, frozen when it is marked paid so the numbers
-- you actually paid never shift under you if a refund shows up later. A later
-- refund/chargeback is carried as an adjustment on the NEXT statement instead.
create table public.affiliate_statements (
  id                uuid primary key default gen_random_uuid(),
  affiliate_id      uuid not null references public.affiliates(id) on delete cascade,
  period            text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),   -- 'YYYY-MM' (month fees were collected)
  commission_cents  integer not null,       -- commission for this period's fees
  adjustments_cents integer not null default 0,  -- corrections to EARLIER periods settled here (negative = refund/chargeback deduction)
  total_cents       integer not null,       -- commission_cents + adjustments_cents = what was paid
  lines             jsonb not null,         -- frozen per-account rows (the report sent to the affiliate)
  adjustments       jsonb not null default '[]'::jsonb,  -- [{ period, cents }] settled in this statement
  payment_reference text,                   -- e.g. ACH confirmation / date sent
  paid_at           timestamptz not null default now(),
  paid_by           text,                   -- admin email
  unique (affiliate_id, period)
);

alter table public.affiliate_statements enable row level security;
-- No policies on purpose: server-role key only.

-- No affiliates are seeded here. Each one is added from Admin -> Affiliates, so partner names,
-- contacts and terms stay in the database and out of the code.
