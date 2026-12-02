ALTER TABLE public.tournament_match_schedule
  DROP CONSTRAINT tournament_match_schedule_status_check;
ALTER TABLE public.tournament_match_schedule
  ADD CONSTRAINT tournament_match_schedule_status_check
  CHECK (status IN ('published','completed','cancelled'));

ALTER TABLE public.match_results
  ADD COLUMN fixture_id uuid NULL
  REFERENCES public.tournament_match_schedule(id) ON DELETE SET NULL;

CREATE INDEX match_results_fixture_id_idx
  ON public.match_results(fixture_id)
  WHERE fixture_id IS NOT NULL;
