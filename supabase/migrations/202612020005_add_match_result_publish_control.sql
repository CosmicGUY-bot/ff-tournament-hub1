ALTER TABLE public.match_results
  ADD COLUMN is_published boolean NOT NULL DEFAULT true;

DROP POLICY IF EXISTS "results public read" ON public.match_results;
CREATE POLICY "results public read published only"
  ON public.match_results
  FOR SELECT
  TO anon, authenticated
  USING (is_published = true);

CREATE INDEX match_results_publication_lookup_idx
  ON public.match_results (tournament_id, match_no, map_name, is_published);
