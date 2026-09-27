-- P3: 可验证的活动对局恢复、持久化命令结果与原子提交。
-- 旧行默认标记为 legacy，不会被当前恢复器静默加载。

ALTER TABLE matches DROP CONSTRAINT IF EXISTS matches_status_check;
ALTER TABLE matches ADD CONSTRAINT matches_status_check
  CHECK (status IN ('setup', 'playing', 'finished', 'aborted'));

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS recovery_contract_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS journal_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS snapshot_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS state_hash_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS setup JSONB,
  ADD COLUMN IF NOT EXISTS current_state_hash TEXT,
  ADD COLUMN IF NOT EXISTS recovery_status TEXT NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS recovery_error TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE matches DROP CONSTRAINT IF EXISTS matches_recovery_status_check;
ALTER TABLE matches ADD CONSTRAINT matches_recovery_status_check
  CHECK (recovery_status IN ('active', 'quarantined', 'legacy'));

UPDATE matches
SET recovery_error = COALESCE(recovery_error, 'PRE_P3_RECORD_REQUIRES_MANUAL_MIGRATION')
WHERE recovery_status = 'legacy' AND status IN ('setup', 'playing');

ALTER TABLE match_events
  ADD COLUMN IF NOT EXISTS seat SMALLINT CHECK (seat IN (0, 1)),
  ADD COLUMN IF NOT EXISTS expected_revision BIGINT,
  ADD COLUMN IF NOT EXISTS state_hash TEXT;

ALTER TABLE match_events DROP CONSTRAINT IF EXISTS match_events_match_id_command_id_key;

ALTER TABLE match_snapshots
  ADD COLUMN IF NOT EXISTS snapshot_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS state_hash TEXT;

