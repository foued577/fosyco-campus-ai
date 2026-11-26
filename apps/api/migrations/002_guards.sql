-- Garde-fous au niveau colonne : la RLS filtre les lignes, ces déclencheurs
-- empêchent l'élévation de privilèges sur les colonnes sensibles.

CREATE OR REPLACE FUNCTION guard_users_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- current_user <> session_user : appel depuis une fonction SECURITY DEFINER de confiance
  IF NOT app_is_super() AND current_user = session_user THEN
    IF NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.failed_logins IS DISTINCT FROM OLD.failed_logins
       OR NEW.locked_until IS DISTINCT FROM OLD.locked_until THEN
      RAISE EXCEPTION 'forbidden_column_update' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER users_guard BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION guard_users_update();

CREATE OR REPLACE FUNCTION guard_tenants_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app_is_super() THEN
    IF NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
       OR NEW.quota_overrides IS DISTINCT FROM OLD.quota_overrides
       OR NEW.feature_overrides IS DISTINCT FROM OLD.feature_overrides THEN
      RAISE EXCEPTION 'forbidden_column_update' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER tenants_guard BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION guard_tenants_update();

-- Les évaluations ne peuvent pas être modifiées une fois prêtes (sauf Super Admin)
CREATE OR REPLACE FUNCTION guard_evaluations_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app_is_super() AND OLD.status = 'ready' THEN
    RAISE EXCEPTION 'evaluation_locked' USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER evaluations_guard BEFORE UPDATE ON evaluations FOR EACH ROW EXECUTE FUNCTION guard_evaluations_update();

-- Un message ne peut pas changer de simulation, d'auteur ni d'établissement,
-- et doit appartenir à une simulation du même établissement et du même étudiant.
CREATE OR REPLACE FUNCTION guard_messages_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM simulations s WHERE s.id = NEW.simulation_id
                   AND s.tenant_id = NEW.tenant_id AND s.student_user_id = NEW.student_user_id) THEN
    RAISE EXCEPTION 'message_simulation_mismatch' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER messages_guard BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION guard_messages_insert();
