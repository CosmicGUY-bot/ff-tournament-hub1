-- FF Tournament Hub database schema
-- Run this in Supabase Dashboard > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- Multi-tournament support. Safe to re-run on an existing project.
create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  tournament_name text not null,
  entry_fee numeric(10,2) not null default 0,
  prize_pool text not null default '',
  game_mode text not null default 'Squad',
  map_name text not null default 'Bermuda',
  total_slots integer not null default 48 check (total_slots > 0),
  bkash_number text not null default '',
  payment_instructions text not null default '',
  is_active boolean not null default false,
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.tournament_settings (
  id integer primary key check (id = 1),
  entry_fee numeric(10,2) not null default 0,
  bkash_number text not null default '',
  payment_instructions text not null default 'Send Money to the bKash number and submit the TrxID.'
);
insert into public.tournament_settings(id) values (1) on conflict do nothing;

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references public.tournaments(id) on delete cascade,
  team_name text not null,
  captain_name text not null,
  whatsapp text not null,
  logo_url text,
  players jsonb not null default '[]'::jsonb,
  payment_sender text,
  payment_trxid text,
  notes text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  payment_status text not null default 'pending' check (payment_status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.match_results (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references public.tournaments(id) on delete cascade,
  match_no integer not null,
  map_name text not null,
  team_id uuid not null references public.teams(id) on delete cascade,
  placement integer not null check (placement > 0),
  team_kills integer not null default 0 check (team_kills >= 0),
  placement_points integer not null default 0 check (placement_points >= 0),
  player_kills jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- Add tournament links to older installations without deleting existing rows.
alter table public.teams
  add column if not exists tournament_id uuid references public.tournaments(id) on delete cascade;
alter table public.match_results
  add column if not exists tournament_id uuid references public.tournaments(id) on delete cascade;

alter table public.admin_users enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_settings enable row level security;
alter table public.teams enable row level security;
alter table public.match_results enable row level security;

-- Helper: admin membership check. Security definer avoids RLS recursion.
create or replace function public.is_tournament_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.admin_users where user_id = auth.uid()); $$;

-- Public may see active, non-archived tournaments; admins manage all tournaments.
drop policy if exists "tournaments public read" on public.tournaments;
create policy "tournaments public read" on public.tournaments
for select using (is_active = true and is_archived = false);
drop policy if exists "tournaments admin manage" on public.tournaments;
create policy "tournaments admin manage" on public.tournaments
for all using (public.is_tournament_admin())
with check (public.is_tournament_admin());

-- Public may read tournament settings (entry fee + payment instructions).
drop policy if exists "settings public read" on public.tournament_settings;
create policy "settings public read" on public.tournament_settings for select using (true);
drop policy if exists "settings admin manage" on public.tournament_settings;
create policy "settings admin manage" on public.tournament_settings for all using (public.is_tournament_admin()) with check (public.is_tournament_admin());

-- Public may submit registrations, but cannot read pending teams or private contact/payment details.
drop policy if exists "teams public register" on public.teams;
create policy "teams public register" on public.teams for insert with check (
  status = 'pending'
  and payment_status = 'pending'
  and tournament_id is not null
  and exists (
    select 1 from public.tournaments t
    where t.id = tournament_id
      and t.is_active = true
      and t.is_archived = false
  )
);
drop policy if exists "teams public approved read" on public.teams;
create policy "teams public approved read" on public.teams for select using (status = 'approved');
drop policy if exists "teams admin read" on public.teams;
create policy "teams admin read" on public.teams for select using (public.is_tournament_admin());
drop policy if exists "teams admin update" on public.teams;
create policy "teams admin update" on public.teams for update using (public.is_tournament_admin()) with check (public.is_tournament_admin());
drop policy if exists "teams admin delete" on public.teams;
create policy "teams admin delete" on public.teams for delete using (public.is_tournament_admin());

-- Match results are public; only admins can add/edit/delete.
drop policy if exists "results public read" on public.match_results;
create policy "results public read" on public.match_results for select using (true);
drop policy if exists "results admin insert" on public.match_results;
create policy "results admin insert" on public.match_results for insert with check (public.is_tournament_admin());
drop policy if exists "results admin update" on public.match_results;
create policy "results admin update" on public.match_results for update using (public.is_tournament_admin()) with check (public.is_tournament_admin());
drop policy if exists "results admin delete" on public.match_results;
create policy "results admin delete" on public.match_results for delete using (public.is_tournament_admin());

-- Storage bucket. This starter makes uploaded team/player images public-readable.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('tournament-media','tournament-media',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "public upload tournament images" on storage.objects;
create policy "public upload tournament images" on storage.objects for insert to anon, authenticated
with check (bucket_id = 'tournament-media');
drop policy if exists "public read tournament images" on storage.objects;
create policy "public read tournament images" on storage.objects for select
using (bucket_id = 'tournament-media');
drop policy if exists "admin delete tournament images" on storage.objects;
create policy "admin delete tournament images" on storage.objects for delete to authenticated
using (bucket_id = 'tournament-media' and public.is_tournament_admin());

-- After creating your Supabase Auth user, run this separately, replacing the UUID:
-- insert into public.admin_users(user_id) values ('YOUR-AUTH-USER-UUID');
