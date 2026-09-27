-- P4: 终局事实、回放保留边界与幂等结算 outbox。

CREATE TABLE IF NOT EXISTS match_facts_v2 (
  match_id UUID PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  schema_version INTEGER NOT NULL,
  fact JSONB NOT NULL,
  finished_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((fact->>'matchId')::UUID = match_id)
);

CREATE TABLE IF NOT EXISTS match_outbox_v2 (
  event_id TEXT PRIMARY KEY,
  aggregate_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  topic TEXT NOT NULL CHECK (topic = 'match.finished.v2'),
  schema_version INTEGER NOT NULL,
  payload JSONB NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_until TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (aggregate_id, topic)
);

CREATE INDEX IF NOT EXISTS idx_match_facts_finished_at ON match_facts_v2(finished_at DESC);
CREATE INDEX IF NOT EXISTS idx_match_outbox_pending
  ON match_outbox_v2(available_at, created_at)
  WHERE processed_at IS NULL;

ALTER TABLE match_facts_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_outbox_v2 ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE match_facts_v2 IS '与完整录像独立保留的紧凑终局事实；只允许后端 Service Role 访问';
COMMENT ON TABLE match_outbox_v2 IS '终局跨域结算 outbox；event_id 保证重复处理幂等';

CREATE OR REPLACE FUNCTION persist_match_terminal_v2(p_terminal JSONB)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match_id UUID := (p_terminal->>'matchId')::UUID;
  v_existing JSONB;
  v_fact JSONB := p_terminal->'fact';
  v_outbox JSONB := p_terminal->'outbox';
BEGIN
  IF p_terminal IS NULL OR v_match_id IS NULL OR v_fact IS NULL OR v_outbox IS NULL THEN
    RAISE EXCEPTION 'MATCH_TERMINAL_INCOMPLETE';
  END IF;
  IF v_fact->>'matchId' IS DISTINCT FROM p_terminal->>'matchId'
    OR v_outbox->>'aggregateId' IS DISTINCT FROM p_terminal->>'matchId' THEN
    RAISE EXCEPTION 'MATCH_TERMINAL_IDENTITY_CONFLICT:%', v_match_id;
  END IF;

  SELECT fact INTO v_existing FROM match_facts_v2 WHERE match_id = v_match_id;
  IF FOUND THEN
    IF v_existing IS DISTINCT FROM v_fact THEN
      RAISE EXCEPTION 'MATCH_TERMINAL_FACT_CONFLICT:%', v_match_id;
    END IF;
    RETURN 'duplicate';
  END IF;

  UPDATE matches SET
    status = 'finished',
    winner_seat = NULLIF(p_terminal->>'winnerSeat', '')::SMALLINT,
    finish_reason = p_terminal->>'reason',
    final_state = p_terminal->'finalState',
    current_seq = (p_terminal->'finalState'->>'revision')::BIGINT,
    current_state_hash = p_terminal->>'finalStateHash',
    finished_at = (v_fact->>'finishedAt')::TIMESTAMPTZ,
    updated_at = NOW()
  WHERE id = v_match_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'MATCH_NOT_FOUND:%', v_match_id; END IF;

  INSERT INTO match_facts_v2 (match_id, schema_version, fact, finished_at)
  VALUES (
    v_match_id,
    (v_fact->>'schemaVersion')::INTEGER,
    v_fact,
    (v_fact->>'finishedAt')::TIMESTAMPTZ
  );

  INSERT INTO match_outbox_v2 (
    event_id, aggregate_id, topic, schema_version, payload, created_at
  ) VALUES (
    v_outbox->>'eventId',
    v_match_id,
    v_outbox->>'topic',
    (v_outbox->>'schemaVersion')::INTEGER,
    v_outbox,
    (v_outbox->>'createdAt')::TIMESTAMPTZ
  );
  RETURN 'stored';
END;
$$;

-- 新签名包装 P3 原子命令提交；函数内调用仍处于同一数据库事务。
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
  p_checkpoint_version INTEGER,
  p_terminal JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
BEGIN
  v_result := commit_match_command_v2(
    p_match_id, p_seat, p_actor_user_id, p_actor_guest_id, p_command_id,
    p_expected_revision, p_revision, p_command, p_events, p_state_hash,
    p_status, p_checkpoint, p_checkpoint_version
  );
  IF p_terminal IS NOT NULL THEN
    IF p_terminal->>'matchId' IS DISTINCT FROM p_match_id::TEXT THEN
      RAISE EXCEPTION 'MATCH_TERMINAL_IDENTITY_CONFLICT:%', p_match_id;
    END IF;
    PERFORM persist_match_terminal_v2(p_terminal);
  END IF;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION finalize_match_v2(p_terminal JSONB)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN persist_match_terminal_v2(p_terminal);
END;
$$;

CREATE OR REPLACE FUNCTION claim_match_outbox_v2(p_limit INTEGER DEFAULT 50)
RETURNS TABLE(payload JSONB, attempts INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH candidates AS (
    SELECT item.event_id
    FROM match_outbox_v2 AS item
    WHERE item.processed_at IS NULL
      AND item.available_at <= NOW()
      AND (item.claimed_until IS NULL OR item.claimed_until < NOW())
    ORDER BY item.created_at
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(p_limit, 200))
  )
  UPDATE match_outbox_v2 AS item SET
    attempts = item.attempts + 1,
    claimed_until = NOW() + INTERVAL '5 minutes'
  FROM candidates
  WHERE item.event_id = candidates.event_id
  RETURNING item.payload, item.attempts;
END;
$$;

CREATE OR REPLACE FUNCTION complete_match_outbox_v2(p_event_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE match_outbox_v2 SET processed_at = NOW(), claimed_until = NULL
  WHERE event_id = p_event_id AND processed_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION prune_match_replay_v2(p_match_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM match_facts_v2 WHERE match_id = p_match_id) THEN
    RAISE EXCEPTION 'MATCH_FACT_REQUIRED_BEFORE_REPLAY_PRUNE:%', p_match_id;
  END IF;
  DELETE FROM match_events WHERE match_id = p_match_id;
  DELETE FROM match_command_results WHERE match_id = p_match_id;
  DELETE FROM match_snapshots WHERE match_id = p_match_id;
  UPDATE matches SET final_state = NULL, setup = NULL, recovery_status = 'legacy', updated_at = NOW()
  WHERE id = p_match_id AND status = 'finished';
END;
$$;

REVOKE ALL ON FUNCTION persist_match_terminal_v2(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION commit_match_command_v2(
  UUID, SMALLINT, UUID, TEXT, TEXT, BIGINT, BIGINT, JSONB, JSONB, TEXT, TEXT, JSONB, INTEGER, JSONB
) FROM PUBLIC;
REVOKE ALL ON FUNCTION finalize_match_v2(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION claim_match_outbox_v2(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION complete_match_outbox_v2(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION prune_match_replay_v2(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION commit_match_command_v2(
  UUID, SMALLINT, UUID, TEXT, TEXT, BIGINT, BIGINT, JSONB, JSONB, TEXT, TEXT, JSONB, INTEGER, JSONB
) TO service_role;
GRANT EXECUTE ON FUNCTION finalize_match_v2(JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION claim_match_outbox_v2(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION complete_match_outbox_v2(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION prune_match_replay_v2(UUID) TO service_role;
