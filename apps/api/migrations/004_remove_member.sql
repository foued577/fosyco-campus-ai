-- Retrait d'un membre d'un établissement : supprime son appartenance ET toutes ses données
-- pédagogiques dans cet établissement (son compte global et ses autres espaces sont conservés).
-- Réservé à un administrateur de l'établissement concerné (ou au Super Admin).
CREATE OR REPLACE FUNCTION tenant_remove_member(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (app_is_super() OR (app_tenant_id() = p_tenant AND app_role() = 'admin')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_user = app_user_id() THEN RAISE EXCEPTION 'cannot_modify_self' USING ERRCODE = 'P0001'; END IF;
  DELETE FROM simulations WHERE tenant_id = p_tenant AND student_user_id = p_user;
  DELETE FROM assignments WHERE tenant_id = p_tenant AND student_user_id = p_user;
  DELETE FROM project_analyses WHERE tenant_id = p_tenant AND student_user_id = p_user;
  DELETE FROM goals WHERE tenant_id = p_tenant AND student_user_id = p_user;
  DELETE FROM student_profiles WHERE tenant_id = p_tenant AND user_id = p_user;
  DELETE FROM student_documents WHERE tenant_id = p_tenant AND user_id = p_user;
  DELETE FROM coach_students WHERE tenant_id = p_tenant AND (student_user_id = p_user OR coach_user_id = p_user);
  UPDATE sessions SET tenant_id = NULL WHERE user_id = p_user AND tenant_id = p_tenant;
  DELETE FROM memberships WHERE tenant_id = p_tenant AND user_id = p_user;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO audit_logs (tenant_id, actor_user_id, action, target) VALUES (p_tenant, app_user_id(), 'member.removed', p_user::text);
  RETURN true;
END $$;
GRANT EXECUTE ON FUNCTION tenant_remove_member(uuid, uuid) TO fosyco_app;
