-- Profile photos for team members and agency users. Read and written only by the server, which checks
-- who is asking; the files sit in a private bucket and are small JPEGs resized in the browser.
create table public.user_photos (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  name       text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.user_photos enable row level security; -- no policies on purpose

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 307200, array['image/jpeg'])
on conflict (id) do nothing;
