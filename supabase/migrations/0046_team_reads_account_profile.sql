-- 0046: a team member who can open any of an account's projects can READ that account's profile.
--
-- The team project page gets an "Account" quick view: website, logo and the account's own files.
-- Migration 0032 only let someone with a grant on the account or agency see the files, so an ads
-- manager working on one project could not. This adds READ access for them and nothing else:
-- adding and removing files stays exactly as 0032 set it.
--
-- It only ADDS things (two functions and two select policies). Production is unaffected until cutover.
--
-- Rollback:
--   drop policy if exists account_files_team_read on public.account_files;
--   drop policy if exists account_files_storage_team_read on storage.objects;
--   drop function if exists public.team_account_profile(uuid);
--   drop function if exists public.app_staff_reads_account(uuid);

create function public.app_staff_reads_account(p_account uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    exists (select 1 from public.accounts a
            where a.id = p_account and public.app_staff_sees_account(a.id, a.agency_id))
    or exists (select 1 from public.projects p
               where p.account_id = p_account and public.app_staff_sees_project(p.id)),
    false)
$$;
revoke all on function public.app_staff_reads_account(uuid) from public, anon;
grant execute on function public.app_staff_reads_account(uuid) to authenticated;

create policy account_files_team_read on public.account_files for select to authenticated
  using (status = 'ready' and public.app_staff_reads_account(account_id));

create policy account_files_storage_team_read on storage.objects for select to authenticated
  using (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.account_files f
      where f.storage_path = name and f.status = 'ready'
        and public.app_staff_reads_account(f.account_id))
  );

-- Name, website and logo. Staff have no direct read of the accounts table (0026), so this is the door.
create function public.team_account_profile(p_account uuid)
returns table (name text, website text, logo_url text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select a.name::text, a.website::text, a.logo_url::text
  from public.accounts a
  where a.id = p_account and public.app_staff_reads_account(a.id)
$$;
revoke all on function public.team_account_profile(uuid) from public, anon;
grant execute on function public.team_account_profile(uuid) to authenticated;
