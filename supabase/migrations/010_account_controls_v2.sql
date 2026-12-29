BEGIN;
CREATE TABLE public.account_recovery_v2 (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  digest text NOT NULL UNIQUE CHECK (length(digest)=64),
  expires_at timestamptz NOT NULL
);
CREATE TABLE public.access_audit_v2 (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text NOT NULL, action text NOT NULL, target text NOT NULL,
  reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.match_maintenance_v2 (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  notice text NOT NULL DEFAULT '' CHECK (length(notice)<=160)
);
INSERT INTO public.match_maintenance_v2 DEFAULT VALUES;
ALTER TABLE public.account_recovery_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_audit_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_maintenance_v2 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_recovery_v2,public.access_audit_v2,public.match_maintenance_v2
  FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.account_recovery_v2 TO service_role;
GRANT SELECT,INSERT ON public.access_audit_v2 TO service_role;
GRANT SELECT,UPDATE ON public.match_maintenance_v2 TO service_role;

-- Consume under one DELETE lock; only a digest is stored. Never expose recovery rows to players.
CREATE FUNCTION public.take_recovery_v2(p_digest text) RETURNS uuid
LANGUAGE sql SET search_path=public AS $$
  DELETE FROM public.account_recovery_v2 WHERE digest=p_digest AND expires_at>now() RETURNING user_id
$$;
REVOKE ALL ON FUNCTION public.take_recovery_v2(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.take_recovery_v2(text) TO service_role;

ALTER FUNCTION public.hero_rush_schema_preflight_v2() RENAME TO hero_rush_schema_preflight_issues_v2;
REVOKE ALL ON FUNCTION public.hero_rush_schema_preflight_issues_v2() FROM service_role;
CREATE FUNCTION public.hero_rush_schema_preflight_v2()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  WITH prev AS (SELECT hero_rush_schema_preflight_issues_v2() AS r),
  checks AS (SELECT jsonb_build_object(
    'account_recovery_v2',to_regclass('public.account_recovery_v2') IS NOT NULL,
    'access_audit_v2',to_regclass('public.access_audit_v2') IS NOT NULL,
    'match_maintenance_v2',EXISTS(SELECT 1 FROM public.match_maintenance_v2 WHERE singleton)
  ) AS t, to_regprocedure('public.take_recovery_v2(text)') IS NOT NULL AS fn)
  SELECT r || jsonb_build_object('ready',(r->>'ready')::boolean AND fn AND
    (SELECT bool_and(value::boolean) FROM jsonb_each(t)),
    'tables',(r->'tables') || t,'routines',(r->'routines') || jsonb_build_object('take_recovery_v2',fn))
  FROM prev CROSS JOIN checks
$$;
REVOKE ALL ON FUNCTION public.hero_rush_schema_preflight_v2() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hero_rush_schema_preflight_v2() TO service_role;
COMMIT;
