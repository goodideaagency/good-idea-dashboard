-- Client file tests (migration 0032). Runs AFTER roles_checks.sql in the same rolled-back transaction
-- and reuses its fake people and fake agencies/clients:
--   a001 admin   a002 account manager (MANAGE grant, agency A)   a004 ads manager, no grants
--   a005 ads manager, WORK grant on client A1   a007 INACTIVE account manager (grant on agency A)
--   a008 agency login (member of agency A)
--   agency A has clients A1 (c001) and A2 (c002); agency B has client B1 (c003).
-- Everything this file creates is removed at the end, so later test files see an untouched world.

\o /dev/null

\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'
select set_config('storage.allow_delete_query', 'true', true);

:as_owner
-- A file added by a server job (an import) and already ready, on client A1 and on client B1.
insert into public.account_files (id, agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name, status) values
  ('00000000-0000-4000-8000-00000000f301', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001',
   'brand-kit.pdf', 1000, 'application/pdf', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/seed-brand-kit.pdf', 'Seed', 'ready'),
  ('00000000-0000-4000-8000-00000000f302', '00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003',
   'other.pdf', 1000, 'application/pdf', '00000000-0000-4000-8000-00000000b002/accounts/00000000-0000-4000-8000-00000000c003/seed-other.pdf', 'Seed', 'ready');
insert into storage.objects (bucket_id, name) values
  ('project-files', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/seed-brand-kit.pdf'),
  ('project-files', '00000000-0000-4000-8000-00000000b002/accounts/00000000-0000-4000-8000-00000000c003/seed-other.pdf');

select t.ok('server jobs can import a client file, and the guard accepts it in its own client folder',
  (select count(*) = 2 from public.account_files where id in ('00000000-0000-4000-8000-00000000f301', '00000000-0000-4000-8000-00000000f302')));
select t.ok('a client file must sit in its own client folder, a path with .. is refused, and a client from another agency is refused',
  t.fails($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
     values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'x.pdf', 10, 'application/pdf', 'elsewhere/x.pdf', 'Seed')$q$, '23514')
  and t.fails($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
     values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'x.pdf', 10, 'application/pdf', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/../x.pdf', 'Seed')$q$, '23514')
  and t.fails($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
     values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c003', 'x.pdf', 10, 'application/pdf', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c003/x.pdf', 'Seed')$q$, '23514'));

-- ---------------------------------------------------------------------------------------
-- Anonymous visitors
-- ---------------------------------------------------------------------------------------
:as_anon
select t.ok('anonymous: cannot read or add client files',
  t.n('select 1 from public.account_files') = -1
  and t.changed($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
        values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'x.pdf', 10, 'application/pdf', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/anon.pdf', 'x')$q$) = -1);

-- ---------------------------------------------------------------------------------------
-- The agency login (member of agency A)
-- ---------------------------------------------------------------------------------------
:as_agency
select t.ok('agency: reads its own client''s file, not the other agency''s',
  t.n($q$select 1 from public.account_files where id = '00000000-0000-4000-8000-00000000f301'$q$) = 1
  and t.n($q$select 1 from public.account_files where id = '00000000-0000-4000-8000-00000000f302'$q$) = 0);
select t.ok('agency: can reserve a file for its own client',
  t.changed($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name, status, uploaded_by)
     values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'logo.png', 2000, 'image/png',
             '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/agency-logo.png', 'Pretend Admin', 'ready', '00000000-0000-4000-8000-00000000a001')$q$) = 1);
select t.ok('guard: a reserved file starts as pending, whatever the request said',
  (select status = 'pending' from public.account_files where storage_path like '%agency-logo.png'));
select t.ok('guard: the uploader is the real signed-in login, not who the request claimed',
  (select uploaded_by = '00000000-0000-4000-8000-00000000a008' from public.account_files where storage_path like '%agency-logo.png'));
select t.ok('guard: the uploader name is taken from the account, not from the request',
  (select uploader_name <> 'Pretend Admin' and uploader_name <> '' from public.account_files where storage_path like '%agency-logo.png'));
select t.ok('agency: cannot reserve a file for another agency''s client',
  t.changed($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
     values ('00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003', 'x.png', 10, 'image/png',
             '00000000-0000-4000-8000-00000000b002/accounts/00000000-0000-4000-8000-00000000c003/x.png', 'x')$q$) = -1
  or t.fails($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
     values ('00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003', 'x.png', 10, 'image/png',
             '00000000-0000-4000-8000-00000000b002/accounts/00000000-0000-4000-8000-00000000c003/x.png', 'x')$q$, '42501'));
insert into storage.objects (bucket_id, name)
  values ('project-files', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/agency-logo.png');
select t.ok('storage: the agency can upload to the path it reserved, and nowhere else',
  t.n($q$select 1 from storage.objects where name like '%/agency-logo.png'$q$) = 1   -- the uploader must see it to confirm it
  and t.fails($q$insert into storage.objects (bucket_id, name) values ('project-files',
    '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/unreserved.png')$q$, '42501'));
:as_admin
select t.ok('storage: nobody else can read the stored copy until the upload is confirmed (not even an admin)',
  t.n($q$select 1 from storage.objects where name like '%/agency-logo.png'$q$) = 0);
:as_agency
update public.account_files set status = 'ready' where storage_path like '%agency-logo.png';
select t.ok('agency: can confirm its own upload, making the file ready and readable',
  (select status = 'ready' from public.account_files where storage_path like '%agency-logo.png')
  and t.n($q$select 1 from storage.objects where name like '%/agency-logo.png'$q$) = 1);
select t.ok('agency: cannot rename or resize a client file, nor move a ready file back to pending',
  t.changed($q$update public.account_files set file_name = 'evil.exe' where storage_path like '%agency-logo.png'$q$) = -1
  and t.fails($q$update public.account_files set status = 'pending' where storage_path like '%agency-logo.png'$q$, '42501'));
select t.ok('agency: cannot remove a file someone else added (the team''s seed file), but can read its stored copy',
  t.changed($q$delete from public.account_files where id = '00000000-0000-4000-8000-00000000f301'$q$) = 0
  and t.n($q$select 1 from storage.objects where name like '%/seed-brand-kit.pdf'$q$) = 1
  and t.n($q$select 1 from storage.objects where name like '%/seed-other.pdf'$q$) = 0);

-- ---------------------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------------------
:as_admin
select t.ok('admin: sees every client''s files',
  t.n($q$select 1 from public.account_files where id in ('00000000-0000-4000-8000-00000000f301', '00000000-0000-4000-8000-00000000f302')$q$) = 2);
:as_am_mgr
select t.ok('account manager with an agency grant: sees agency A''s files, not agency B''s',
  t.n($q$select 1 from public.account_files where id = '00000000-0000-4000-8000-00000000f301'$q$) = 1
  and t.n($q$select 1 from public.account_files where id = '00000000-0000-4000-8000-00000000f302'$q$) = 0);
:as_am_mgr
select t.ok('account manager with an agency grant: cannot file a client of ANOTHER agency under their own agency',
  t.fails($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
     values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c003', 'x.pdf', 10, 'application/pdf',
             '00000000-0000-4000-8000-00000000b002/accounts/00000000-0000-4000-8000-00000000c003/mismatch.pdf', 'x')$q$, '23514'));
:as_ads_c
select t.ok('ads manager with a grant on client A1: sees A1''s files, and the stored copy',
  t.n($q$select 1 from public.account_files where account_id = '00000000-0000-4000-8000-00000000c001'$q$) = 2
  and t.n($q$select 1 from storage.objects where name like '%/seed-brand-kit.pdf'$q$) = 1);
select t.ok('ads manager with a grant: can add a file for that client, but cannot remove what someone else added',
  t.changed($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
     values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'notes.pdf', 10, 'application/pdf',
             '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/staff-notes.pdf', 'x')$q$) = 1
  and t.changed($q$delete from public.account_files where id = '00000000-0000-4000-8000-00000000f301'$q$) = 0
  and t.changed($q$delete from public.account_files where storage_path like '%agency-logo.png'$q$) = 0);
