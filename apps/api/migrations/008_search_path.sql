-- Fige le search_path des fonctions signalées par l'analyseur de sécurité Supabase
-- (lint 0011 function_search_path_mutable). Empêche qu'un objet homonyme placé
-- dans un autre schéma ne soit résolu à la place des objets attendus.
ALTER FUNCTION app_user_id() SET search_path = pg_catalog, public;
ALTER FUNCTION app_tenant_id() SET search_path = pg_catalog, public;
ALTER FUNCTION app_role() SET search_path = pg_catalog, public;
ALTER FUNCTION app_is_super() SET search_path = pg_catalog, public;
ALTER FUNCTION app_is_staff() SET search_path = pg_catalog, public;
ALTER FUNCTION guard_users_update() SET search_path = pg_catalog, public;
ALTER FUNCTION guard_tenants_update() SET search_path = pg_catalog, public;
ALTER FUNCTION guard_evaluations_update() SET search_path = pg_catalog, public;
