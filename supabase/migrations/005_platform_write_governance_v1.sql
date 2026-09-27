-- P6: 平台写命令统一权限、幂等、版本前置、作用域和审计。

ALTER TABLE decks ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS platform_command_receipts_v1 (
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  command_id UUID NOT NULL,
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  expected_version BIGINT,
  request JSONB NOT NULL,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (actor_id, command_id)
);

CREATE TABLE IF NOT EXISTS platform_write_audit_v1 (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  command_id UUID NOT NULL,
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_id TEXT,
  before_version BIGINT,
  after_version BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (actor_id, command_id)
);

ALTER TABLE platform_command_receipts_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_write_audit_v1 ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE platform_command_receipts_v1 IS '平台写命令幂等回执；请求内容冲突时失败关闭';
COMMENT ON TABLE platform_write_audit_v1 IS '平台写入审计，不保存密码、令牌或文件正文';

CREATE OR REPLACE FUNCTION execute_platform_command_v1(
  p_command_id UUID,
  p_scope TEXT,
  p_kind TEXT,
  p_expected_version BIGINT,
  p_payload JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_receipt platform_command_receipts_v1%ROWTYPE;
  v_result JSONB;
  v_target TEXT;
  v_before BIGINT;
  v_after BIGINT;
  v_deck decks%ROWTYPE;
  v_user users%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'PLATFORM_AUTH_REQUIRED'; END IF;
  IF p_command_id IS NULL OR NULLIF(p_scope, '') IS NULL OR NULLIF(p_kind, '') IS NULL OR p_payload IS NULL THEN
    RAISE EXCEPTION 'PLATFORM_COMMAND_INCOMPLETE';
  END IF;

  SELECT * INTO v_receipt FROM platform_command_receipts_v1
  WHERE actor_id = v_actor AND command_id = p_command_id;
  IF FOUND THEN
    IF v_receipt.scope IS DISTINCT FROM p_scope
      OR v_receipt.kind IS DISTINCT FROM p_kind
      OR v_receipt.expected_version IS DISTINCT FROM p_expected_version
      OR v_receipt.request IS DISTINCT FROM p_payload THEN
      RAISE EXCEPTION 'PLATFORM_COMMAND_CONFLICT:%', p_command_id;
    END IF;
    RETURN v_receipt.result;
  END IF;

  CASE p_kind
    WHEN 'deck.create' THEN
      IF p_scope <> ('decks:' || v_actor::TEXT) THEN RAISE EXCEPTION 'PLATFORM_SCOPE_INVALID'; END IF;
      INSERT INTO decks (user_id, title, description, cards_json, is_published)
      VALUES (
        v_actor,
        LEFT(COALESCE(p_payload->>'title', ''), 120),
        LEFT(COALESCE(p_payload->>'description', ''), 2000),
        COALESCE(p_payload->>'cardsJson', '[]'),
        COALESCE((p_payload->>'isPublished')::BOOLEAN, FALSE)
      ) RETURNING * INTO v_deck;
      v_target := v_deck.id::TEXT; v_before := NULL; v_after := v_deck.version;
      v_result := to_jsonb(v_deck);

    WHEN 'deck.delete' THEN
      v_target := p_payload->>'deckId';
      IF p_scope <> ('deck:' || v_target) THEN RAISE EXCEPTION 'PLATFORM_SCOPE_INVALID'; END IF;
      SELECT * INTO v_deck FROM decks WHERE id = v_target::UUID AND user_id = v_actor FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'PLATFORM_TARGET_NOT_FOUND'; END IF;
      IF p_expected_version IS NULL OR v_deck.version <> p_expected_version THEN RAISE EXCEPTION 'PLATFORM_VERSION_CONFLICT'; END IF;
      v_before := v_deck.version; v_after := v_deck.version + 1;
      DELETE FROM decks WHERE id = v_deck.id;
      v_result := jsonb_build_object('id', v_target, 'deleted', TRUE, 'version', v_after);

    WHEN 'favorite.set' THEN
      v_target := p_payload->>'deckId';
      IF p_scope <> ('favorite:' || v_target) THEN RAISE EXCEPTION 'PLATFORM_SCOPE_INVALID'; END IF;
      IF COALESCE((p_payload->>'favorite')::BOOLEAN, FALSE) THEN
        INSERT INTO favorites (user_id, deck_id) VALUES (v_actor, v_target::UUID)
        ON CONFLICT (user_id, deck_id) DO NOTHING;
      ELSE
        DELETE FROM favorites WHERE user_id = v_actor AND deck_id = v_target::UUID;
      END IF;
      v_result := jsonb_build_object('deck_id', v_target, 'user_id', v_actor, 'favorite', COALESCE((p_payload->>'favorite')::BOOLEAN, FALSE));

    WHEN 'profile.update' THEN
      v_target := v_actor::TEXT;
      IF p_scope <> ('profile:' || v_actor::TEXT) THEN RAISE EXCEPTION 'PLATFORM_SCOPE_INVALID'; END IF;
      SELECT * INTO v_user FROM users WHERE id = v_actor FOR UPDATE;
      IF p_expected_version IS NULL OR v_user.version <> p_expected_version THEN RAISE EXCEPTION 'PLATFORM_VERSION_CONFLICT'; END IF;
      UPDATE users SET
        nickname = CASE WHEN p_payload ? 'nickname' THEN LEFT(p_payload->>'nickname', 80) ELSE nickname END,
        bio = CASE WHEN p_payload ? 'bio' THEN LEFT(p_payload->>'bio', 1000) ELSE bio END,
        version = version + 1
      WHERE id = v_actor RETURNING * INTO v_user;
      v_before := p_expected_version; v_after := v_user.version;
      v_result := to_jsonb(v_user);

    WHEN 'avatar.publish' THEN
      v_target := v_actor::TEXT;
      IF p_scope <> ('profile:' || v_actor::TEXT) THEN RAISE EXCEPTION 'PLATFORM_SCOPE_INVALID'; END IF;
      IF NULLIF(p_payload->>'avatarUrl', '') IS NULL OR NULLIF(p_payload->>'assetContentHash', '') IS NULL THEN
        RAISE EXCEPTION 'PLATFORM_AVATAR_IDENTITY_REQUIRED';
      END IF;
      SELECT * INTO v_user FROM users WHERE id = v_actor FOR UPDATE;
      IF p_expected_version IS NULL OR v_user.version <> p_expected_version THEN RAISE EXCEPTION 'PLATFORM_VERSION_CONFLICT'; END IF;
      UPDATE users SET avatar_url = p_payload->>'avatarUrl', version = version + 1
      WHERE id = v_actor RETURNING * INTO v_user;
      v_before := p_expected_version; v_after := v_user.version;
      v_result := to_jsonb(v_user);

    ELSE RAISE EXCEPTION 'PLATFORM_COMMAND_KIND_UNSUPPORTED:%', p_kind;
  END CASE;

  INSERT INTO platform_command_receipts_v1 (
    actor_id, command_id, scope, kind, expected_version, request, result
  ) VALUES (v_actor, p_command_id, p_scope, p_kind, p_expected_version, p_payload, v_result);
  INSERT INTO platform_write_audit_v1 (
    actor_id, command_id, scope, kind, target_id, before_version, after_version
  ) VALUES (v_actor, p_command_id, p_scope, p_kind, v_target, v_before, v_after);
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION execute_platform_command_v1(UUID, TEXT, TEXT, BIGINT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_platform_command_v1(UUID, TEXT, TEXT, BIGINT, JSONB) TO authenticated;
