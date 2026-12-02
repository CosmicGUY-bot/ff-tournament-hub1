alter table public.tournaments
  add column if not exists event_type text not null default 'regular';

alter table public.tournaments
  drop constraint if exists tournaments_event_type_check;

alter table public.tournaments
  add constraint tournaments_event_type_check
  check (event_type in ('regular', 'live'));
