CREATE OR REPLACE FUNCTION private.capture_non_result_tournament_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_old jsonb;
  v_new jsonb;
  v_tournament_id uuid;
  v_entity_id text;
  v_entity_type text;
  v_action text;
  v_summary text;
  v_name text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN v_old := to_jsonb(OLD); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN v_new := to_jsonb(NEW); END IF;

  IF TG_TABLE_NAME = 'teams' THEN
    v_entity_type := 'team';
    v_tournament_id := COALESCE(NULLIF(v_new->>'tournament_id', '')::uuid, NULLIF(v_old->>'tournament_id', '')::uuid);
    v_entity_id := COALESCE(v_new->>'id', v_old->>'id');
    v_name := COALESCE(v_new->>'team_name', v_old->>'team_name', 'Unknown team');

    -- Exclude contact details, player UIDs/photos, and payment data from audit snapshots.
    v_old := CASE WHEN v_old IS NULL THEN NULL ELSE v_old - ARRAY['whatsapp','payment_sender','payment_trxid','players','logo_url']::text[] END;
    v_new := CASE WHEN v_new IS NULL THEN NULL ELSE v_new - ARRAY['whatsapp','payment_sender','payment_trxid','players','logo_url']::text[] END;

    IF TG_OP = 'INSERT' THEN
      v_action := 'TEAM_REGISTERED';
      v_summary := 'Team registered: ' || v_name;
    ELSIF TG_OP = 'DELETE' THEN
      v_action := 'TEAM_DELETED';
      v_summary := 'Team deleted: ' || v_name;
    ELSIF OLD.status IS DISTINCT FROM NEW.status OR OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
      v_action := 'TEAM_REVIEW_UPDATED';
      v_summary := 'Team review updated: ' || v_name
        || ' • Registration: ' || COALESCE(NEW.status, 'unknown')
        || ' • Payment: ' || COALESCE(NEW.payment_status, 'unknown');
    ELSE
      v_action := 'TEAM_UPDATED';
      v_summary := 'Team details updated: ' || v_name;
    END IF;

  ELSIF TG_TABLE_NAME = 'tournaments' THEN
    v_entity_type := 'tournament';
    v_tournament_id := COALESCE(NULLIF(v_new->>'id', '')::uuid, NULLIF(v_old->>'id', '')::uuid);
    v_entity_id := COALESCE(v_new->>'id', v_old->>'id');
    v_name := COALESCE(v_new->>'tournament_name', v_old->>'tournament_name', 'Tournament');

    IF TG_OP = 'INSERT' THEN
      v_action := 'TOURNAMENT_CREATED';
      v_summary := 'Tournament created: ' || v_name;
    ELSIF TG_OP = 'DELETE' THEN
      v_action := 'TOURNAMENT_DELETED';
      v_summary := 'Tournament deleted: ' || v_name;
    ELSIF (v_old->>'is_archived') IS DISTINCT FROM (v_new->>'is_archived') THEN
      v_action := CASE WHEN COALESCE((v_new->>'is_archived')::boolean, false) THEN 'TOURNAMENT_ARCHIVED' ELSE 'TOURNAMENT_UNARCHIVED' END;
      v_summary := CASE WHEN v_action = 'TOURNAMENT_ARCHIVED' THEN 'Tournament archived: ' ELSE 'Tournament restored from archive: ' END || v_name;
    ELSIF (v_old->>'is_active') IS DISTINCT FROM (v_new->>'is_active') THEN
      v_action := CASE WHEN COALESCE((v_new->>'is_active')::boolean, false) THEN 'TOURNAMENT_ACTIVATED' ELSE 'TOURNAMENT_DEACTIVATED' END;
      v_summary := CASE WHEN v_action = 'TOURNAMENT_ACTIVATED' THEN 'Tournament activated: ' ELSE 'Tournament deactivated: ' END || v_name;
    ELSE
      v_action := 'TOURNAMENT_UPDATED';
      v_summary := 'Tournament details updated: ' || v_name;
    END IF;

  ELSIF TG_TABLE_NAME = 'tournament_match_schedule' THEN
    v_entity_type := 'match_schedule';
    v_tournament_id := COALESCE(NULLIF(v_new->>'tournament_id', '')::uuid, NULLIF(v_old->>'tournament_id', '')::uuid);
    v_entity_id := COALESCE(v_new->>'id', v_old->>'id');
    v_name := 'Match ' || COALESCE(v_new->>'match_no', v_old->>'match_no', '?') || ' • ' || COALESCE(v_new->>'map_name', v_old->>'map_name', '');

    IF TG_OP = 'INSERT' THEN
      v_action := 'SCHEDULE_CREATED';
      v_summary := 'Schedule created: ' || v_name;
    ELSIF TG_OP = 'DELETE' THEN
      v_action := 'SCHEDULE_DELETED';
      v_summary := 'Schedule deleted: ' || v_name;
    ELSE
      v_action := 'SCHEDULE_UPDATED';
      v_summary := 'Schedule updated: ' || v_name;
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported activity source table: %', TG_TABLE_NAME;
  END IF;

  INSERT INTO public.tournament_activity_log
    (tournament_id, entity_type, entity_id, action, summary, old_data, new_data, actor_id, actor_email)
  VALUES
    (v_tournament_id, v_entity_type, v_entity_id, v_action, v_summary, v_old, v_new,
     auth.uid(), NULLIF(auth.jwt() ->> 'email', ''));

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS capture_team_activity ON public.teams;
CREATE TRIGGER capture_team_activity
AFTER INSERT OR UPDATE OR DELETE ON public.teams
FOR EACH ROW EXECUTE FUNCTION private.capture_non_result_tournament_activity();

DROP TRIGGER IF EXISTS capture_tournament_activity ON public.tournaments;
CREATE TRIGGER capture_tournament_activity
AFTER INSERT OR UPDATE OR DELETE ON public.tournaments
FOR EACH ROW EXECUTE FUNCTION private.capture_non_result_tournament_activity();

DROP TRIGGER IF EXISTS capture_schedule_activity ON public.tournament_match_schedule;
CREATE TRIGGER capture_schedule_activity
AFTER INSERT OR UPDATE OR DELETE ON public.tournament_match_schedule
FOR EACH ROW EXECUTE FUNCTION private.capture_non_result_tournament_activity();

REVOKE ALL ON FUNCTION private.capture_non_result_tournament_activity() FROM PUBLIC, anon, authenticated;