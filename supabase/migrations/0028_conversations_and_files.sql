-- 0028_conversations_and_files.sql
--
-- Team workspace, build step 3: client comments, internal notes, edit history and files.
-- See docs/projects/clickup-replacement/data-model-design.md (sections 3, 6, 9).
--
-- ADDITIVE ONLY: new tables, functions, one private storage bucket and its rules. No existing
-- table, policy or function changes. Depends on 0026 (staff, roles) and 0027 (projects).
--
-- THE WALL, again. Conversations are kept in two separate tables so a row rule can keep them apart:
--   project_comments  client-visible. The agency that owns the project and staff with access can read.
--   project_notes     internal only. Staff only. There is NO agency policy, so an agency can never read it.
-- Files carry a `visibility` (client or internal) with the same rule.
--
-- Who the agency SEES as the author can differ from who really wrote a comment (the per-project
-- "comments show the assigned person" switch from 0027). The real author is always stored and
-- shown to staff; only the read function below changes the name an agency gets.
--
-- Edit history: every edit of a comment or note first copies the old text into content_revisions,
-- an append-only table only staff can read. Agencies only ever see that a comment was "edited" (D7).
-- Comments and notes are never hard-deleted by people: "delete" sets deleted_at, the text stays
-- (staff can still see it, the agency cannot).
--
-- Files live in a PRIVATE storage bucket, 25 MB each, in folders <agency>/<project>/. A file row is
-- created first (status 'pending'); only then may the upload happen, and it can only go to the exact
-- path on that row. Reading goes through the same row rules, so a person can only fetch a file they
-- may see.
--
-- Server jobs (imports, webhooks) run with no signed-in user (auth.uid() is null); the guards below
-- let those through, because they run with the server's own key.
--
-- Rollback (nothing else depends on these yet):
--   drop policy if exists project_files_storage_read on storage.objects;
--   drop policy if exists project_files_storage_upload on storage.objects;
--   drop policy if exists project_files_storage_remove on storage.objects;
--   delete from storage.buckets where id = 'project-files';   -- only after emptying it
--   drop function if exists public.content_history(text, uuid), public.project_note_feed(uuid),
--     public.project_comment_feed(uuid), public.app_can_see_project(uuid),
--     public.app_agency_member_of_project(uuid);
--   drop table if exists public.project_files, public.content_revisions, public.project_notes,
--     public.project_comments;
--   drop function if exists public.project_files_guard(), public.project_notes_guard(),
--     public.project_comments_guard();

-- ---------------------------------------------------------------------------------------
-- 1. Helpers: can this signed-in person see this project?
-- ---------------------------------------------------------------------------------------
create function public.app_agency_member_of_project(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.projects p
    join public.agency_users au on au.agency_id = p.agency_id
    where p.id = p_project and au.user_id = auth.uid()
  )
$$;

create function public.app_can_see_project(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.app_staff_sees_project(p_project) or public.app_agency_member_of_project(p_project)
$$;

-- ---------------------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------------------
create table public.project_comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  -- Who wrote it. Set by the database from the signed-in person, never trusted from the form.
  -- author_user_id can be empty for imported comments whose writer has no login here.
  author_user_id uuid references auth.users (id) on delete set null,
  author_kind text not null default 'staff' check (author_kind in ('staff', 'agency')),
  author_name text not null,            -- the name at the time of writing
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  deleted_at timestamptz,
  legacy_clickup_comment_id text unique -- for the ClickUp import
);
create index project_comments_project_idx on public.project_comments (project_id, created_at);

create table public.project_notes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  author_user_id uuid references auth.users (id) on delete set null,
  author_name text not null,
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  deleted_at timestamptz,
  legacy_clickup_comment_id text unique
);
create index project_notes_project_idx on public.project_notes (project_id, created_at);

-- Append-only: what a comment or note said BEFORE each edit.
create table public.content_revisions (
  id uuid primary key default gen_random_uuid(),
  item_kind text not null check (item_kind in ('comment', 'note')),
  item_id uuid not null,
  body text not null,
  edited_by uuid references auth.users (id) on delete set null,
  edited_at timestamptz not null default clock_timestamp()
);
create index content_revisions_item_idx on public.content_revisions (item_kind, item_id, edited_at);

