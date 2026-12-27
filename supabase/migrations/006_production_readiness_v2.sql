-- P8: 只读生产 Schema 预检。函数不写业务数据，只向 service_role 暴露布尔结果。

CREATE OR REPLACE FUNCTION hero_rush_schema_preflight_v2()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tables JSONB;
  v_routines JSONB;
  v_columns JSONB;
  v_ready BOOLEAN;
BEGIN
  v_tables := jsonb_build_object(
    'match_command_results', to_regclass('public.match_command_results') IS NOT NULL,
    'match_facts_v2', to_regclass('public.match_facts_v2') IS NOT NULL,
    'match_outbox_v2', to_regclass('public.match_outbox_v2') IS NOT NULL,
    'platform_command_receipts_v1', to_regclass('public.platform_command_receipts_v1') IS NOT NULL,
    'platform_write_audit_v1', to_regclass('public.platform_write_audit_v1') IS NOT NULL
  );

  SELECT jsonb_build_object(
    'create_match_v2', EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'create_match_v2'),
    'commit_match_command_v2', EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'commit_match_command_v2' AND pronargs = 14),
    'record_rejected_match_command_v2', EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'record_rejected_match_command_v2'),
    'finalize_match_v2', EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'finalize_match_v2'),
    'claim_match_outbox_v2', EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'claim_match_outbox_v2'),
    'complete_match_outbox_v2', EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'complete_match_outbox_v2'),
    'prune_match_replay_v2', EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'prune_match_replay_v2'),
    'execute_platform_command_v1', EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'execute_platform_command_v1')
  ) INTO v_routines;

  SELECT jsonb_build_object(
    'matches.recovery_status', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'matches' AND column_name = 'recovery_status'),
    'matches.current_state_hash', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'matches' AND column_name = 'current_state_hash'),
    'matches.setup', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'matches' AND column_name = 'setup'),
    'decks.version', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'decks' AND column_name = 'version'),
    'users.version', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'version')
  ) INTO v_columns;

  SELECT bool_and(value::BOOLEAN) INTO v_ready
  FROM jsonb_each(v_tables || v_routines || v_columns);

  RETURN jsonb_build_object(
    'schemaVersion', 1,
    'ready', COALESCE(v_ready, FALSE),
    'checkedAt', NOW(),
    'tables', v_tables,
    'routines', v_routines,
    'columns', v_columns
  );
END;
$$;

REVOKE ALL ON FUNCTION hero_rush_schema_preflight_v2() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hero_rush_schema_preflight_v2() TO service_role;
