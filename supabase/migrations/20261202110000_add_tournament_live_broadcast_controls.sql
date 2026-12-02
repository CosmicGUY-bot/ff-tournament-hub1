alter table public.tournaments
  add column if not exists is_live boolean not null default false,
  add column if not exists live_stream_url text,
  add column if not exists live_started_at timestamptz;

alter table public.tournaments
  drop constraint if exists tournaments_live_stream_url_check;

alter table public.tournaments
  add constraint tournaments_live_stream_url_check
  check (live_stream_url is null or live_stream_url ~* '^https?://');

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'tournaments'
  ) then
    alter publication supabase_realtime add table public.tournaments;
  end if;
end $$;
