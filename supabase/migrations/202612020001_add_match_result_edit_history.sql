-- Match result edit history. Safe additive migration: no registration or result rows are modified.
CREATE TABLE IF NOT EXISTS public.match_result_edit_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  result_id uuid NOT NULL,
  tournament_id uuid,
  action text NOT NULL DEFAULT 'UPDATE' CHECK (action = 'UPDATE'),
  old_data jsonb NOT NULL,
  new_data jsonb NOT NULL,
  changed_by uuid,
  changed_by_email text,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS match_result_edit_history_result_id_changed_at_idx
  ON public.match_result_edit_history (result_id, changed_at DESC);

ALTER TABLE public.match_result_edit_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.match_result_edit_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.match_result_edit_history TO authenticated;

DROP POLICY IF EXISTS "Admins can read match result edit history"
  ON public.match_result_edit_history;
CREATE POLICY "Admins can read match result edit history"
  ON public.match_result_edit_history
  FOR SELECT
  TO authenticated
  USING (private.is_admin());

CREATE OR REPLACE FUNCTION private.capture_match_result_edit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
BEGIN
  IF OLD IS DISTINCT FROM NEW THEN
    INSERT INTO public.match_result_edit_history (
      result_id, tournament_id, action, old_data, new_data,
      changed_by, changed_by_email
    )
    VALUES (
      OLD.id, COALESCE(NEW.tournament_id, OLD.tournament_id), 'UPDATE',
      to_jsonb(OLD), to_jsonb(NEW), auth.uid(),
      NULLIF(auth.jwt() ->> 'email', '')
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.capture_match_result_edit()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS capture_match_result_edit_history
  ON public.match_results;
CREATE TRIGGER capture_match_result_edit_history
AFTER UPDATE ON public.match_results
FOR EACH ROW
EXECUTE FUNCTION private.capture_match_result_edit();
