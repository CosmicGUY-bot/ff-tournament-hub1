CREATE OR REPLACE FUNCTION private.guard_match_result_lock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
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
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.capture_tournament_activity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_old jsonb;
  v_new jsonb;
  v_tournament_id uuid;
  v_action text;
  v_summary text;
  v_match_no text;
  v_map_name text;
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN v_old := to_jsonb(OLD); END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN v_new := to_jsonb(NEW); END IF;

  IF TG_OP = 'UPDATE' AND (
    (v_old->>'is_locked') IS DISTINCT FROM (v_new->>'is_locked')
    OR (v_old->>'is_published') IS DISTINCT FROM (v_new->>'is_published')
  ) THEN
    RETURN NEW;
  END IF;

  v_tournament_id := COALESCE(NULLIF(v_new->>'tournament_id','')::uuid, NULLIF(v_old->>'tournament_id','')::uuid);
  v_match_no := COALESCE(v_new->>'match_no', v_old->>'match_no', '?');
  v_map_name := COALESCE(v_new->>'map_name', v_old->>'map_name', '');

  IF TG_OP = 'INSERT' THEN
    v_action := 'RESULT_ADDED';
    v_summary := 'Result added: Match ' || v_match_no || ' • ' || v_map_name;
  ELSIF TG_OP = 'DELETE' THEN
    v_action := 'RESULT_DELETED';
    v_summary := 'Result deleted: Match ' || v_match_no || ' • ' || v_map_name;
  ELSE
    v_action := 'RESULT_EDITED';
    v_summary := 'Result edited: Match ' || v_match_no || ' • ' || v_map_name;
  END IF;

  INSERT INTO public.tournament_activity_log
    (tournament_id, entity_type, entity_id, action, summary, old_data, new_data, actor_id, actor_email)
  VALUES
    (v_tournament_id, 'match_result', COALESCE(v_new->>'id', v_old->>'id'),
     v_action, v_summary, v_old, v_new, auth.uid(), auth.jwt()->>'email');

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.capture_match_result_state_activity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
AS $function$
DECLARE
  v record;
  v_action text;
  v_summary text;
BEGIN
  FOR v IN
    SELECT n.tournament_id, n.match_no, n.map_name,
      o.is_locked AS old_locked, n.is_locked AS new_locked,
      o.is_published AS old_published, n.is_published AS new_published
    FROM old_rows AS o
    JOIN new_rows AS n ON n.id = o.id
    WHERE o.is_locked IS DISTINCT FROM n.is_locked
       OR o.is_published IS DISTINCT FROM n.is_published
    GROUP BY n.tournament_id, n.match_no, n.map_name,
      o.is_locked, n.is_locked, o.is_published, n.is_published
  LOOP
    IF v.old_locked IS DISTINCT FROM v.new_locked THEN
      v_action := CASE WHEN v.new_locked THEN 'MATCH_LOCKED' ELSE 'MATCH_UNLOCKED' END;
      v_summary := CASE WHEN v.new_locked THEN 'Match locked: ' ELSE 'Match unlocked: ' END
        || v.match_no::text || ' • ' || v.map_name;
      INSERT INTO public.match_result_lock_history
        (tournament_id, match_no, map_name, action, changed_by, changed_by_email)
      VALUES
        (v.tournament_id, v.match_no, v.map_name,
         CASE WHEN v.new_locked THEN 'LOCK' ELSE 'UNLOCK' END,
         auth.uid(), NULLIF(auth.jwt() ->> 'email', ''));
    ELSE
      v_action := CASE WHEN v.new_published THEN 'MATCH_PUBLISHED' ELSE 'MATCH_UNPUBLISHED' END;
      v_summary := CASE WHEN v.new_published THEN 'Match published: ' ELSE 'Match unpublished: ' END
        || v.match_no::text || ' • ' || v.map_name;
    END IF;

    INSERT INTO public.tournament_activity_log
      (tournament_id, entity_type, entity_id, action, summary, old_data, new_data, actor_id, actor_email)
    VALUES
      (v.tournament_id, 'match_result_group',
       v.tournament_id::text || ':' || v.match_no::text || ':' || v.map_name,
       v_action, v_summary,
       jsonb_build_object('is_locked', v.old_locked, 'is_published', v.old_published),
       jsonb_build_object('is_locked', v.new_locked, 'is_published', v.new_published),
       auth.uid(), NULLIF(auth.jwt() ->> 'email', ''));
  END LOOP;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS capture_match_result_state_activity ON public.match_results;
CREATE TRIGGER capture_match_result_state_activity
AFTER UPDATE ON public.match_results
REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
FOR EACH STATEMENT
EXECUTE FUNCTION private.capture_match_result_state_activity();

REVOKE ALL ON FUNCTION private.capture_match_result_state_activity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_tournament_activity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.guard_match_result_lock() FROM PUBLIC, anon, authenticated;