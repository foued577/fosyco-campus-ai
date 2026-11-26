-- Purge RGPD : supprime les entretiens (messages, rapports en cascade) et analyses plus anciens
-- que la durée de conservation définie par chaque établissement (settings.data_retention_days).
-- Exécutée quotidiennement par l'API. Renvoie le nombre d'entretiens supprimés.
CREATE OR REPLACE FUNCTION purge_expired_data() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int := 0; t record; c int;
BEGIN
  FOR t IN SELECT id, (settings->>'data_retention_days')::int AS days FROM tenants
            WHERE settings ? 'data_retention_days' AND settings->>'data_retention_days' ~ '^[0-9]+$' LOOP
    DELETE FROM simulations WHERE tenant_id = t.id AND started_at < now() - make_interval(days => t.days);
    GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
    DELETE FROM project_analyses WHERE tenant_id = t.id AND created_at < now() - make_interval(days => t.days);
    IF c > 0 THEN INSERT INTO audit_logs (tenant_id, action, meta) VALUES (t.id, 'retention.purged', jsonb_build_object('simulations', c, 'days', t.days)); END IF;
  END LOOP;
  -- Hygiène : sessions expirées, jetons de réinitialisation utilisés ou expirés
  DELETE FROM sessions WHERE expires_at < now() - interval '1 day' OR revoked_at < now() - interval '1 day';
  DELETE FROM password_resets WHERE expires_at < now() - interval '1 day';
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION purge_expired_data() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_expired_data() TO fosyco_app;