create table public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  visibility text not null check (visibility in ('client', 'internal')),
  comment_id uuid references public.project_comments (id) on delete set null,
  note_id uuid references public.project_notes (id) on delete set null,
  file_name text not null check (char_length(file_name) between 1 and 255),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  content_type text not null check (char_length(content_type) between 3 and 127),
  storage_path text not null unique,
  uploaded_by uuid references auth.users (id) on delete set null,
  uploader_name text not null,
  uploaded_at timestamptz not null default clock_timestamp(),
  -- pending: the row exists, the upload has not been confirmed. ready: the file is there.
  status text not null default 'pending' check (status in ('pending', 'ready')),
  -- No malware scanner exists yet. 'unscanned' is the honest value until one is added.
  scan_status text not null default 'unscanned' check (scan_status in ('unscanned', 'clean', 'infected')),
  check (not (comment_id is not null and note_id is not null)),
  check (visibility = 'client' or comment_id is null),
  check (visibility = 'internal' or note_id is null)
);
create index project_files_project_idx on public.project_files (project_id, uploaded_at);

-- ---------------------------------------------------------------------------------------
-- 3. Guards. They fix who wrote something and what may change, whatever the form says.
-- ---------------------------------------------------------------------------------------
create function public.project_comments_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_staff public.staff%rowtype;
  v_name text;
begin
  if tg_op = 'INSERT' then
    if v_uid is null then
      return new; -- a server job (import) sets the author itself
    end if;
    if new.author_user_id is distinct from v_uid then
      raise exception 'Comments can only be posted as yourself.' using errcode = '42501';
    end if;
    select * into v_staff from public.staff where user_id = v_uid and active;
    if found then
      new.author_kind := 'staff';
      new.author_name := v_staff.display_name;
    elsif public.app_agency_member_of_project(new.project_id) then
      select coalesce(nullif(btrim(u.raw_user_meta_data ->> 'name'), ''), split_part(u.email, '@', 1), 'Agency user')
        into v_name from auth.users u where u.id = v_uid;
      new.author_kind := 'agency';
      new.author_name := coalesce(v_name, 'Agency user');
    else
      raise exception 'You cannot comment on this project.' using errcode = '42501';
    end if;
    new.created_at := clock_timestamp();
    new.edited_at := null;
    new.deleted_at := null;
    new.legacy_clickup_comment_id := null;
    return new;
  end if;

  -- UPDATE
  if v_uid is null then
    return new;
  end if;
  if new.project_id is distinct from old.project_id
     or new.author_user_id is distinct from old.author_user_id
     or new.author_kind is distinct from old.author_kind
     or new.author_name is distinct from old.author_name
     or new.created_at is distinct from old.created_at
     or new.legacy_clickup_comment_id is distinct from old.legacy_clickup_comment_id
     or new.edited_at is distinct from old.edited_at then
    raise exception 'Only the text of a comment can be changed.' using errcode = '42501';
  end if;

  if new.body is distinct from old.body then
    if old.deleted_at is not null then
      raise exception 'A deleted comment cannot be edited.' using errcode = '42501';
    end if;
    if v_uid is distinct from old.author_user_id then
      raise exception 'Only the author can edit a comment.' using errcode = '42501';
    end if;
    insert into public.content_revisions (item_kind, item_id, body, edited_by)
      values ('comment', old.id, old.body, v_uid);
    new.edited_at := clock_timestamp();
  end if;

  if new.deleted_at is distinct from old.deleted_at then
    if old.deleted_at is not null or new.deleted_at is null then
      raise exception 'A deleted comment cannot be restored.' using errcode = '42501';
    end if;
    if v_uid is distinct from old.author_user_id and not public.app_is_admin() then
      raise exception 'Only the author or an admin can delete a comment.' using errcode = '42501';
    end if;
    new.deleted_at := clock_timestamp();
  end if;
  return new;
end $$;

create trigger project_comments_guard
before insert or update on public.project_comments
for each row execute function public.project_comments_guard();

