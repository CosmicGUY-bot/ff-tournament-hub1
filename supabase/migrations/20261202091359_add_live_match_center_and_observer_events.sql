create table public.match_live_sessions (
 id uuid primary key default gen_random_uuid(),
 tournament_id uuid not null references public.tournaments(id) on delete restrict,
 fixture_id uuid null references public.tournament_match_schedule(id) on delete set null,
 match_no integer not null check(match_no>=1),
 map_name text not null check(length(trim(map_name))>0),
 live_status text not null default 'upcoming' check(live_status in ('upcoming','live','completed')),
 stream_url text null check(stream_url is null or stream_url ~* '^https?://'),
 highlight_url text null check(highlight_url is null or highlight_url ~* '^https?://'),
 is_public boolean not null default true,
 started_at timestamptz, completed_at timestamptz,
 created_by uuid references auth.users(id) on delete set null,
 updated_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(tournament_id,match_no,map_name)
);
create table public.match_live_events (
 id uuid primary key default gen_random_uuid(),
 session_id uuid not null references public.match_live_sessions(id) on delete cascade,
 event_type text not null check(event_type in ('kill','revive','zone','rotation','position','note')),
 team_id uuid references public.teams(id) on delete set null,
 player_name text check(player_name is null or length(player_name)<=60),
 target_player_name text check(target_player_name is null or length(target_player_name)<=60),
 zone_phase integer check(zone_phase is null or zone_phase between 1 and 20),
 zone_label text check(zone_label is null or length(zone_label)<=80),
 position_x numeric(5,2) check(position_x is null or position_x between 0 and 100),
 position_y numeric(5,2) check(position_y is null or position_y between 0 and 100),
 details text check(details is null or length(details)<=300),
 game_time text check(game_time is null or length(game_time)<=20),
 is_published boolean not null default true,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
create index match_live_sessions_tournament_idx on public.match_live_sessions(tournament_id,live_status,updated_at desc);
create index match_live_events_session_idx on public.match_live_events(session_id,created_at desc);
create index match_live_events_team_idx on public.match_live_events(team_id,event_type);
alter table public.match_live_sessions enable row level security;
alter table public.match_live_events enable row level security;
create policy "Public can read public live sessions" on public.match_live_sessions for select to anon,authenticated using(is_public=true);
create policy "Admins manage live sessions" on public.match_live_sessions for all to authenticated using((select private.is_admin())) with check((select private.is_admin()));
create policy "Public can read published live events" on public.match_live_events for select to anon,authenticated using(is_published=true and exists(select 1 from public.match_live_sessions s where s.id=match_live_events.session_id and s.is_public=true));
create policy "Admins manage live events" on public.match_live_events for all to authenticated using((select private.is_admin())) with check((select private.is_admin()));
grant select on public.match_live_sessions,public.match_live_events to anon,authenticated;
grant insert,update,delete on public.match_live_sessions,public.match_live_events to authenticated;
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='match_live_sessions') then alter publication supabase_realtime add table public.match_live_sessions; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='match_live_events') then alter publication supabase_realtime add table public.match_live_events; end if;
 end if;
end $$;
