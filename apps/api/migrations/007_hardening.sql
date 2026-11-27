-- Durcissement pour les hébergeurs gérés (Supabase, etc.) et pour tout déploiement :
-- 1. Les fonctions sont exécutables par PUBLIC par défaut dans PostgreSQL. Sur Supabase, l'API de
--    données (PostgREST) les exposerait aux rôles anon/authenticated : auth_find_user renverrait
--    des empreintes de mots de passe. On retire ce droit et on ne l'accorde qu'au rôle applicatif.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO fosyco_app;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO fosyco_app;

-- 2. Rôles de l'API de données Supabase (s'ils existent) : aucun accès aux objets FoSyCo.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
    END IF;
  END LOOP;
END $$;

-- 3. Garde-fous colonne : ils s'appliquent dès que la requête s'exécute sous le rôle applicatif,
--    que la connexion soit directe (fosyco_app) ou via SET ROLE (pooler). Les fonctions
--    SECURITY DEFINER de confiance s'exécutent sous le rôle propriétaire et ne sont pas bloquées.
CREATE OR REPLACE FUNCTION guard_users_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app_is_super() AND current_user = 'fosyco_app' THEN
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

CREATE OR REPLACE FUNCTION guard_tenants_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app_is_super() AND current_user = 'fosyco_app' THEN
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