:as_owner
insert into storage.objects (bucket_id, name)
  values ('project-files', '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/staff-notes.pdf');
:as_ads_c
select t.ok('ads manager: can read the stored copy of the file they just added, before it is confirmed',
  t.n($q$select 1 from storage.objects where name like '%/staff-notes.pdf'$q$) = 1);
:as_owner
delete from public.staff_grants
  where staff_user_id = '00000000-0000-4000-8000-00000000a005' and account_id = '00000000-0000-4000-8000-00000000c001';
:as_ads_c
select t.ok('ads manager whose access to the client was removed: can no longer read their own pending file',
  t.n($q$select 1 from storage.objects where name like '%/staff-notes.pdf'$q$) = 0);
:as_owner
insert into public.staff_grants (staff_user_id, account_id, level)
  values ('00000000-0000-4000-8000-00000000a005', '00000000-0000-4000-8000-00000000c001', 'work');
delete from storage.objects where name like '%/staff-notes.pdf';
:as_ads_0
select t.ok('ads manager with no access: sees no client files and cannot add one',
  t.n('select 1 from public.account_files') = 0
  and t.n($q$select 1 from storage.objects where name like '%/seed-brand-kit.pdf'$q$) = 0
  and t.changed($q$insert into public.account_files (agency_id, account_id, file_name, size_bytes, content_type, storage_path, uploader_name)
     values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'n.pdf', 10, 'application/pdf',
             '00000000-0000-4000-8000-00000000b001/accounts/00000000-0000-4000-8000-00000000c001/n.pdf', 'x')$q$) = -1);
:as_inactive
select t.ok('an inactive account manager sees nothing', t.n('select 1 from public.account_files') = 0);

-- ---------------------------------------------------------------------------------------
-- Removing
-- ---------------------------------------------------------------------------------------
:as_agency
select t.ok('agency: can remove a file it added (stored copy, then row)',
  t.changed($q$delete from storage.objects where name like '%/agency-logo.png'$q$) = 1
  and t.changed($q$delete from public.account_files where storage_path like '%agency-logo.png'$q$) = 1);
:as_admin
select t.ok('admin: can remove anyone''s file',
  t.changed($q$delete from public.account_files where id = '00000000-0000-4000-8000-00000000f302'$q$) = 1);

-- ---------------------------------------------------------------------------------------
-- Cleaning up what this file created
-- ---------------------------------------------------------------------------------------
:as_owner
delete from storage.objects where name like '00000000-0000-4000-8000-00000000b00%/accounts/%';
delete from public.account_files where storage_path like '00000000-0000-4000-8000-00000000b00%/accounts/%';
select t.ok('this file left nothing behind',
  not exists (select 1 from public.account_files where storage_path like '00000000-0000-4000-8000-00000000b00%/accounts/%')
  and not exists (select 1 from storage.objects where name like '00000000-0000-4000-8000-00000000b00%/accounts/%'));
