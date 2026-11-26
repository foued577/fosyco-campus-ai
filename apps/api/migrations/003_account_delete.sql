-- Suppression RGPD d'un compte : supprime l'utilisateur (cascade sur profils, documents,
-- simulations, messages, évaluations, sessions, consentements). Les journaux d'audit
-- sont conservés mais anonymisés (actor_user_id passe à NULL via ON DELETE SET NULL).
-- Autorisé uniquement pour soi-même (contexte app.user_id) ou par le Super Admin.
CREATE OR REPLACE FUNCTION account_delete(p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF app_user_id() IS DISTINCT FROM p_user AND NOT app_is_super() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE id = p_user AND is_super_admin) THEN
    RAISE EXCEPTION 'super_admin_cannot_be_deleted' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO audit_logs (tenant_id, actor_user_id, action)
    SELECT tenant_id, NULL, 'account.deleted' FROM memberships WHERE user_id = p_user;
  DELETE FROM users WHERE id = p_user;
END $$;
GRANT EXECUTE ON FUNCTION account_delete(uuid) TO fosyco_app;
