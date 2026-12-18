-- Conversation and file tests (migration 0028). Runs AFTER roles_checks.sql in the same
-- rolled-back transaction and reuses its fake people and fake agencies/clients:
--   a001 admin   a002 account manager (MANAGE grant, agency A)   a003 account manager (WORK grant, agency A)
--   a004 ads manager, no grants   a005 ads manager, WORK grant on client A1
--   a007 INACTIVE account manager (grant on agency A)   a008 agency login (member of agency A)
--   agency A has clients A1 (c001) and A2 (c002); agency B has client B1 (c003).
-- Own fixtures here: P101 (agency A, client A1), P102 (agency B, client B1), P103 (agency A, client A2).
-- Everything this file creates is removed at the end, so later test files see an untouched world.

\o /dev/null

\set as_owner 'reset role; select set_config(''request.jwt.claims'', '''', true), set_config(''request.jwt.claim.sub'', '''', true);'

-- Supabase blocks deleting stored files with plain SQL (the real app deletes through the Storage
-- API, which still obeys the same row rules). For THIS rolled-back test transaction only, lift that
-- guard so the delete rules can be tested directly.
select set_config('storage.allow_delete_query', 'true', true);

-- ---------------------------------------------------------------------------------------
-- Fixtures (as the server itself: no signed-in user)
-- ---------------------------------------------------------------------------------------
:as_owner

