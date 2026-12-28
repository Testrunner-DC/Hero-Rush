-- Deploys the policy and a dry-run entry. Applying this migration prunes nothing.
CREATE TABLE IF NOT EXISTS match_replay_holds_v2 (
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('tournament', 'official_tournament', 'bug', 'fixture')),
  reference TEXT NOT NULL CHECK (length(trim(reference)) BETWEEN 1 AND 180),
  released_at TIMESTAMPTZ,
  PRIMARY KEY (match_id, kind, reference),
  CHECK (released_at IS NULL OR kind IN ('tournament', 'bug'))
);
ALTER TABLE match_replay_holds_v2 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE match_replay_holds_v2 FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE match_replay_holds_v2 TO service_role;

CREATE INDEX IF NOT EXISTS idx_matches_finished_replay_v2 ON matches(finished_at, id)
  WHERE status = 'finished' AND setup IS NOT NULL AND final_state IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_match_players_guest_replay_v2 ON match_players(guest_id, match_id)
  WHERE guest_id IS NOT NULL;

-- Serialize hold writes with pruning. A request that loses the race to a
-- committed prune signals failure rather than protecting an empty replay.
CREATE OR REPLACE FUNCTION lock_match_replay_hold_v2()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.match_id <> OLD.match_id THEN
    RAISE EXCEPTION 'REPLAY_HOLD_MATCH_IMMUTABLE';
  END IF;
  PERFORM 1 FROM matches
    WHERE id = NEW.match_id AND setup IS NOT NULL AND recovery_status <> 'quarantined'
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REPLAY_HOLD_ARCHIVE_UNAVAILABLE:%', NEW.match_id; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS match_replay_hold_lock_v2 ON match_replay_holds_v2;
CREATE TRIGGER match_replay_hold_lock_v2 BEFORE INSERT OR UPDATE ON match_replay_holds_v2
  FOR EACH ROW EXECUTE FUNCTION lock_match_replay_hold_v2();

-- The same predicate is used for preview, batch apply and the single-match RPC.
-- Count all finished, recorded matches, including already-pruned newer matches.
CREATE OR REPLACE FUNCTION match_replay_prune_reason_v2(p_match_id UUID, p_now TIMESTAMPTZ)
RETURNS TEXT LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE
    WHEN game.finished_at < p_now - INTERVAL '168 hours' THEN 'older_than_7_days'
    ELSE 'outside_latest_10'
  END
  FROM matches AS game
  JOIN match_facts_v2 AS fact ON fact.match_id = game.id
  WHERE game.id = p_match_id AND game.status = 'finished'
    AND game.finished_at = fact.finished_at AND game.finished_at <= p_now
    AND game.recovery_status <> 'quarantined' AND game.setup IS NOT NULL AND game.final_state IS NOT NULL
    AND game.mode IN ('ranked', 'casual', 'private')
    AND (SELECT count(*) FROM match_players AS p WHERE p.match_id = game.id) = 2
    AND NOT EXISTS (
      SELECT 1 FROM match_replay_holds_v2 AS hold WHERE hold.match_id = game.id
        AND (hold.released_at IS NULL OR
          (hold.kind = 'tournament' AND hold.released_at + INTERVAL '720 hours' > p_now) OR
          (hold.kind = 'bug' AND hold.released_at + INTERVAL '336 hours' > p_now))
    )
    AND (
      game.finished_at < p_now - INTERVAL '168 hours'
      OR NOT EXISTS (
        SELECT 1 FROM match_players AS participant WHERE participant.match_id = game.id
          AND NOT EXISTS (
            SELECT 1 FROM match_players AS newer_participant
            JOIN matches AS newer ON newer.id = newer_participant.match_id
            JOIN match_facts_v2 AS newer_fact ON newer_fact.match_id = newer.id
            WHERE (
                (participant.user_id IS NOT NULL AND newer_participant.user_id = participant.user_id)
                OR (participant.user_id IS NULL AND newer_participant.user_id IS NULL AND newer_participant.guest_id = participant.guest_id)
              )
              AND newer.mode = game.mode AND newer.status = 'finished'
              AND newer.finished_at = newer_fact.finished_at AND newer.finished_at <= p_now
              AND (newer.finished_at, newer.id) > (game.finished_at, game.id)
            LIMIT 1 OFFSET 9
          )
      )
    );
