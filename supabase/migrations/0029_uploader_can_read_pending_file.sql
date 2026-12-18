-- 0029_uploader_can_read_pending_file.sql
--
-- Fix for 0028. An upload is checked after it lands ("is the file really there, and the right size?")
-- BEFORE it is marked ready. That check runs as the uploader, but the storage read rule only let
-- people read files already marked ready, so the uploader could not see their own just-uploaded file
-- and every upload was rejected as incomplete. The uploader may now also read their own PENDING file.
-- Nobody else can read a pending file, and ready files stay governed by the project_files rules.
--
-- Changes one policy only. Rollback: restore the 0028 version of project_files_storage_read.

drop policy if exists project_files_storage_read on storage.objects;

create policy project_files_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.project_files f
      where f.storage_path = name
        and (f.status = 'ready' or f.uploaded_by = auth.uid())
    )
  );
