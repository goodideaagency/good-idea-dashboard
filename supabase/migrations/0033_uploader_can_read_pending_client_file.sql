-- 0033_uploader_can_read_pending_client_file.sql
--
-- Fix for 0032. Same mistake 0028 made and 0029 fixed for project files. An upload is checked after
-- it lands ("is the file really there, and the right size?") BEFORE it is marked ready. That check
-- runs as the uploader, but the client-file storage read rule only let people read files already
-- marked ready, so the uploader could not see their own just-uploaded file and every client-file
-- upload was rejected as incomplete. Found by trying a real upload on staging.
--
-- The uploader may now also read their own PENDING file, as long as they can still see that client.
-- Nobody else can read a pending file (not teammates, not admins), and ready files stay governed by
-- the same rules as before.
--
-- Changes one policy only. Rollback: restore the 0032 version of account_files_storage_read.

drop policy if exists account_files_storage_read on storage.objects;

create policy account_files_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.account_files f
      where f.storage_path = name
        and (f.status = 'ready' or f.uploaded_by = auth.uid())
        and public.app_can_see_account_files(f.account_id, f.agency_id))
  );