create function public.project_notes_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_staff public.staff%rowtype;
begin
  if tg_op = 'INSERT' then
    if v_uid is null then
      return new;
    end if;
    if new.author_user_id is distinct from v_uid then
      raise exception 'Notes can only be posted as yourself.' using errcode = '42501';
    end if;
    select * into v_staff from public.staff where user_id = v_uid and active;
    if not found then
      raise exception 'Only team members can write internal notes.' using errcode = '42501';
    end if;
    new.author_name := v_staff.display_name;
    new.created_at := clock_timestamp();
    new.edited_at := null;
    new.deleted_at := null;
    new.legacy_clickup_comment_id := null;
    return new;
  end if;

  if v_uid is null then
    return new;
  end if;
  if new.project_id is distinct from old.project_id
     or new.author_user_id is distinct from old.author_user_id
     or new.author_name is distinct from old.author_name
     or new.created_at is distinct from old.created_at
     or new.legacy_clickup_comment_id is distinct from old.legacy_clickup_comment_id
     or new.edited_at is distinct from old.edited_at then
    raise exception 'Only the text of a note can be changed.' using errcode = '42501';
  end if;

  if new.body is distinct from old.body then
    if old.deleted_at is not null then
      raise exception 'A deleted note cannot be edited.' using errcode = '42501';
    end if;
    if v_uid is distinct from old.author_user_id then
      raise exception 'Only the author can edit a note.' using errcode = '42501';
    end if;
    insert into public.content_revisions (item_kind, item_id, body, edited_by)
      values ('note', old.id, old.body, v_uid);
    new.edited_at := clock_timestamp();
  end if;

  if new.deleted_at is distinct from old.deleted_at then
    if old.deleted_at is not null or new.deleted_at is null then
      raise exception 'A deleted note cannot be restored.' using errcode = '42501';
    end if;
    if v_uid is distinct from old.author_user_id and not public.app_is_admin() then
      raise exception 'Only the author or an admin can delete a note.' using errcode = '42501';
    end if;
    new.deleted_at := clock_timestamp();
  end if;
  return new;
end $$;

create trigger project_notes_guard
before insert or update on public.project_notes
for each row execute function public.project_notes_guard();

create function public.project_files_guard()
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
  select p.agency_id into v_agency from public.projects p where p.id = new.project_id;
  if v_agency is null then
    raise exception 'That project does not exist.' using errcode = '23503';
  end if;

  if tg_op = 'INSERT' then
    -- A file must belong to a comment or note of the SAME project, and sit in that project's folder.
    if new.comment_id is not null
       and not exists (select 1 from public.project_comments c where c.id = new.comment_id and c.project_id = new.project_id) then
      raise exception 'That comment belongs to a different project.' using errcode = '23514';
    end if;
    if new.note_id is not null
       and not exists (select 1 from public.project_notes n where n.id = new.note_id and n.project_id = new.project_id) then
      raise exception 'That note belongs to a different project.' using errcode = '23514';
    end if;
    if new.storage_path not like v_agency::text || '/' || new.project_id::text || '/%'
       or new.storage_path like '%..%' then
      raise exception 'A file must be stored in its own project folder.' using errcode = '23514';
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
    return new;
  end if;

  -- UPDATE: the only change a person may make is confirming their own upload.
  if v_uid is null then
    return new;
  end if;
  if new.project_id is distinct from old.project_id
     or new.visibility is distinct from old.visibility
     or new.comment_id is distinct from old.comment_id
     or new.note_id is distinct from old.note_id
     or new.file_name is distinct from old.file_name
     or new.size_bytes is distinct from old.size_bytes
     or new.content_type is distinct from old.content_type
     or new.storage_path is distinct from old.storage_path
     or new.uploaded_by is distinct from old.uploaded_by
     or new.uploader_name is distinct from old.uploader_name
     or new.uploaded_at is distinct from old.uploaded_at
     or new.scan_status is distinct from old.scan_status then
    raise exception 'Only the upload status of a file can be changed.' using errcode = '42501';
  end if;
  if old.status = 'ready' and new.status <> 'ready' then
    raise exception 'A file that is ready cannot go back to pending.' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger project_files_guard
before insert or update on public.project_files
for each row execute function public.project_files_guard();

-- ---------------------------------------------------------------------------------------
-- 4. Row rules
-- ---------------------------------------------------------------------------------------
revoke all on public.project_comments, public.project_notes, public.content_revisions, public.project_files
  from public, anon, authenticated;

alter table public.project_comments enable row level security;
alter table public.project_notes enable row level security;
alter table public.content_revisions enable row level security;
alter table public.project_files enable row level security;

-- Comments: anyone who can see the project can read them (staff also see deleted ones; the agency does not).
grant select, insert on public.project_comments to authenticated;
grant update (body, deleted_at) on public.project_comments to authenticated;
create policy project_comments_read on public.project_comments for select to authenticated
  using (public.app_can_see_project(project_id)
         and (deleted_at is null or public.app_staff_sees_project(project_id)));
create policy project_comments_post on public.project_comments for insert to authenticated
  with check (
    author_user_id = auth.uid()
    and (
      (public.app_staff_sees_project(project_id) and public.app_staff_can('post_client_comment'))
      or public.app_agency_member_of_project(project_id)
    )
  );
create policy project_comments_change on public.project_comments for update to authenticated
  using (public.app_can_see_project(project_id) and (author_user_id = auth.uid() or public.app_is_admin()))
  with check (public.app_can_see_project(project_id) and (author_user_id = auth.uid() or public.app_is_admin()));

