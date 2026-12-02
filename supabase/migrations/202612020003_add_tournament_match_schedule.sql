CREATE TABLE public.tournament_match_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_no integer NOT NULL CHECK (match_no >= 1),
  map_name text NOT NULL CHECK (length(trim(map_name)) > 0),
  scheduled_at timestamptz NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tournament_match_schedule_unique_match UNIQUE (tournament_id, match_no)
);

CREATE INDEX tournament_match_schedule_public_idx
ON public.tournament_match_schedule (tournament_id, scheduled_at);

ALTER TABLE public.tournament_match_schedule ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.tournament_match_schedule TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.tournament_match_schedule TO authenticated;

CREATE POLICY "Public can read published match schedules"
ON public.tournament_match_schedule FOR SELECT TO anon, authenticated
USING (status = 'published');

CREATE POLICY "Admins can manage match schedules"
ON public.tournament_match_schedule FOR ALL TO authenticated
USING (private.is_admin())
WITH CHECK (private.is_admin());
