-- The form builder: the questions agencies answer when they buy or request a service.
--
-- A form is edited as a draft. Publishing copies the draft into form_versions and points the chosen
-- services at it. Agencies only ever get a published version, read by the server; until a service has
-- one, the platform keeps showing the questions built into the code.
--
-- Super Admins only. Agencies and other staff have no access to these tables at all.

create table public.form_definitions (
  id uuid primary key default gen_random_uuid(),
  name text not null default '' check (char_length(name) <= 200),
  draft_blocks jsonb not null default '[]'::jsonb
    check (jsonb_typeof(draft_blocks) = 'array' and octet_length(draft_blocks::text) <= 200000),
  draft_services text[] not null default '{}' check (cardinality(draft_services) <= 100),
  published_version integer,
  has_changes boolean not null default true,
  -- Started from the questions built into the code (agencies already see those).
  from_builtin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create table public.form_versions (
  form_id uuid not null references public.form_definitions (id) on delete cascade,
  version integer not null check (version > 0),
  name text not null,
  blocks jsonb not null check (jsonb_typeof(blocks) = 'array'),
  published_at timestamptz not null default now(),
  published_by uuid references auth.users (id) on delete set null,
  primary key (form_id, version)
);

-- Which published form each service shows. One form per service.
create table public.form_services (
  service_key text primary key check (char_length(service_key) between 1 and 80),
  form_id uuid not null references public.form_definitions (id) on delete cascade
);

alter table public.form_definitions enable row level security;
alter table public.form_versions enable row level security;
alter table public.form_services enable row level security;

revoke all on public.form_definitions, public.form_versions, public.form_services from public, anon, authenticated;
grant select, insert, update on public.form_definitions to authenticated;
grant select, insert on public.form_versions to authenticated;
grant select, insert, update, delete on public.form_services to authenticated;
grant all on public.form_definitions, public.form_versions, public.form_services to service_role;

create policy "super admins manage forms" on public.form_definitions for all to authenticated
  using (public.app_is_admin()) with check (public.app_is_admin());
create policy "super admins manage form versions" on public.form_versions for all to authenticated
  using (public.app_is_admin()) with check (public.app_is_admin());
create policy "super admins manage form services" on public.form_services for all to authenticated
  using (public.app_is_admin()) with check (public.app_is_admin());

-- Publish a form in one step, so agencies never see half of a change. Runs as the caller, so the
-- policies above still apply.
create function public.team_publish_form(p_form uuid)
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  f public.form_definitions;
  v integer;
begin
  if not public.app_is_admin() then
    raise exception 'only a Super Admin can publish forms' using errcode = '42501';
  end if;
  select * into f from public.form_definitions where id = p_form for update;
  if not found then
    raise exception 'form not found' using errcode = 'P0002';
  end if;

  v := coalesce(f.published_version, 0) + 1;
  insert into public.form_versions (form_id, version, name, blocks, published_by)
  values (f.id, v, f.name, f.draft_blocks, auth.uid());

  -- A service that another form is showing today moves here, and leaves that form's list. Another
  -- form's unpublished choice is left alone.
  update public.form_definitions o
     set draft_services = array(
           select s from unnest(o.draft_services) as s
            where s not in (select fs.service_key from public.form_services fs
                             where fs.form_id = o.id and fs.service_key = any (f.draft_services)))
   where o.id in (select fs.form_id from public.form_services fs
                   where fs.service_key = any (f.draft_services) and fs.form_id <> f.id);

  delete from public.form_services where form_id = f.id;
  insert into public.form_services (service_key, form_id)
  select distinct k, f.id from unnest(f.draft_services) as k
  on conflict (service_key) do update set form_id = excluded.form_id;

  update public.form_definitions
     set published_version = v, has_changes = false, updated_at = now(), updated_by = auth.uid()
   where id = f.id;
  return v;
end
$$;

revoke all on function public.team_publish_form(uuid) from public, anon;
grant execute on function public.team_publish_form(uuid) to authenticated, service_role;
