-- Role tests, part 1 of 2: helpers, plus a snapshot of what exists BEFORE migration 0026.
-- Run order (see the test runner): begin; roles_pre.sql; 0026 migration; roles_checks.sql; rollback.
-- Everything happens inside one transaction that is always rolled back, so it leaves nothing behind.
-- NEVER commit this transaction and never run it against production.

set client_min_messages = warning;

create schema t;
grant usage on schema t to anon, authenticated;

-- One row per check.
create table t.results (n serial primary key, label text not null, ok boolean not null);
grant insert on t.results to anon, authenticated;
grant usage on sequence t.results_n_seq to anon, authenticated;

create function t.ok(p_label text, p_ok boolean) returns void language sql as $$
  insert into t.results (label, ok) values (p_label, coalesce(p_ok, false))
$$;

-- Pretend to be this login for the next statements (what auth.uid() will return).
create function t.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

-- How many rows would this query return as the current role? -1 means "permission denied".
create function t.n(p_sql text) returns integer language plpgsql as $$
declare v integer;
begin
  execute 'select count(*) from (' || p_sql || ') q' into v;
  return v;
exception when insufficient_privilege then
  return -1;
end $$;

-- How many rows did this write change? -1 means "permission denied".
create function t.changed(p_sql text) returns integer language plpgsql as $$
declare v integer;
begin
  execute p_sql;
  get diagnostics v = row_count;
  return v;
exception when insufficient_privilege then
  return -1;
end $$;

-- Does this statement fail with exactly this error code? (So a typo cannot pass by accident.)
create function t.fails(p_sql text, p_state text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return sqlstate = p_state;
end $$;

-- Snapshot of today's structure, to prove the migration only ADDS things.
create table t.policy_before as
  select tablename, policyname, cmd, roles::text as roles, coalesce(qual, '') as qual,
         coalesce(with_check, '') as with_check
  from pg_policies where schemaname = 'public';

create table t.function_before as
  select p.oid::regprocedure::text as sig, md5(pg_get_functiondef(p.oid)) as h
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f';

create table t.table_before as
  select c.relname, c.relrowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r';
