-- 0055: payment alerts ("Payment received", "Payment failed") can be saved.
--
-- The app saves them with "on conflict (user_id, stripe_invoice_id, kind)". The matching index from
-- 0019 only covered rows with an invoice, and Postgres does not accept such a partial index there, so
-- every payment alert was refused. A full index gives the same protection: rows without an invoice never
-- clash, because empty values are not equal to each other.
-- Rollback: recreate the index from 0019.
drop index if exists public.notifications_invoice_dedup_idx;
create unique index notifications_invoice_dedup_idx on public.notifications (user_id, stripe_invoice_id, kind);