$$;

CREATE OR REPLACE FUNCTION prune_match_replay_v2(p_match_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM 1 FROM matches WHERE id = p_match_id FOR UPDATE;
  IF match_replay_prune_reason_v2(p_match_id, statement_timestamp()) IS NULL THEN
    RAISE EXCEPTION 'MATCH_REPLAY_NOT_ELIGIBLE:%', p_match_id;
  END IF;
  DELETE FROM match_events WHERE match_id = p_match_id;
  DELETE FROM match_command_results WHERE match_id = p_match_id;
  DELETE FROM match_snapshots WHERE match_id = p_match_id;
  UPDATE matches SET final_state = NULL, setup = NULL, recovery_status = 'legacy', updated_at = NOW()
    WHERE id = p_match_id;
END;
$$;

CREATE OR REPLACE FUNCTION run_match_replay_retention_v2(p_apply BOOLEAN DEFAULT FALSE, p_limit INTEGER DEFAULT 50)
RETURNS TABLE(match_id UUID, mode TEXT, finished_at TIMESTAMPTZ, reason TEXT, pruned BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cutoff TIMESTAMPTZ := statement_timestamp();
  candidate RECORD;
  prune_reason TEXT;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_apply IS NULL THEN
    RAISE EXCEPTION 'INVALID_REPLAY_RETENTION_ARGUMENTS';
  END IF;
  IF p_apply AND NOT pg_try_advisory_xact_lock(20702, 7) THEN
    RAISE EXCEPTION 'MATCH_REPLAY_RETENTION_BUSY';
  END IF;
  FOR candidate IN
    SELECT game.id, game.mode, game.finished_at
    FROM matches AS game
    WHERE game.status = 'finished' AND game.setup IS NOT NULL AND game.final_state IS NOT NULL
      AND match_replay_prune_reason_v2(game.id, cutoff) IS NOT NULL
    ORDER BY game.finished_at, game.id LIMIT p_limit
  LOOP
    IF p_apply THEN
      PERFORM 1 FROM matches AS game WHERE game.id = candidate.id FOR UPDATE SKIP LOCKED;
      IF NOT FOUND THEN CONTINUE; END IF;
    END IF;
    prune_reason := match_replay_prune_reason_v2(candidate.id, cutoff);
    IF prune_reason IS NULL THEN CONTINUE; END IF;
    IF p_apply THEN PERFORM prune_match_replay_v2(candidate.id); END IF;
    RETURN QUERY SELECT candidate.id, candidate.mode, candidate.finished_at, prune_reason, p_apply;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION lock_match_replay_hold_v2() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION match_replay_prune_reason_v2(UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION prune_match_replay_v2(UUID) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION run_match_replay_retention_v2(BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION run_match_replay_retention_v2(BOOLEAN, INTEGER) TO service_role;

-- Extend the existing preflight report while keeping its public entry stable.
ALTER FUNCTION hero_rush_schema_preflight_v2() RENAME TO hero_rush_schema_preflight_base_v2;
REVOKE ALL ON FUNCTION hero_rush_schema_preflight_base_v2() FROM service_role;
CREATE FUNCTION hero_rush_schema_preflight_v2()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH base AS (SELECT hero_rush_schema_preflight_base_v2() AS report),
    checks AS (
      SELECT to_regclass('public.match_replay_holds_v2') IS NOT NULL AS holds,
        to_regprocedure('public.run_match_replay_retention_v2(boolean,integer)') IS NOT NULL AS runner
    )
  SELECT report || jsonb_build_object(
    'ready', (report->>'ready')::BOOLEAN AND holds AND runner,
    'tables', (report->'tables') || jsonb_build_object('match_replay_holds_v2', holds),
    'routines', (report->'routines') || jsonb_build_object('run_match_replay_retention_v2', runner)
  ) FROM base CROSS JOIN checks;
$$;
REVOKE ALL ON FUNCTION hero_rush_schema_preflight_v2() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hero_rush_schema_preflight_v2() TO service_role;