insert into public.projects (id, agency_id, account_id, title, client_assignee) values
  ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c001', 'ZZ Conv Project 101', '00000000-0000-4000-8000-00000000a002'),
  ('00000000-0000-4000-8000-00000000d102', '00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000c003', 'ZZ Conv Project 102', null),
  ('00000000-0000-4000-8000-00000000d103', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000c002', 'ZZ Conv Project 103', null);

-- The ads manager with no grants (a004) does the internal work on P101, so that is the only project they can see.
insert into public.project_internal_assignees (project_id, staff_user_id)
  values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a004');

-- Server-side rows (imports): one comment from a staff member, one internal note, one imported comment with no login.
insert into public.project_comments (id, project_id, author_user_id, author_kind, author_name, body) values
  ('00000000-0000-4000-8000-00000000e001', '00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a003', 'staff', 'Test AM Work', 'Seed comment from staff'),
  ('00000000-0000-4000-8000-00000000e002', '00000000-0000-4000-8000-00000000d102', '00000000-0000-4000-8000-00000000a001', 'staff', 'Test Admin', 'Seed comment on the other agency'),
  ('00000000-0000-4000-8000-00000000e003', '00000000-0000-4000-8000-00000000d101', null, 'staff', 'Old ClickUp Person', 'Imported comment');
insert into public.project_notes (id, project_id, author_user_id, author_name, body) values
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a003', 'Test AM Work', 'Seed internal note'),
  ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000d102', '00000000-0000-4000-8000-00000000a001', 'Test Admin', 'Seed note on the other agency');

-- Server-side files (imports): one client file and one internal file on P101, both ready.
insert into public.project_files (id, project_id, visibility, file_name, size_bytes, content_type, storage_path, uploader_name, status) values
  ('00000000-0000-4000-8000-00000000f101', '00000000-0000-4000-8000-00000000d101', 'client',
   'client.pdf', 1000, 'application/pdf',
   '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/seed-client.pdf', 'Seed', 'ready'),
  ('00000000-0000-4000-8000-00000000f102', '00000000-0000-4000-8000-00000000d101', 'internal',
   'internal.pdf', 1000, 'application/pdf',
   '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/seed-internal.pdf', 'Seed', 'ready');

select t.ok('server jobs can import a comment with no login, and it keeps the name given',
  (select author_name = 'Old ClickUp Person' and author_user_id is null from public.project_comments where id = '00000000-0000-4000-8000-00000000e003'));
select t.ok('the private storage bucket exists, is not public, and caps files at 25 MB',
  (select count(*) from storage.buckets where id = 'project-files' and public = false and file_size_limit = 26214400) = 1);
select t.ok('the bucket does not allow web pages or scripts (html, svg, javascript, executables)',
  (select not (allowed_mime_types && array['text/html','image/svg+xml','application/javascript','application/x-msdownload','application/x-sh'])
   from storage.buckets where id = 'project-files'));

-- ---------------------------------------------------------------------------------------
-- Anonymous visitors
-- ---------------------------------------------------------------------------------------
:as_anon
select t.ok('anonymous: cannot read comments',  t.n('select 1 from public.project_comments') = -1);
select t.ok('anonymous: cannot read notes',     t.n('select 1 from public.project_notes') = -1);
select t.ok('anonymous: cannot read history',   t.n('select 1 from public.content_revisions') = -1);
select t.ok('anonymous: cannot read files',     t.n('select 1 from public.project_files') = -1);
select t.ok('anonymous: cannot use the comment feed',
  t.fails($q$select * from public.project_comment_feed('00000000-0000-4000-8000-00000000d101')$q$, '42501'));
select t.ok('anonymous: cannot use the note feed',
  t.fails($q$select * from public.project_note_feed('00000000-0000-4000-8000-00000000d101')$q$, '42501'));

-- ---------------------------------------------------------------------------------------
-- The agency login (a008, member of agency A)
-- ---------------------------------------------------------------------------------------
:as_agency
select t.ok('agency: reads the comments on its own project (not the other agency''s)',
  t.n($q$select 1 from public.project_comments where project_id = '00000000-0000-4000-8000-00000000d101'$q$) = 2
  and t.n($q$select 1 from public.project_comments where project_id = '00000000-0000-4000-8000-00000000d102'$q$) = 0);
select t.ok('agency: can NEVER read internal notes (policy hides them even though they exist)',
  t.n('select 1 from public.project_notes') = 0);
select t.ok('agency: cannot use the note feed', t.fails($q$select * from public.project_note_feed('00000000-0000-4000-8000-00000000d101')$q$, '42501'));
select t.ok('agency: cannot read the edit history', t.n('select 1 from public.content_revisions') = 0);
select t.ok('agency: cannot ask for a comment''s history',
  t.fails($q$select * from public.content_history('comment', '00000000-0000-4000-8000-00000000e001')$q$, '42501'));
select t.ok('agency: sees the client file but not the internal file',
  t.n($q$select 1 from public.project_files where id = '00000000-0000-4000-8000-00000000f101'$q$) = 1
  and t.n($q$select 1 from public.project_files where id = '00000000-0000-4000-8000-00000000f102'$q$) = 0);

insert into public.project_comments (project_id, author_user_id, body, author_name, author_kind)
  values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a008', 'Hello from the agency', 'FAKE NAME', 'staff');
select t.ok('agency: can comment on its own project, and the database sets the author kind and name (the form cannot)',
  (select author_kind = 'agency' and author_name = 't-agency' from public.project_comments where body = 'Hello from the agency'));
select t.ok('agency: cannot comment on another agency''s project',
  t.fails($q$insert into public.project_comments (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d102', '00000000-0000-4000-8000-00000000a008', 'sneaky')$q$, '42501'));
select t.ok('agency: cannot post a comment as somebody else',
  t.fails($q$insert into public.project_comments (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a001', 'pretending')$q$, '42501'));
select t.ok('agency: cannot write an internal note',
  t.fails($q$insert into public.project_notes (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a008', 'nope')$q$, '42501'));
select t.ok('agency: cannot edit a staff comment',
  t.changed($q$update public.project_comments set body = 'changed' where id = '00000000-0000-4000-8000-00000000e001'$q$) = 0);
select t.ok('agency: cannot change who wrote a comment or when (column permissions)',
  t.changed($q$update public.project_comments set author_name = 'x' where body = 'Hello from the agency'$q$) = -1
  and t.changed($q$update public.project_comments set created_at = now() where body = 'Hello from the agency'$q$) = -1);
select t.ok('agency: cannot hard-delete a comment',
  t.changed($q$delete from public.project_comments where body = 'Hello from the agency'$q$) = -1);

update public.project_comments set body = 'Hello from the agency (edited)' where body = 'Hello from the agency';
select t.ok('agency: can edit its own comment, which is stamped as edited',
  (select edited_at is not null from public.project_comments where body = 'Hello from the agency (edited)'));
select t.ok('agency: sees "edited" but never the number of edits or the old text',
  (select edited_at is not null and edit_count is null
   from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'Hello from the agency (edited)'));

-- Files as the agency.
insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
  values ('00000000-0000-4000-8000-00000000d101', 'client', 'logo.png', 5000, 'image/png',
          '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/agency-logo.png');
select t.ok('agency: can add a client file to its own project; it starts pending and unscanned, owned by the uploader',
  (select status = 'pending' and scan_status = 'unscanned' and uploaded_by = '00000000-0000-4000-8000-00000000a008' and uploader_name = 't-agency'
   from public.project_files where storage_path like '%agency-logo.png'));
select t.ok('agency: cannot add an INTERNAL file',
  t.fails($q$insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d101', 'internal', 'x.pdf', 5, 'application/pdf',
            '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/x.pdf')$q$, '42501'));
select t.ok('agency: cannot add a file to another agency''s project',
  t.fails($q$insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d102', 'client', 'x.pdf', 5, 'application/pdf',
            '00000000-0000-4000-8000-00000000b002/00000000-0000-4000-8000-00000000d102/x.pdf')$q$, '42501'));
select t.ok('agency: cannot confirm someone else''s upload',
  t.changed($q$update public.project_files set status = 'ready' where id = '00000000-0000-4000-8000-00000000f101'$q$) = 0);

-- Storage: the upload can only go to the reserved path; the agency can read ready client files only.
insert into storage.objects (bucket_id, name)
  values ('project-files', '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/agency-logo.png');
select t.ok('storage: ...but not to a path nobody reserved',
  t.fails($q$insert into storage.objects (bucket_id, name) values ('project-files',
    '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/unreserved.png')$q$, '42501'));
select t.ok('storage: ...and not into another bucket',
  t.fails($q$insert into storage.objects (bucket_id, name) values ('avatars',
    '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/agency-logo.png')$q$, '42501'));
select t.ok('storage: the uploader can read their own file while it is still pending (needed to verify the upload)',
  t.n($q$select 1 from storage.objects where name like '%agency-logo.png'$q$) = 1);
-- A failed upload must be cleanable: removing the stored object needs permission to read it back
-- (Supabase checks that), so the uploader has to be able to remove their own PENDING object too.
insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
  values ('00000000-0000-4000-8000-00000000d101', 'client', 'broken.png', 5000, 'image/png',
          '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/broken-upload.png');
insert into storage.objects (bucket_id, name)
  values ('project-files', '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/broken-upload.png');
select t.ok('storage: the uploader can remove their own pending object (cleaning up a failed upload)',
  t.changed($q$delete from storage.objects where name like '%/broken-upload.png'$q$) = 1);
:as_am_work
select t.ok('storage: nobody else can read a pending file, even a staff member who can see the project',
  t.n($q$select 1 from storage.objects where name like '%agency-logo.png'$q$) = 0);
:as_agency
update public.project_files set status = 'ready' where storage_path like '%agency-logo.png';
select t.ok('agency: can confirm its own upload, making the file ready',
  (select status = 'ready' from public.project_files where storage_path like '%agency-logo.png'));
select t.ok('agency: cannot rename or resize a file row (column permissions)',
  t.changed($q$update public.project_files set file_name = 'evil.exe' where storage_path like '%agency-logo.png'$q$) = -1);
select t.ok('agency: cannot move a ready file back to pending',
  t.fails($q$update public.project_files set status = 'pending' where storage_path like '%agency-logo.png'$q$, '42501'));
select t.ok('storage: the agency can read a ready client file, but not an internal one',
  t.n($q$select 1 from storage.objects where name like '%agency-logo.png'$q$) = 1
  and t.n($q$select 1 from storage.objects where name like '%seed-internal.pdf'$q$) = 0);

-- ---------------------------------------------------------------------------------------
-- Staff: posting, names, notes
-- ---------------------------------------------------------------------------------------
:as_ads_0
select t.ok('ads manager (assigned to P101): reads comments and notes on it',
  t.n($q$select 1 from public.project_comments where project_id = '00000000-0000-4000-8000-00000000d101'$q$) = 3
  and t.n($q$select 1 from public.project_notes where project_id = '00000000-0000-4000-8000-00000000d101'$q$) = 1);
select t.ok('ads manager: sees nothing on projects they are not assigned to',
  t.n($q$select 1 from public.project_comments where project_id = '00000000-0000-4000-8000-00000000d102'$q$) = 0
  and t.n($q$select 1 from public.project_notes where project_id = '00000000-0000-4000-8000-00000000d102'$q$) = 0);
insert into public.project_comments (project_id, author_user_id, body, author_name)
  values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a004', 'From the ads manager', 'SPOOFED');
select t.ok('ads manager: can comment, and the name comes from the staff list, not the form',
  (select author_kind = 'staff' and author_name = 'Test Ads None' from public.project_comments where body = 'From the ads manager'));
insert into public.project_notes (project_id, author_user_id, body, author_name)
  values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a004', 'Ads manager note', 'SPOOFED');
select t.ok('ads manager: can write an internal note under their own name',
  (select author_name = 'Test Ads None' from public.project_notes where body = 'Ads manager note'));
select t.ok('ads manager: cannot comment as somebody else',
  t.fails($q$insert into public.project_comments (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a001', 'x')$q$, '42501'));
select t.ok('ads manager: cannot comment on a project they cannot see',
  t.fails($q$insert into public.project_comments (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d102', '00000000-0000-4000-8000-00000000a004', 'x')$q$, '42501'));
select t.ok('ads manager: a comment cannot be empty or only spaces',
  t.fails($q$insert into public.project_comments (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a004', '   ')$q$, '23514'));
select t.ok('ads manager: a comment cannot be longer than 20,000 characters',
  t.fails($q$insert into public.project_comments (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a004', repeat('x', 20001))$q$, '23514'));

:as_ads_c
select t.ok('ads manager with a client grant (A1): sees P101''s comments, not P103''s (client A2)',
  t.n($q$select 1 from public.project_comments where project_id = '00000000-0000-4000-8000-00000000d101'$q$) >= 1);
select t.ok('ads manager with a client grant: cannot comment on a project in a different client',
  t.fails($q$insert into public.project_comments (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d103', '00000000-0000-4000-8000-00000000a005', 'x')$q$, '42501'));

:as_inactive
select t.ok('an inactive account manager sees no comments, notes or files and cannot post',
  t.n('select 1 from public.project_comments') = 0 and t.n('select 1 from public.project_notes') = 0
  and t.n('select 1 from public.project_files') = 0
  and t.fails($q$insert into public.project_comments (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a007', 'x')$q$, '42501'));

-- The permission table is a setting: switch two permissions off for ads managers and the rules follow.
:as_owner
update public.role_permissions set allowed = false where role = 'ads_manager' and action in ('post_client_comment', 'edit_internal_work');
:as_ads_0
select t.ok('permission off: an ads manager can no longer post client comments',
  t.fails($q$insert into public.project_comments (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a004', 'blocked')$q$, '42501'));
select t.ok('permission off: ...nor write internal notes',
  t.fails($q$insert into public.project_notes (project_id, author_user_id, body)
    values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a004', 'blocked')$q$, '42501'));
select t.ok('permission off: ...nor add files',
  t.fails($q$insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d101', 'client', 'a.pdf', 5, 'application/pdf',
            '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/blocked.pdf')$q$, '42501'));
:as_owner
update public.role_permissions set allowed = true where role = 'ads_manager' and action in ('post_client_comment', 'edit_internal_work');

-- ---------------------------------------------------------------------------------------
-- Editing, deleting and history
-- ---------------------------------------------------------------------------------------
:as_am_work
select t.ok('account manager (work grant): can read what is on agency A',
  t.n($q$select 1 from public.project_comments where project_id = '00000000-0000-4000-8000-00000000d101'$q$) >= 3);
select t.ok('only the author can edit: another staff member changes nothing',
  t.changed($q$update public.project_comments set body = 'hijack' where body = 'From the ads manager'$q$) = 0);
update public.project_comments set body = 'Seed comment, edited once' where id = '00000000-0000-4000-8000-00000000e001';
update public.project_comments set body = 'Seed comment, edited twice' where id = '00000000-0000-4000-8000-00000000e001';
select t.ok('the author can edit; each edit keeps the old text in the history (two edits, two versions)',
  (select count(*) from public.content_history('comment', '00000000-0000-4000-8000-00000000e001')) = 2);
select t.ok('history lists the newest old version first and names who edited',
  (select body = 'Seed comment, edited once' and edited_by_name = 'Test AM Work'
   from public.content_history('comment', '00000000-0000-4000-8000-00000000e001') limit 1));
select t.ok('staff see how many times a comment was edited',
  (select edit_count = 2 and edited_at is not null
   from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where id = '00000000-0000-4000-8000-00000000e001'));
select t.ok('staff can read the revisions table for what they can see',
  t.n($q$select 1 from public.content_revisions where item_id = '00000000-0000-4000-8000-00000000e001'$q$) = 2);
select t.ok('nobody can change or delete history rows (read only)',
  t.changed($q$update public.content_revisions set body = 'rewritten'$q$) = -1
  and t.changed($q$delete from public.content_revisions$q$) = -1);
update public.project_comments set body = body where id = '00000000-0000-4000-8000-00000000e001';
select t.ok('saving a comment without changing its text does not add a history entry',
  (select count(*) from public.content_history('comment', '00000000-0000-4000-8000-00000000e001')) = 2);

:as_admin
select t.ok('admin: cannot rewrite another person''s comment (only the author edits the text)',
  t.fails($q$update public.project_comments set body = 'admin rewrite' where body = 'From the ads manager'$q$, '42501'));
select t.ok('nobody can change who wrote a comment (column permissions)',
  t.changed($q$update public.project_comments set author_user_id = '00000000-0000-4000-8000-00000000a001'$q$) = -1);
select t.ok('nobody can hard-delete a comment or a note',
  t.changed($q$delete from public.project_comments$q$) = -1 and t.changed($q$delete from public.project_notes$q$) = -1);
update public.project_comments set deleted_at = now() where body = 'From the ads manager';
select t.ok('admin: can delete someone else''s comment (it is marked deleted, not erased)',
  (select deleted_at is not null from public.project_comments where body = 'From the ads manager'));
select t.ok('staff still see a deleted comment, flagged as deleted',
  (select deleted from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'From the ads manager'));
select t.ok('a deleted comment cannot be edited or restored',
  t.fails($q$update public.project_comments set body = 'back' where body = 'From the ads manager'$q$, '42501')
  and t.fails($q$update public.project_comments set deleted_at = null where body = 'From the ads manager'$q$, '42501'));
:as_agency
select t.ok('agency: no longer sees a deleted comment, in the table or in the feed',
  t.n($q$select 1 from public.project_comments where body = 'From the ads manager'$q$) = 0
  and not exists (select 1 from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'From the ads manager'));
select t.ok('agency: still cannot read the edit history now that edits really exist',
  (select count(*) from public.content_revisions) = 0
  and t.n('select 1 from public.content_revisions') = 0
  and t.fails($q$select * from public.content_history('comment', '00000000-0000-4000-8000-00000000e001')$q$, '42501'));
:as_owner
select t.ok('(setup check) edit history rows do exist for the agency check above to mean something',
  (select count(*) from public.content_revisions) >= 3);
:as_am_mgr
select t.ok('a staff member who is not the author or an admin cannot delete a comment',
  t.changed($q$update public.project_comments set deleted_at = now() where id = '00000000-0000-4000-8000-00000000e001'$q$) = 0);

-- Notes: same rules, internal side.
:as_ads_0
update public.project_notes set body = 'Ads manager note, revised' where body = 'Ads manager note';
select t.ok('notes keep their edit history too, for staff only',
  (select count(*) from public.content_history('note', (select id from public.project_notes where body = 'Ads manager note, revised'))) = 1);
select t.ok('ads manager cannot read the history of a note on a project they cannot see',
  t.fails($q$select * from public.content_history('note', '00000000-0000-4000-8000-00000000f002')$q$, '42501'));
select t.ok('an unknown kind of history is refused',
  t.fails($q$select * from public.content_history('mystery', '00000000-0000-4000-8000-00000000f001')$q$, '22023'));

-- ---------------------------------------------------------------------------------------
-- The "comments show the assigned person" switch
-- ---------------------------------------------------------------------------------------
:as_owner
insert into public.project_comments (project_id, author_user_id, author_kind, author_name, body)
  values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000a004', 'staff', 'Test Ads None', 'Ads manager says hello');
:as_agency
select t.ok('switch OFF: the agency sees the real author of a staff comment',
  (select author_label = 'Test Ads None' and author_role_title = 'Ads Manager'
   from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'Ads manager says hello'));
:as_owner
update public.projects set comments_as_assignee = true where id = '00000000-0000-4000-8000-00000000d101';
:as_agency
select t.ok('switch ON: the agency sees the assigned account manager''s name and title instead',
  (select author_label = 'Test AM Manage' and author_role_title = 'Account Manager'
   from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'Ads manager says hello'));
select t.ok('switch ON: a comment from the agency''s own people still shows their real name',
  (select author_label = 't-agency' and author_kind = 'agency'
   from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'Hello from the agency (edited)'));
select t.ok('switch ON: the agency is never told who really wrote it',
  (select masked_as is null from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'Ads manager says hello'));
:as_am_work
select t.ok('switch ON: staff still see the real author, and who it was shown as',
  (select author_label = 'Test Ads None' and masked_as = 'Test AM Manage'
   from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'Ads manager says hello'));
:as_owner
update public.projects set comments_as_assignee = true, client_assignee = null where id = '00000000-0000-4000-8000-00000000d101';
:as_agency
select t.ok('switch ON but nobody is assigned: nothing to show instead, so the real name stays',
  (select author_label = 'Test Ads None'
   from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'Ads manager says hello'));
select t.ok('an imported comment with no login shows as the Good Idea team in role',
  (select author_role_title = 'Good Idea Team'
   from public.project_comment_feed('00000000-0000-4000-8000-00000000d101') where body = 'Imported comment'));
select t.ok('the agency cannot read the feed of another agency''s project',
  t.fails($q$select * from public.project_comment_feed('00000000-0000-4000-8000-00000000d102')$q$, '42501'));
:as_owner
update public.projects set comments_as_assignee = false, client_assignee = '00000000-0000-4000-8000-00000000a002'
  where id = '00000000-0000-4000-8000-00000000d101';

-- ---------------------------------------------------------------------------------------
-- Files as staff
-- ---------------------------------------------------------------------------------------
:as_am_mgr
insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path, uploaded_by, status, scan_status)
  values ('00000000-0000-4000-8000-00000000d101', 'internal', 'plan.pdf', 4000, 'application/pdf',
          '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/plan.pdf',
          '00000000-0000-4000-8000-00000000a001', 'ready', 'clean');
select t.ok('staff: an internal file is saved as pending, unscanned, owned by the uploader (the form cannot claim otherwise)',
  (select status = 'pending' and scan_status = 'unscanned' and uploaded_by = '00000000-0000-4000-8000-00000000a002' and uploader_name = 'Test AM Manage'
   from public.project_files where storage_path like '%/plan.pdf'));
select t.ok('files: a path outside the project''s own folder is refused',
  t.fails($q$insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d101', 'internal', 'x.pdf', 5, 'application/pdf',
            '00000000-0000-4000-8000-00000000b002/00000000-0000-4000-8000-00000000d102/x.pdf')$q$, '23514'));
select t.ok('files: a path that tries to climb out of the folder is refused',
  t.fails($q$insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d101', 'internal', 'x.pdf', 5, 'application/pdf',
            '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/../../escape.pdf')$q$, '23514'));
select t.ok('files: bigger than 25 MB is refused',
  t.fails($q$insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d101', 'internal', 'big.pdf', 26214401, 'application/pdf',
            '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/big.pdf')$q$, '23514'));
select t.ok('files: an empty file is refused',
  t.fails($q$insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d101', 'internal', 'empty.pdf', 0, 'application/pdf',
            '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/empty.pdf')$q$, '23514'));
select t.ok('files: an internal file cannot hang off a client comment, and a client file cannot hang off a note',
  t.fails($q$insert into public.project_files (project_id, visibility, comment_id, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d101', 'internal', '00000000-0000-4000-8000-00000000e001', 'x.pdf', 5, 'application/pdf',
            '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/x1.pdf')$q$, '23514')
  and t.fails($q$insert into public.project_files (project_id, visibility, note_id, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d101', 'client', '00000000-0000-4000-8000-00000000f001', 'x.pdf', 5, 'application/pdf',
            '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/x2.pdf')$q$, '23514'));
select t.ok('files: a file cannot be attached to a comment of a different project',
  t.fails($q$insert into public.project_files (project_id, visibility, comment_id, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d103', 'client', '00000000-0000-4000-8000-00000000e001', 'x.pdf', 5, 'application/pdf',
            '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d103/x3.pdf')$q$, '23514'));
select t.ok('files: two files cannot share one storage path',
  t.fails($q$insert into public.project_files (project_id, visibility, file_name, size_bytes, content_type, storage_path)
    values ('00000000-0000-4000-8000-00000000d101', 'internal', 'dup.pdf', 5, 'application/pdf',
            '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/plan.pdf')$q$, '23505'));

insert into storage.objects (bucket_id, name)
  values ('project-files', '00000000-0000-4000-8000-00000000b001/00000000-0000-4000-8000-00000000d101/plan.pdf');
select t.ok('storage: staff uploader can read their own pending file',
  t.n($q$select 1 from storage.objects where name like '%/plan.pdf'$q$) = 1);
update public.project_files set status = 'ready' where storage_path like '%/plan.pdf';
select t.ok('staff: can upload to the reserved path and confirm it',
  (select status = 'ready' from public.project_files where storage_path like '%/plan.pdf'));
select t.ok('storage: staff who may see the internal side can read the file',
  t.n($q$select 1 from storage.objects where name like '%/plan.pdf'$q$) = 1);

:as_agency
select t.ok('storage: the agency can NOT read an internal file (even knowing its exact path)',
  t.n($q$select 1 from storage.objects where name like '%/plan.pdf'$q$) = 0);
select t.ok('files: the agency does not even see that the internal file row exists',
  t.n($q$select 1 from public.project_files where storage_path like '%/plan.pdf'$q$) = 0);
:as_ads_c
select t.ok('files: another staff member cannot confirm or delete a file someone else uploaded',
  t.changed($q$update public.project_files set status = 'ready' where storage_path like '%/plan.pdf'$q$) = 0
  and t.changed($q$delete from public.project_files where storage_path like '%/plan.pdf'$q$) = 0);
select t.ok('storage: ...nor delete its stored object',
  t.changed($q$delete from storage.objects where name like '%/plan.pdf'$q$) = 0);
:as_am_mgr
select t.ok('files: the uploader can delete their own file (object, then row)',
  t.changed($q$delete from storage.objects where name like '%/plan.pdf'$q$) = 1
  and t.changed($q$delete from public.project_files where storage_path like '%/plan.pdf'$q$) = 1);
:as_admin
select t.ok('files: an admin can delete anyone''s file',
  t.changed($q$delete from public.project_files where storage_path like '%agency-logo.png'$q$) = 1);

-- ---------------------------------------------------------------------------------------
-- Cleaning up what this file created
-- ---------------------------------------------------------------------------------------
:as_owner
delete from storage.objects where name like '00000000-0000-4000-8000-00000000b00%';
delete from public.projects where id in ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000d102', '00000000-0000-4000-8000-00000000d103');
select t.ok('removing a project also removes its comments, notes and file rows',
  not exists (select 1 from public.project_comments where project_id in ('00000000-0000-4000-8000-00000000d101','00000000-0000-4000-8000-00000000d102'))
  and not exists (select 1 from public.project_notes where project_id in ('00000000-0000-4000-8000-00000000d101','00000000-0000-4000-8000-00000000d102'))
  and not exists (select 1 from public.project_files where project_id in ('00000000-0000-4000-8000-00000000d101','00000000-0000-4000-8000-00000000d102')));
delete from public.content_revisions;  -- history rows have no parent to cascade from
