-- Enforce tournament registration capacity on the server.
-- Lock the parent tournament row so simultaneous registrations cannot exceed slots.
CREATE OR REPLACE FUNCTION private.enforce_tournament_registration_capacity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  v_active boolean;
  v_archived boolean;
  v_slots integer;
  v_registered integer;
BEGIN
  SELECT is_active, is_archived, total_slots
    INTO v_active, v_archived, v_slots
  FROM public.tournaments
  WHERE id = NEW.tournament_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The selected tournament does not exist.';
  END IF;

  IF NOT private.is_admin() THEN
    IF NOT v_active OR v_archived THEN
      RAISE EXCEPTION 'Registration for this tournament is closed.';
    END IF;

    SELECT count(*)::integer
      INTO v_registered
    FROM public.teams
    WHERE tournament_id = NEW.tournament_id
      AND status IN ('pending', 'approved');

    IF v_registered >= v_slots THEN
      RAISE EXCEPTION 'This tournament is full. All team slots have been taken.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.enforce_tournament_registration_capacity()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_tournament_registration_capacity
  ON public.teams;

CREATE TRIGGER enforce_tournament_registration_capacity
BEFORE INSERT ON public.teams
FOR EACH ROW
EXECUTE FUNCTION private.enforce_tournament_registration_capacity();
