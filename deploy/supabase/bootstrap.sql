-- FoSyCo Campus AI — initialisation d'un projet Supabase (à exécuter UNE FOIS dans le SQL Editor).
-- Aucun mot de passe à choisir : le rôle applicatif ne se connecte jamais directement (NOLOGIN),
-- l'API l'endosse dans chaque transaction. Les migrations s'appliquent ensuite au démarrage de l'API.

-- Rôle applicatif : soumis à la Row Level Security (jamais BYPASSRLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fosyco_app') THEN
    CREATE ROLE fosyco_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

-- Permet à l'API, connectée via le pooler avec le rôle postgres, d'endosser fosyco_app
-- dans chaque transaction (SET LOCAL ROLE) : la RLS s'applique alors intégralement.
GRANT fosyco_app TO postgres;
GRANT USAGE ON SCHEMA public TO fosyco_app;

-- Les objets FoSyCo ne doivent pas être exposés par l'API de données Supabase.
-- (La migration 007 révoque aussi ces droits ; désactivez en plus « Data API » dans les réglages.)
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