-- Notes: staff only, and only those who may see the internal side. No agency policy exists.
grant select, insert on public.project_notes to authenticated;
grant update (body, deleted_at) on public.project_notes to authenticated;
create policy project_notes_read on public.project_notes for select to authenticated
  using (public.app_staff_can('view_internal') and public.app_staff_sees_project(project_id));
create policy project_notes_post on public.project_notes for insert to authenticated
  with check (author_user_id = auth.uid()
              and public.app_staff_can('edit_internal_work') and public.app_staff_sees_project(project_id));
create policy project_notes_change on public.project_notes for update to authenticated
  using (public.app_staff_can('edit_internal_work') and public.app_staff_sees_project(project_id)
         and (author_user_id = auth.uid() or public.app_is_admin()))
  with check (public.app_staff_can('edit_internal_work') and public.app_staff_sees_project(project_id)
              and (author_user_id = auth.uid() or public.app_is_admin()));

-- Edit history: staff only, for items they may see. Nobody can write to it except the guards above.
grant select on public.content_revisions to authenticated;
create policy content_revisions_read on public.content_revisions for select to authenticated
  using (
    (item_kind = 'comment' and exists (
       select 1 from public.project_comments c
       where c.id = item_id and public.app_staff_sees_project(c.project_id)))
    or
    (item_kind = 'note' and public.app_staff_can('view_internal') and exists (
       select 1 from public.project_notes n
       where n.id = item_id and public.app_staff_sees_project(n.project_id)))
  );

-- Files.
grant select, insert, delete on public.project_files to authenticated;
grant update (status) on public.project_files to authenticated;
create policy project_files_read on public.project_files for select to authenticated
  using (
    (visibility = 'client' and public.app_can_see_project(project_id))
    or (visibility = 'internal' and public.app_staff_can('view_internal') and public.app_staff_sees_project(project_id))
  );
create policy project_files_add on public.project_files for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and (
      (visibility = 'client' and (
         (public.app_staff_sees_project(project_id) and public.app_staff_can('post_client_comment'))
         or public.app_agency_member_of_project(project_id)))
      or (visibility = 'internal' and public.app_staff_sees_project(project_id) and public.app_staff_can('edit_internal_work'))
    )
  );
create policy project_files_confirm on public.project_files for update to authenticated
  using (uploaded_by = auth.uid() or public.app_is_admin())
  with check (uploaded_by = auth.uid() or public.app_is_admin());
create policy project_files_remove on public.project_files for delete to authenticated
  using (
    (uploaded_by = auth.uid() or public.app_is_admin())
    and (
      (visibility = 'client' and public.app_can_see_project(project_id))
      or (visibility = 'internal' and public.app_staff_can('view_internal') and public.app_staff_sees_project(project_id))
    )
  );

