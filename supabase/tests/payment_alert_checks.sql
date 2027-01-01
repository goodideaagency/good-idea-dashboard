-- Payment alerts (migration 0055). Same rolled-back transaction and fake people as roles_checks.sql.
\o /dev/null
reset role;
insert into public.notifications (user_id, agency_id, title, kind, stripe_invoice_id)
select '00000000-0000-4000-8000-00000000a005', '00000000-0000-4000-8000-00000000b001', 'ZZ Paid', k, 'in_zz'
from unnest(array['payment_failed', 'payment_failed', 'payment_succeeded']) k
on conflict (user_id, stripe_invoice_id, kind) do nothing;
select t.ok('payment alert: saved once per invoice and outcome', (select count(*) from public.notifications where stripe_invoice_id = 'in_zz') = 2);
insert into public.notifications (user_id, agency_id, title) select '00000000-0000-4000-8000-00000000a005', '00000000-0000-4000-8000-00000000b001', 'ZZ Plain' from generate_series(1, 2);
select t.ok('payment alert: ordinary alerts are not limited', (select count(*) from public.notifications where title = 'ZZ Plain') = 2);
delete from public.notifications where title in ('ZZ Paid', 'ZZ Plain');
\o
