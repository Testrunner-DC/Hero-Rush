-- Read-only report. Use on a restored copy with an operator role; no payloads or identities.
WITH candidates AS MATERIALIZED (
  SELECT match_id, reason FROM run_match_replay_retention_v2(false, 50)
), sizes AS (
  SELECT relname, pg_total_relation_size(oid) AS allocated
  FROM pg_class WHERE relnamespace='public'::regnamespace
    AND relname IN ('matches','match_events','match_command_results','match_snapshots',
                    'match_facts_v2','match_outbox_v2','match_replay_holds_v2')
), payloads AS (
  SELECT pg_column_size(m.setup)::bigint + pg_column_size(m.final_state) AS bytes
    FROM matches m JOIN candidates c ON c.match_id=m.id
  UNION ALL SELECT pg_column_size(e) FROM match_events e JOIN candidates c USING(match_id)
  UNION ALL SELECT pg_column_size(s) FROM match_snapshots s JOIN candidates c USING(match_id)
  UNION ALL SELECT pg_column_size(r) FROM match_command_results r JOIN candidates c USING(match_id)
)
SELECT (SELECT jsonb_object_agg(relname,allocated) FROM sizes) AS relation_bytes,
       (SELECT count(*)::int FROM candidates) AS preview_count,
       (SELECT count(*)::int FROM candidates WHERE reason='older_than_7_days') AS expired,
       (SELECT coalesce(sum(bytes),0)::bigint FROM payloads) AS estimated_payload_bytes,
       (SELECT count(*)::int FROM match_facts_v2) AS facts,
       (SELECT count(*)::int FROM match_outbox_v2 WHERE processed_at IS NULL) AS pending_events,
       (SELECT count(DISTINCT match_id)::int FROM match_replay_holds_v2 WHERE released_at IS NULL) AS open_holds,
       (SELECT count(*)::int FROM matches WHERE recovery_status='quarantined') AS quarantined;
