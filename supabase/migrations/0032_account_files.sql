-- 0032: files that belong to a CLIENT (a brand kit, a logo pack, a contract), not to one project.
--
-- Until now these lived as attachments on the client's "Client Profile" task in ClickUp. They now
-- live in the same private storage bucket as project files, with their own table.
--
-- Who can do what:
--   * the agency's own logins can read and add files for their own clients, and remove a file they added
--   * team members who can see the client can read and add files, and remove a file they added
--   * an admin can remove any file
--   * nobody else can see anything
-- Nothing in here is public. Files are downloaded through short-lived links the server makes only for
-- people who pass these rules.
--
-- It only ADDS things (a table, a trigger, policies on the new table, and three extra rules on the
-- storage bucket that apply to paths belonging to this table). Production is unaffected until cutover.
--
-- Rollback:
--   drop policy if exists account_files_storage_read on storage.objects;
--   drop policy if exists account_files_storage_upload on storage.objects;
--   drop policy if exists account_files_storage_remove on storage.objects;
--   drop table if exists public.account_files;   -- empty the stored files first
--   drop function if exists public.account_files_guard();

create table public.account_files (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 255),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  content_type text not null check (char_length(content_type) between 3 and 127),
  storage_path text not null unique,
  uploaded_by uuid references auth.users (id) on delete set null,
  uploader_name text not null,
  uploaded_at timestamptz not null default clock_timestamp(),
  status text not null default 'pending' check (status in ('pending', 'ready')),
  scan_status text not null default 'unscanned' check (scan_status in ('unscanned', 'clean', 'infected')),
  legacy_clickup_attachment_id text
);
create index account_files_account_idx on public.account_files (account_id, uploaded_at);
create unique index account_files_legacy_uq on public.account_files (legacy_clickup_attachment_id)
  where legacy_clickup_attachment_id is not null;

-- ---------------------------------------------------------------------------------------
-- Guard: fixes who uploaded it and what may change, whatever the request says.
-- ---------------------------------------------------------------------------------------
create function public.account_files_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_agency uuid;
begin
  select a.agency_id into v_agency from public.accounts a where a.id = new.account_id;
  if v_agency is null or v_agency is distinct from new.agency_id then
    raise exception 'That client does not belong to that agency.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if new.storage_path not like v_agency::text || '/accounts/' || new.account_id::text || '/%'
       or new.storage_path like '%..%' then
      raise exception 'A file must be stored in its own client folder.' using errcode = '23514';
    end if;
    if v_uid is null then
      return new; -- a server job (import)
    end if;
    new.uploaded_by := v_uid;
    select coalesce(
             (select s.display_name from public.staff s where s.user_id = v_uid and s.active),
             (select coalesce(nullif(btrim(u.raw_user_meta_data ->> 'name'), ''), split_part(u.email, '@', 1))
                from auth.users u where u.id = v_uid),
             'Someone')
      into v_name;
    new.uploader_name := v_name;
    new.uploaded_at := clock_timestamp();
    new.status := 'pending';
    new.scan_status := 'unscanned';
    new.legacy_clickup_attachment_id := null;
    return new;
  end if;

  -- UPDATE: the only change a person may make is confirming their own upload.
  if v_uid is null then
    return new;
  end if;
  if new.agency_id is distinct from old.agency_id
     or new.account_id is distinct from old.account_id
     or new.file_name is distinct from old.file_name
     or new.size_bytes is distinct from old.size_bytes
     or new.content_type is distinct from old.content_type
     or new.storage_path is distinct from old.storage_path
     or new.uploaded_by is distinct from old.uploaded_by
     or new.uploader_name is distinct from old.uploader_name
     or new.uploaded_at is distinct from old.uploaded_at
     or new.scan_status is distinct from old.scan_status
     or new.legacy_clickup_attachment_id is distinct from old.legacy_clickup_attachment_id then
    raise exception 'Only the upload status of a file can be changed.' using errcode = '42501';
  end if;
  if old.status = 'ready' and new.status <> 'ready' then
    raise exception 'A file that is ready cannot go back to pending.' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger account_files_guard
before insert or update on public.account_files
for each row execute function public.account_files_guard();

-- ---------------------------------------------------------------------------------------
-- Row rules
-- ---------------------------------------------------------------------------------------
revoke all on public.account_files from public, anon, authenticated;
alter table public.account_files enable row level security;

create function public.app_can_see_account_files(p_account uuid, p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    exists (select 1 from public.agency_users au where au.user_id = auth.uid() and au.agency_id = p_agency)
    or public.app_staff_sees_account(p_account, p_agency),
    false)
$$;
revoke all on function public.app_can_see_account_files(uuid, uuid) from public, anon;
grant execute on function public.app_can_see_account_files(uuid, uuid) to authenticated;

grant select, insert, delete on public.account_files to authenticated;
grant update (status) on public.account_files to authenticated;

create policy account_files_read on public.account_files for select to authenticated
  using (public.app_can_see_account_files(account_id, agency_id));
create policy account_files_add on public.account_files for insert to authenticated
  with check (uploaded_by = auth.uid() and public.app_can_see_account_files(account_id, agency_id));
create policy account_files_confirm on public.account_files for update to authenticated
  using (uploaded_by = auth.uid() or public.app_is_admin())
  with check (uploaded_by = auth.uid() or public.app_is_admin());
create policy account_files_remove on public.account_files for delete to authenticated
  using ((uploaded_by = auth.uid() or public.app_is_admin())
         and public.app_can_see_account_files(account_id, agency_id));

-- ---------------------------------------------------------------------------------------
-- Private storage. Same bucket as project files; these rules cover only paths that belong to a row
-- of this table, so nothing about project files changes.
-- ---------------------------------------------------------------------------------------
create policy account_files_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.account_files f
      where f.storage_path = name and f.status = 'ready'
        and public.app_can_see_account_files(f.account_id, f.agency_id))
  );

create policy account_files_storage_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.account_files f
      where f.storage_path = name and f.status = 'pending' and f.uploaded_by = auth.uid())
  );

create policy account_files_storage_remove on storage.objects for delete to authenticated
  using (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.account_files f
      where f.storage_path = name and (f.uploaded_by = auth.uid() or public.app_is_admin())
        and public.app_can_see_account_files(f.account_id, f.agency_id))
  );
