-- An introductory discount can be a percentage as well as a dollar amount, never both.
alter table public.affiliates
  add column intro_discount_percent numeric(5, 2) not null default 0
    check (intro_discount_percent >= 0 and intro_discount_percent <= 100),
  add constraint affiliates_one_discount check (intro_discount_cents = 0 or intro_discount_percent = 0);