CREATE TABLE IF NOT EXISTS match_command_results (
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seat SMALLINT NOT NULL CHECK (seat IN (0, 1)),
  command_id TEXT NOT NULL,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_guest_id TEXT,
  expected_revision BIGINT NOT NULL,
  command JSONB NOT NULL,
  accepted BOOLEAN NOT NULL,
  result_revision BIGINT NOT NULL,
  state_hash TEXT NOT NULL,
  events JSONB NOT NULL DEFAULT '[]'::JSONB,
  code TEXT,
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, seat, command_id),
  CHECK (actor_user_id IS NOT NULL OR actor_guest_id IS NOT NULL),
  CHECK ((accepted AND code IS NULL) OR (NOT accepted AND code IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_match_command_results_match_revision
  ON match_command_results(match_id, result_revision, created_at);

ALTER TABLE match_command_results ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE match_command_results IS 'P3 幂等命令结果；只允许后端 Service Role 访问';

CREATE OR REPLACE FUNCTION create_match_v2(
  p_match_id UUID,
  p_mode TEXT,
  p_seed TEXT,
  p_ruleset_version TEXT,
  p_card_data_version TEXT,
  p_engine_version TEXT,
  p_recovery_contract_version INTEGER,
  p_journal_version INTEGER,
  p_snapshot_version INTEGER,
  p_state_hash_version INTEGER,
  p_setup JSONB,
  p_initial_state JSONB,
  p_initial_state_hash TEXT,
  p_players JSONB
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  player JSONB;
BEGIN
  IF p_players IS NULL OR jsonb_typeof(p_players) <> 'array' OR jsonb_array_length(p_players) <> 2 THEN
    RAISE EXCEPTION 'MATCH_REQUIRES_TWO_PLAYERS:%', p_match_id;
  END IF;
  IF p_setup IS NULL OR p_initial_state IS NULL OR NULLIF(p_initial_state_hash, '') IS NULL THEN
    RAISE EXCEPTION 'MATCH_INITIAL_STATE_REQUIRED:%', p_match_id;
  END IF;

  INSERT INTO matches (
    id, mode, status, current_seq, seed, ruleset_version, card_data_version,
    engine_version, recovery_contract_version, journal_version, snapshot_version,
    state_hash_version, setup, current_state_hash, recovery_status
  ) VALUES (
    p_match_id, p_mode, 'setup', 0, p_seed, p_ruleset_version, p_card_data_version,
    p_engine_version, p_recovery_contract_version, p_journal_version, p_snapshot_version,
    p_state_hash_version, p_setup, p_initial_state_hash, 'active'
  );

  FOR player IN SELECT value FROM jsonb_array_elements(p_players)
  LOOP
    INSERT INTO match_players (
      match_id, seat, user_id, guest_id, display_name, deck_snapshot
    ) VALUES (
      p_match_id,
      (player->>'seat')::SMALLINT,
      NULLIF(player->>'user_id', '')::UUID,
      NULLIF(player->>'guest_id', ''),
      player->>'display_name',
      player->'deck_snapshot'
    );
  END LOOP;

  INSERT INTO match_snapshots (match_id, seq, state, snapshot_version, state_hash)
    VALUES (p_match_id, 0, p_initial_state, p_snapshot_version, p_initial_state_hash);
END;
$$;

CREATE OR REPLACE FUNCTION commit_match_command_v2(
  p_match_id UUID,
  p_seat SMALLINT,
  p_actor_user_id UUID,
  p_actor_guest_id TEXT,
  p_command_id TEXT,
  p_expected_revision BIGINT,
  p_revision BIGINT,
  p_command JSONB,
  p_events JSONB,
  p_state_hash TEXT,
  p_status TEXT,
  p_checkpoint JSONB,
  p_checkpoint_version INTEGER
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_match matches%ROWTYPE;
  existing_result match_command_results%ROWTYPE;
  stored_result match_command_results%ROWTYPE;
BEGIN
  SELECT * INTO current_match FROM matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MATCH_NOT_FOUND:%', p_match_id; END IF;

  SELECT * INTO existing_result FROM match_command_results
    WHERE match_id = p_match_id AND seat = p_seat AND command_id = p_command_id;
  IF FOUND THEN
    IF existing_result.expected_revision <> p_expected_revision OR existing_result.command <> p_command THEN
      RAISE EXCEPTION 'COMMAND_RESULT_CONFLICT:%:%:%', p_match_id, p_seat, p_command_id;
    END IF;
    RETURN jsonb_build_object('kind', 'duplicate', 'result', to_jsonb(existing_result));
  END IF;

  IF current_match.recovery_status <> 'active' THEN
    RAISE EXCEPTION 'MATCH_NOT_ACTIVE:%', p_match_id;
  END IF;
  IF current_match.current_seq <> p_expected_revision THEN
    RAISE EXCEPTION 'MATCH_REVISION_CONFLICT:%:%:%', p_match_id, current_match.current_seq, p_expected_revision;
  END IF;
  IF p_revision <= p_expected_revision THEN
    RAISE EXCEPTION 'MATCH_RESULT_REVISION_INVALID:%:%:%', p_match_id, p_expected_revision, p_revision;
  END IF;
  IF (p_checkpoint IS NULL) <> (p_checkpoint_version IS NULL) THEN
    RAISE EXCEPTION 'MATCH_CHECKPOINT_INCOMPLETE:%:%', p_match_id, p_revision;
  END IF;
  IF p_checkpoint IS NOT NULL AND p_checkpoint_version <> current_match.snapshot_version THEN
    RAISE EXCEPTION 'MATCH_CHECKPOINT_VERSION_INVALID:%:%', p_match_id, p_checkpoint_version;
  END IF;

  INSERT INTO match_command_results (
    match_id, seat, command_id, actor_user_id, actor_guest_id, expected_revision,
    command, accepted, result_revision, state_hash, events
  ) VALUES (
    p_match_id, p_seat, p_command_id, p_actor_user_id, p_actor_guest_id, p_expected_revision,
    p_command, TRUE, p_revision, p_state_hash, COALESCE(p_events, '[]'::JSONB)
  ) RETURNING * INTO stored_result;

  INSERT INTO match_events (
    match_id, seq, command_id, actor_user_id, actor_guest_id, command,
    public_events, seat, expected_revision, state_hash
  ) VALUES (
    p_match_id, p_revision, p_command_id, p_actor_user_id, p_actor_guest_id, p_command,
    COALESCE(p_events, '[]'::JSONB), p_seat, p_expected_revision, p_state_hash
  );

  IF p_checkpoint IS NOT NULL THEN
    INSERT INTO match_snapshots (match_id, seq, state, snapshot_version, state_hash)
      VALUES (p_match_id, p_revision, p_checkpoint, p_checkpoint_version, p_state_hash)
      ON CONFLICT (match_id, seq) DO UPDATE SET
        state = EXCLUDED.state,
        snapshot_version = EXCLUDED.snapshot_version,
        state_hash = EXCLUDED.state_hash;
  END IF;

  UPDATE matches SET
    current_seq = p_revision,
    current_state_hash = p_state_hash,
    status = p_status,
    updated_at = NOW()
  WHERE id = p_match_id;

  RETURN jsonb_build_object('kind', 'stored', 'result', to_jsonb(stored_result));
END;
$$;

CREATE OR REPLACE FUNCTION record_rejected_match_command_v2(
  p_match_id UUID,
  p_seat SMALLINT,
  p_actor_user_id UUID,
  p_actor_guest_id TEXT,
  p_command_id TEXT,
  p_expected_revision BIGINT,
  p_revision BIGINT,
  p_command JSONB,
  p_state_hash TEXT,
  p_code TEXT,
  p_message TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_match matches%ROWTYPE;
  existing_result match_command_results%ROWTYPE;
  stored_result match_command_results%ROWTYPE;
BEGIN
  SELECT * INTO current_match FROM matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MATCH_NOT_FOUND:%', p_match_id; END IF;

  SELECT * INTO existing_result FROM match_command_results
    WHERE match_id = p_match_id AND seat = p_seat AND command_id = p_command_id;
  IF FOUND THEN
    IF existing_result.expected_revision <> p_expected_revision OR existing_result.command <> p_command THEN
      RAISE EXCEPTION 'COMMAND_RESULT_CONFLICT:%:%:%', p_match_id, p_seat, p_command_id;
    END IF;
    RETURN jsonb_build_object('kind', 'duplicate', 'result', to_jsonb(existing_result));
  END IF;

  IF current_match.recovery_status <> 'active' OR current_match.current_seq <> p_revision THEN
    RAISE EXCEPTION 'MATCH_REJECTION_CONFLICT:%', p_match_id;
  END IF;
  IF current_match.current_state_hash IS DISTINCT FROM p_state_hash THEN
    RAISE EXCEPTION 'MATCH_REJECTION_HASH_CONFLICT:%', p_match_id;
  END IF;

  INSERT INTO match_command_results (
    match_id, seat, command_id, actor_user_id, actor_guest_id, expected_revision,
    command, accepted, result_revision, state_hash, events, code, message
  ) VALUES (
    p_match_id, p_seat, p_command_id, p_actor_user_id, p_actor_guest_id, p_expected_revision,
    p_command, FALSE, p_revision, p_state_hash, '[]'::JSONB, p_code, p_message
  ) RETURNING * INTO stored_result;

  UPDATE matches SET updated_at = NOW() WHERE id = p_match_id;

  RETURN jsonb_build_object('kind', 'stored', 'result', to_jsonb(stored_result));
END;
$$;

REVOKE ALL ON FUNCTION commit_match_command_v2(
  UUID, SMALLINT, UUID, TEXT, TEXT, BIGINT, BIGINT, JSONB, JSONB, TEXT, TEXT, JSONB, INTEGER
) FROM PUBLIC;
REVOKE ALL ON FUNCTION create_match_v2(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, JSONB, JSONB, TEXT, JSONB
) FROM PUBLIC;
REVOKE ALL ON FUNCTION record_rejected_match_command_v2(
  UUID, SMALLINT, UUID, TEXT, TEXT, BIGINT, BIGINT, JSONB, TEXT, TEXT, TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commit_match_command_v2(
  UUID, SMALLINT, UUID, TEXT, TEXT, BIGINT, BIGINT, JSONB, JSONB, TEXT, TEXT, JSONB, INTEGER
) TO service_role;
GRANT EXECUTE ON FUNCTION create_match_v2(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, JSONB, JSONB, TEXT, JSONB
) TO service_role;
GRANT EXECUTE ON FUNCTION record_rejected_match_command_v2(
  UUID, SMALLINT, UUID, TEXT, TEXT, BIGINT, BIGINT, JSONB, TEXT, TEXT, TEXT
) TO service_role;
