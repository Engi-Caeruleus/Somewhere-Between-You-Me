-- Somewhere Between You & Me: additive Supabase integration migration
-- This does not drop tables or delete rows.
-- It expects worlds(id,created_by), world_members(world_id,user_id), and world_id on content tables.

begin;

alter table public.worlds add column if not exists invite_code text;
create unique index if not exists worlds_invite_code_unique on public.worlds(invite_code) where invite_code is not null;

alter table public.photos
  add column if not exists created_by uuid references auth.users(id),
  add column if not exists storage_path text,
  add column if not exists caption text,
  add column if not exists created_at timestamptz not null default now();

alter table public.messages
  add column if not exists sender_name text,
  add column if not exists body text,
  add column if not exists created_at timestamptz not null default now();

alter table public.letters
  add column if not exists title text,
  add column if not exists body text,
  add column if not exists created_at timestamptz not null default now();

alter table public.bucket_items
  add column if not exists title text,
  add column if not exists is_done boolean not null default false,
  add column if not exists created_at timestamptz not null default now();

drop policy if exists "Members can view their world" on public.worlds;
create policy "Members or creator can view their world"
on public.worlds for select to authenticated
using (created_by = auth.uid() or is_world_member(id));

drop policy if exists "Members can manage photos" on public.photos;
create policy "World members can view photos" on public.photos for select to authenticated
using (is_world_member(world_id));
create policy "Members can add their own photos" on public.photos for insert to authenticated
with check (is_world_member(world_id) and created_by = auth.uid());
create policy "Members can delete their own photos" on public.photos for delete to authenticated
using (is_world_member(world_id) and created_by = auth.uid());

create unique index if not exists world_members_world_user_unique on public.world_members(world_id,user_id);

create or replace function public.join_world(p_invite_code text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare v_world_id uuid;
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  select id into v_world_id from public.worlds
  where upper(invite_code)=upper(trim(p_invite_code)) limit 1;
  if v_world_id is null then raise exception 'Invalid invite code.'; end if;
  insert into public.world_members(world_id,user_id) values(v_world_id,auth.uid())
  on conflict(world_id,user_id) do nothing;
  return v_world_id;
end; $$;
revoke all on function public.join_world(text) from public;
grant execute on function public.join_world(text) to authenticated;

drop policy if exists "World members can view scrapbook photos" on storage.objects;
drop policy if exists "Members can upload scrapbook photos" on storage.objects;
drop policy if exists "Users can delete their own scrapbook photos" on storage.objects;

create policy "World members can view scrapbook photos" on storage.objects for select to authenticated
using(bucket_id='our-memories' and public.is_world_member(((storage.foldername(name))[1])::uuid));
create policy "Members can upload scrapbook photos" on storage.objects for insert to authenticated
with check(bucket_id='our-memories' and (storage.foldername(name))[2]=auth.uid()::text
and public.is_world_member(((storage.foldername(name))[1])::uuid));
create policy "Users can delete their own scrapbook photos" on storage.objects for delete to authenticated
using(bucket_id='our-memories' and (storage.foldername(name))[2]=auth.uid()::text
and public.is_world_member(((storage.foldername(name))[1])::uuid));

do $$
declare t text;
begin
 foreach t in array array['photos','messages','letters','bucket_items'] loop
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
   execute format('alter publication supabase_realtime add table public.%I',t);
  end if;
 end loop;
end $$;

commit;

-- The browser code expects:
-- photos: id, world_id, created_by, storage_path, caption, created_at
-- messages: world_id, sender_id, sender_name, body, created_at
-- letters: world_id, created_by, title, body, created_at
-- bucket_items: id, world_id, created_by, title, is_done, created_at
-- world_members: world_id, user_id
-- If your existing table uses differently named columns, stop on the SQL error and share it;
-- do not repeatedly run modified SQL blindly.
