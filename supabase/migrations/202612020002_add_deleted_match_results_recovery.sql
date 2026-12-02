-- Safe additive Deleted Results recovery. Existing registrations and results are not rewritten.
CREATE TABLE public.deleted_match_results (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  result_id uuid NOT NULL,
  tournament_id uuid,
  result_snapshot jsonb NOT NULL,
  deleted_by uuid,
  deleted_by_email text,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  restored_by uuid,
  restored_by_email text,
  restored_at timestamptz
);

CREATE INDEX deleted_match_results_active_deleted_at_idx
  ON public.deleted_match_results (deleted_at DESC)
  WHERE restored_at IS NULL;

ALTER TABLE public.deleted_match_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.deleted_match_results FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.deleted_match_results TO authenticated;

CREATE POLICY "Admins can read deleted match results"
  ON public.deleted_match_results
  FOR SELECT TO authenticated
  USING (private.is_admin());

CREATE OR REPLACE FUNCTION private.archive_deleted_match_result()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
BEGIN
  INSERT INTO public.deleted_match_results (
    result_id, tournament_id, result_snapshot, deleted_by, deleted_by_email
  )
  VALUES (
    OLD.id, OLD.tournament_id, to_jsonb(OLD),
    auth.uid(), NULLIF(auth.jwt() ->> 'email', '')
  );
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION private.archive_deleted_match_result()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS archive_deleted_match_result_before_delete
  ON public.match_results;
CREATE TRIGGER archive_deleted_match_result_before_delete
BEFORE DELETE ON public.match_results
FOR EACH ROW
EXECUTE FUNCTION private.archive_deleted_match_result();

CREATE OR REPLACE FUNCTION public.restore_deleted_match_result(p_deleted_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  v_snapshot jsonb;
  v_restored_at timestamptz;
  v_result public.match_results%ROWTYPE;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Only admins can restore deleted results';
  END IF;

  SELECT result_snapshot, restored_at
    INTO v_snapshot, v_restored_at
  FROM public.deleted_match_results
  WHERE id = p_deleted_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deleted result was not found';
  END IF;

  IF v_restored_at IS NOT NULL THEN
    RAISE EXCEPTION 'This result has already been restored';
  END IF;

  SELECT *
    INTO v_result
  FROM jsonb_populate_record(NULL::public.match_results, v_snapshot);

  INSERT INTO public.match_results
  SELECT (v_result).*;

  UPDATE public.deleted_match_results
  SET restored_by = auth.uid(),
      restored_by_email = NULLIF(auth.jwt() ->> 'email', ''),
      restored_at = now()
  WHERE id = p_deleted_id;
END;
$$;

REVOKE ALL ON FUNCTION public.restore_deleted_match_result(bigint)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_deleted_match_result(bigint)
  TO authenticated;
