DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.match_results
    GROUP BY tournament_id, match_no, map_name, team_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot update result uniqueness: duplicate team results exist within a match and map.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.match_results
    GROUP BY tournament_id, match_no, map_name, placement
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot update result uniqueness: duplicate placements exist within a match and map.';
  END IF;
END;
$$;

DROP INDEX IF EXISTS public.match_results_unique_team_per_match;
DROP INDEX IF EXISTS public.match_results_unique_placement_per_match;
CREATE UNIQUE INDEX match_results_unique_team_per_match
  ON public.match_results (tournament_id, match_no, map_name, team_id);
CREATE UNIQUE INDEX match_results_unique_placement_per_match
  ON public.match_results (tournament_id, match_no, map_name, placement);

CREATE OR REPLACE FUNCTION private.validate_match_result()
RETURNS trigger LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  v_team_tournament_id uuid;
  v_player jsonb;
  v_kills_text text;
  v_total_kills bigint := 0;
BEGIN
  IF NEW.tournament_id IS NULL THEN RAISE EXCEPTION 'A tournament must be selected for this result.'; END IF;
  IF NEW.match_no IS NULL OR NEW.match_no < 1 THEN RAISE EXCEPTION 'Match number must be at least 1.'; END IF;
  IF NEW.map_name IS NULL OR length(btrim(NEW.map_name)) = 0 THEN RAISE EXCEPTION 'A map must be selected for this result.'; END IF;
  IF NEW.placement IS NULL OR NEW.placement < 1 THEN RAISE EXCEPTION 'Placement must be at least 1.'; END IF;
  IF NEW.team_kills IS NULL OR NEW.team_kills < 0 THEN RAISE EXCEPTION 'Team kills cannot be negative.'; END IF;
  IF NEW.placement_points IS NULL OR NEW.placement_points < 0 THEN RAISE EXCEPTION 'Placement points cannot be negative.'; END IF;
  IF jsonb_typeof(NEW.player_kills) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Player kills must be a valid list.'; END IF;

  SELECT t.tournament_id INTO v_team_tournament_id FROM public.teams AS t WHERE t.id = NEW.team_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Selected team does not exist.'; END IF;
  IF v_team_tournament_id IS DISTINCT FROM NEW.tournament_id THEN RAISE EXCEPTION 'Selected team does not belong to this tournament.'; END IF;

  FOR v_player IN SELECT value FROM jsonb_array_elements(NEW.player_kills)
  LOOP
    IF jsonb_typeof(v_player) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Each player kill entry must be an object.'; END IF;
    v_kills_text := v_player ->> 'kills';
    IF v_kills_text IS NULL OR v_kills_text !~ '^[0-9]+$' THEN RAISE EXCEPTION 'Player kills must be a non-negative whole number.'; END IF;
    v_total_kills := v_total_kills + v_kills_text::bigint;
  END LOOP;

  IF v_total_kills <> NEW.team_kills THEN
    RAISE EXCEPTION 'Player kills total (%) must equal team kills (%).', v_total_kills, NEW.team_kills;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.match_results AS r
    WHERE r.tournament_id = NEW.tournament_id AND r.match_no = NEW.match_no
      AND r.map_name = NEW.map_name AND r.team_id = NEW.team_id AND r.id <> NEW.id
  ) THEN RAISE EXCEPTION 'This team already has a result for this match and map.'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.match_results AS r
    WHERE r.tournament_id = NEW.tournament_id AND r.match_no = NEW.match_no
      AND r.map_name = NEW.map_name AND r.placement = NEW.placement AND r.id <> NEW.id
  ) THEN RAISE EXCEPTION 'This placement is already assigned in this match and map.'; END IF;

  RETURN NEW;
END;
$function$;