-- ---------------------------------------------------------------------------------------
-- 5. Read functions. They give each viewer the right NAMES:
--    staff see the real author (and who it was shown as, if the switch is on);
--    an agency sees the assigned person's name on every staff comment while the switch is on.
-- ---------------------------------------------------------------------------------------
create function public.project_comment_feed(p_project uuid)
returns table (
  id uuid,
  author_kind text,
  author_label text,
  author_role_title text,
  masked_as text,
  body text,
  created_at timestamptz,
  edited_at timestamptz,
  edit_count integer,
  deleted boolean,
  is_mine boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff boolean;
  v_member boolean;
  v_flag boolean;
  v_assignee_name text;
  v_assignee_title text;
  v_masked boolean;
begin
  v_staff := public.app_staff_sees_project(p_project);
  v_member := public.app_agency_member_of_project(p_project);
  if not v_staff and not v_member then
    raise exception 'You cannot read comments on this project.' using errcode = '42501';
  end if;

  select p.comments_as_assignee, s.display_name,
         case s.role when 'ads_manager' then 'Ads Manager'
                     when 'account_manager' then 'Account Manager'
                     else 'Good Idea Team' end
    into v_flag, v_assignee_name, v_assignee_title
  from public.projects p
  left join public.staff s on s.user_id = p.client_assignee
  where p.id = p_project;
  v_masked := coalesce(v_flag, false) and v_assignee_name is not null;

  return query
  select c.id,
         c.author_kind,
         case when v_staff then c.author_name
              when c.author_kind = 'staff' and v_masked then v_assignee_name
              else c.author_name end,
         case when c.author_kind <> 'staff' then null
              when not v_staff and v_masked then v_assignee_title
              else coalesce((select case s2.role when 'ads_manager' then 'Ads Manager'
                                                 when 'account_manager' then 'Account Manager'
                                                 else 'Good Idea Team' end
                             from public.staff s2 where s2.user_id = c.author_user_id), 'Good Idea Team')
         end,
         case when v_staff and c.author_kind = 'staff' and v_masked then v_assignee_name end,
         c.body,
         c.created_at,
         c.edited_at,
         case when v_staff then (select count(*)::int from public.content_revisions r
                                 where r.item_kind = 'comment' and r.item_id = c.id) end,
         c.deleted_at is not null,
         c.author_user_id = auth.uid()
  from public.project_comments c
  where c.project_id = p_project and (v_staff or c.deleted_at is null)
  order by c.created_at, c.id;
end $$;

create function public.project_note_feed(p_project uuid)
returns table (
  id uuid,
  author_label text,
  author_role_title text,
  body text,
  created_at timestamptz,
  edited_at timestamptz,
  edit_count integer,
  deleted boolean,
  is_mine boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not (public.app_staff_can('view_internal') and public.app_staff_sees_project(p_project)) then
    raise exception 'You cannot read internal notes on this project.' using errcode = '42501';
  end if;
  return query
  select n.id,
         n.author_name,
         coalesce((select case s.role when 'ads_manager' then 'Ads Manager'
                                      when 'account_manager' then 'Account Manager'
                                      else 'Good Idea Team' end
                   from public.staff s where s.user_id = n.author_user_id), 'Good Idea Team'),
         n.body,
         n.created_at,
         n.edited_at,
         (select count(*)::int from public.content_revisions r where r.item_kind = 'note' and r.item_id = n.id),
         n.deleted_at is not null,
         n.author_user_id = auth.uid()
  from public.project_notes n
  where n.project_id = p_project
  order by n.created_at, n.id;
end $$;

-- Staff only: the earlier versions of one comment or note, newest first.
create function public.content_history(p_kind text, p_id uuid)
returns table (body text, edited_by_name text, edited_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_project uuid;
begin
  if p_kind = 'comment' then
    select c.project_id into v_project from public.project_comments c where c.id = p_id;
    if v_project is null or not public.app_staff_sees_project(v_project) then
      raise exception 'You cannot see the history of this comment.' using errcode = '42501';
    end if;
  elsif p_kind = 'note' then
    select n.project_id into v_project from public.project_notes n where n.id = p_id;
    if v_project is null
       or not (public.app_staff_can('view_internal') and public.app_staff_sees_project(v_project)) then
      raise exception 'You cannot see the history of this note.' using errcode = '42501';
    end if;
  else
    raise exception 'Unknown kind.' using errcode = '22023';
  end if;
  return query
  select r.body, coalesce(s.display_name, 'Someone'), r.edited_at
  from public.content_revisions r
  left join public.staff s on s.user_id = r.edited_by
  where r.item_kind = p_kind and r.item_id = p_id
  order by r.edited_at desc, r.id;
end $$;

revoke all on function
  public.app_agency_member_of_project(uuid), public.app_can_see_project(uuid),
  public.project_comment_feed(uuid), public.project_note_feed(uuid), public.content_history(text, uuid),
  public.project_comments_guard(), public.project_notes_guard(), public.project_files_guard()
  from public, anon;
grant execute on function
  public.app_agency_member_of_project(uuid), public.app_can_see_project(uuid),
  public.project_comment_feed(uuid), public.project_note_feed(uuid), public.content_history(text, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------------------
-- 6. Private file storage. No public access. The rules below defer to the project_files rows,
--    so a person can only upload to a path a row of theirs reserved, and only read files whose
--    row they are allowed to see.
-- ---------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'project-files', 'project-files', false, 26214400,
  array[
    'application/pdf',
    'image/png', 'image/jpeg', 'image/gif', 'image/webp',
    'text/plain', 'text/csv',
    'application/zip',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'video/mp4', 'video/quicktime'
  ]
)
on conflict (id) do nothing;

create policy project_files_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'project-files'
    and exists (select 1 from public.project_files f where f.storage_path = name and f.status = 'ready')
  );

create policy project_files_storage_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.project_files f
      where f.storage_path = name and f.status = 'pending' and f.uploaded_by = auth.uid()
    )
  );

create policy project_files_storage_remove on storage.objects for delete to authenticated
  using (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.project_files f
      where f.storage_path = name and (f.uploaded_by = auth.uid() or public.app_is_admin())
    )
  );
