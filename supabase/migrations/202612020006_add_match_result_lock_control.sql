ALTER TABLE public.match_results
  ADD COLUMN is_locked boolean NOT NULL DEFAULT false;

CREATE TABLE public.match_result_lock_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tournament_id uuid,
  match_no integer NOT NULL,
  map_name text NOT NULL,
  action text NOT NULL CHECK (action IN ('LOCK','UNLOCK')),
  changed_by uuid,
  changed_by_email text,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX match_result_lock_history_match_idx
  ON public.match_result_lock_history (tournament_id, match_no, map_name, changed_at DESC);

ALTER TABLE public.match_result_lock_history ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.match_result_lock_history TO authenticated;

CREATE POLICY "Admins can read match result lock history"
  ON public.match_result_lock_history
  FOR SELECT
  TO authenticated
  USING (private.is_tournament_admin());

CREATE OR REPLACE FUNCTION private.guard_match_result_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_locked THEN
      RAISE EXCEPTION 'This match result is locked. Unlock the match before deleting it.';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.is_locked THEN
    IF NEW.is_locked THEN
      RAISE EXCEPTION 'This match result is locked. Unlock the match before editing it.';
    END IF;
    IF (to_jsonb(NEW) - 'is_locked') IS DISTINCT FROM (to_jsonb(OLD) - 'is_locked') THEN
      RAISE EXCEPTION 'Unlock the match first, then edit the result in a separate action.';
    END IF;
  END IF;

  IF OLD.is_locked IS DISTINCT FROM NEW.is_locked THEN
    INSERT INTO public.match_result_lock_history (
      tournament_id, match_no, map_name, action, changed_by, changed_by_email
    ) VALUES (
      NEW.tournament_id, NEW.match_no, NEW.map_name,
      CASE WHEN NEW.is_locked THEN 'LOCK' ELSE 'UNLOCK' END,
      auth.uid(), NULLIF(auth.jwt() ->> 'email', '')
    );
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.guard_match_result_lock() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_match_result_lock
  BEFORE UPDATE OR DELETE ON public.match_results
  FOR EACH ROW EXECUTE FUNCTION private.guard_match_result_lock();
