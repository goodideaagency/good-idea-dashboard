-- Client emails (migration 0054). Same rolled-back transaction and fake people as roles_checks.sql.
\o /dev/null
\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'
:as_owner
\set acct '''00000000-0000-4000-8000-00000000c001'''

create temp table ce1 as select public.add_notification_change(:acct, 'zz-task', 'comment', '{"detail":"one"}', 120) as id;
select t.ok('client email: the first change opens a batch to schedule', (select id is not null from ce1));
select t.ok('client email: a second change joins it and is not scheduled twice',
  public.add_notification_change(:acct, 'zz-task', 'comment', '{"detail":"two"}', 120) is null);
select t.ok('client email: both changes are kept, in order',
  (select items from public.notification_batches where id = (select id from ce1)) = '[{"detail":"one"},{"detail":"two"}]');
update public.notification_batches set fires_at = now() - interval '1 hour' where id = (select id from ce1);
select t.ok('client email: an overdue batch is scheduled again',
  public.add_notification_change(:acct, 'zz-task', 'comment', '{"detail":"three"}', 120) = (select id from ce1));

select t.ok('client email: closing is refused if a change arrived meanwhile',
  not public.close_notification_batch((select id from ce1), 2, array['00000000-0000-4000-8000-00000000a005']::uuid[], 'ZZ', 'b', '/u', 'S', '["x"]')
  and not exists (select 1 from public.client_email_queue where batch_id = (select id from ce1))
  and (select sent_at is null from public.notification_batches where id = (select id from ce1)));
select t.ok('client email: closing works, and repeating it is harmless',
  public.close_notification_batch((select id from ce1), 3, array['00000000-0000-4000-8000-00000000a005']::uuid[], 'ZZ', 'b', '/u', 'S', '["x"]')
  and public.close_notification_batch((select id from ce1), 3, array['00000000-0000-4000-8000-00000000a005']::uuid[], 'ZZ', 'b', '/u', 'S', '["x"]'));
select t.ok('client email: closing twice alerts and queues once',
  (select count(*) from public.client_email_queue where batch_id = (select id from ce1)) = 1
  and (select count(*) from public.notifications where task_id = 'zz-task') = 1);
select t.ok('client email: a change after closing opens a new batch',
  public.add_notification_change(:acct, 'zz-task', 'comment', '{"detail":"four"}', 120) <> (select id from ce1));

create temp table ce2 as select * from public.claim_client_emails((select id from ce1));
create temp table ce3 as select * from public.claim_client_emails((select id from ce1));
select t.ok('client email: handed out once, with its address', (select count(*) from ce2 where email is not null and subject = 'S' and url = '/u') = 1 and (select count(*) from ce3) = 0);
update public.client_email_queue set claimed_at = null where batch_id = (select id from ce1);
create temp table ce4 as select * from public.claim_client_emails((select id from ce1));
select t.ok('client email: a refused one is handed out again', (select count(*) from ce4) = 1);
update public.client_email_queue set claimed_at = null, done_at = now() where batch_id = (select id from ce1);
create temp table ce5 as select * from public.claim_client_emails((select id from ce1));
select t.ok('client email: an accepted one is not', (select count(*) from ce5) = 0);

set local role authenticated;
select t.as_user('00000000-0000-4000-8000-00000000a001');
select t.ok('client email: even an admin login cannot read the queue or call these',
  t.n('select 1 from public.client_email_queue') = -1
  and t.fails('select * from public.claim_client_emails()', '42501')
  and t.fails('select public.add_notification_change(null, null, null, null, 1)', '42501')
  and t.fails('select public.close_notification_batch(null, 0, null, null, null, null, null, null)', '42501'));
:as_owner
set local role anon;
select t.ok('client email: logged-out visitors can do nothing',
  t.fails('select * from public.claim_client_emails()', '42501')
  and t.fails('select public.add_notification_change(null, null, null, null, 1)', '42501'));
:as_owner
delete from public.notifications where task_id = 'zz-task';
delete from public.notification_batches where task_id = 'zz-task';
drop table ce1, ce2, ce3, ce4, ce5;
\o
