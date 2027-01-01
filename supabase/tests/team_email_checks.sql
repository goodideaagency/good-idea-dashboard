-- Team emails (migration 0052). Same rolled-back transaction and fake people as roles_checks.sql.
\o /dev/null
\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'
:as_owner

create function t.queued(p_who text, p_type text) returns bigint language sql stable security definer as $$
  select count(*) from public.team_email_queue q join public.notifications n on n.id = q.notification_id
  where n.user_id = ('00000000-0000-4000-8000-00000000' || p_who)::uuid and n.team_type = p_type
    and n.task_id = '00000000-0000-4000-8000-00000000d501'
$$;

insert into public.projects (id, agency_id, account_id, title, client_status_id) values
  ('00000000-0000-4000-8000-00000000d501', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Email',
   (select id from public.status_definitions where kind = 'client' and key = 'scoping'));
select t.ok('email: a new order is queued for those who manage it', t.queued('a001', 'request') = 1 and t.queued('a002', 'request') = 1);
insert into public.project_internal_assignees (project_id, staff_user_id) values ('00000000-0000-4000-8000-00000000d501', '00000000-0000-4000-8000-00000000a005');
select t.ok('email: an assignment is queued', t.queued('a005', 'assigned') = 1);
insert into public.project_comments (project_id, author_kind, author_name, body) values ('00000000-0000-4000-8000-00000000d501', 'agency', 'Jordan Lee', 'Hello');
select t.ok('email: a client comment is queued for the owner and managers',
  t.queued('a005', 'comment') = 1 and t.queued('a002', 'comment') = 1 and t.queued('a001', 'comment') = 1);
insert into public.project_notes (project_id, author_user_id, author_name, body) values ('00000000-0000-4000-8000-00000000d501', '00000000-0000-4000-8000-00000000a001', 'x', 'Internal');
select t.ok('email: internal updates are not emailed', t.queued('a005', 'update') = 0);

update public.project_internal set internal_due_date = (now() at time zone 'America/New_York')::date,
  internal_status_id = (select id from public.status_definitions where kind = 'internal' and key = 'in_progress')
  where project_id = '00000000-0000-4000-8000-00000000d501';
select public.wake_scheduled_work(5);
select public.team_notif_due_today();
select public.team_notif_due_today();
select t.ok('email: the daily run works with nobody signed in, once a day', t.queued('a005', 'due') = 1);

create temp table c1 as select * from public.claim_team_emails(500) where project_id = '00000000-0000-4000-8000-00000000d501';
create temp table c2 as select * from public.claim_team_emails(500) where project_id = '00000000-0000-4000-8000-00000000d501';
select t.ok('email: handed out with address and names', (select count(*) from c1) >= 7
  and not exists (select 1 from c1 where email is null or account_name <> 'ZZ Client A1' or agency_name <> 'ZZ Test Agency A'));
select t.ok('email: never handed out twice at once', (select count(*) from c2) = 0);
update public.team_email_queue set claimed_at = now() - interval '11 minutes' where notification_id in (select notification_id from c1);
update public.team_email_queue set done_at = now() where notification_id = (select notification_id from c1 limit 1);
create temp table c3 as select * from public.claim_team_emails(500) where project_id = '00000000-0000-4000-8000-00000000d501';
select t.ok('email: an unfinished one is retried, a sent one is not', (select count(*) from c3) = (select count(*) from c1) - 1);

update public.agencies set archived = true where id = '00000000-0000-4000-8000-00000000b001';
update public.team_email_queue set claimed_at = null, done_at = null, attempts = 0 where notification_id in (select notification_id from c1);
create temp table c4 as select * from public.claim_team_emails(500) where project_id = '00000000-0000-4000-8000-00000000d501';
select t.ok('email: an archived agency''s message still goes out, its due reminders do not',
  exists (select 1 from c4 where team_type = 'comment') and not exists (select 1 from c4 where team_type = 'due'));
update public.agencies set archived = false where id = '00000000-0000-4000-8000-00000000b001';
update public.projects set client_status_id = (select id from public.status_definitions where kind = 'client' and key = 'complete') where id = '00000000-0000-4000-8000-00000000d501';
update public.projects set client_status_id = (select id from public.status_definitions where kind = 'client' and key = 'scoping') where id = '00000000-0000-4000-8000-00000000d501';
select t.ok('reopening a finished project alerts and emails the managers',
  t.queued('a002', 'request') = 2 and exists (select 1 from public.notifications where title = 'ZZ Email was reopened'));

set local role authenticated;
select t.as_user('00000000-0000-4000-8000-00000000a001');
select t.ok('email queue: even an admin login cannot read or claim it',
  t.n('select 1 from public.team_email_queue') = -1 and t.fails('select * from public.claim_team_emails(1)', '42501'));
:as_owner
set local role anon;
select t.ok('email queue: logged-out visitors can do nothing',
  t.fails('select * from public.claim_team_emails(1)', '42501') and t.fails('select public.team_notif_due_today()', '42501')
  and t.fails('select public.wake_scheduled_work(5)', '42501'));
:as_owner
drop table c1, c2, c3, c4;
delete from public.notifications where task_id = '00000000-0000-4000-8000-00000000d501';
delete from public.projects where id = '00000000-0000-4000-8000-00000000d501';
drop function t.queued(text, text);
\o
