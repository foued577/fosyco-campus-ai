-- FoSyCo Campus AI — schéma principal
-- Exécuté par le rôle propriétaire (fosyco_owner). L'application se connecte avec
-- le rôle fosyco_app, soumis à la Row Level Security (RLS) sur toutes les tables
-- contenant des données d'établissement.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;

-- ---------------------------------------------------------------------------
-- Contexte de requête : positionné par l'API au début de chaque transaction
--   app.user_id   : utilisateur authentifié
--   app.tenant_id : établissement actif
--   app.role      : rôle dans l'établissement (admin | collaborator | student)
--   app.is_super  : 'on' si Super Admin FoSyCo
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app_role() RETURNS text LANGUAGE sql STABLE AS
$$ SELECT coalesce(nullif(current_setting('app.role', true), ''), 'none') $$;
CREATE OR REPLACE FUNCTION app_is_super() RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT coalesce(current_setting('app.is_super', true), '') = 'on' $$;
CREATE OR REPLACE FUNCTION app_is_staff() RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT app_role() IN ('admin', 'collaborator') $$;

-- ---------------------------------------------------------------------------
-- Offres commerciales (globales)
-- ---------------------------------------------------------------------------
CREATE TABLE plans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text UNIQUE NOT NULL,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  limits      jsonb NOT NULL DEFAULT '{}'::jsonb,   -- max_students, max_staff, monthly_simulations
  features    jsonb NOT NULL DEFAULT '{}'::jsonb,   -- voice, avatar, white_label, custom_scenarios, ...
  is_active   boolean NOT NULL DEFAULT true,
  sort_order  int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Établissements (tenants)
-- ---------------------------------------------------------------------------
CREATE TABLE tenants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        citext UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  name        text NOT NULL,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  plan_id     uuid REFERENCES plans(id),
  quota_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  feature_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  branding    jsonb NOT NULL DEFAULT '{}'::jsonb,   -- logo, couleurs, messages, etc.
  settings    jsonb NOT NULL DEFAULT '{}'::jsonb,   -- langues, paramètres pédagogiques, confidentialité
  contact     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE licenses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id     uuid NOT NULL REFERENCES plans(id),
  starts_at   date NOT NULL,
  ends_at     date,
  seats       int,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
  notes       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Utilisateurs et appartenances
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext UNIQUE NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  locale        text NOT NULL DEFAULT 'fr' CHECK (locale IN ('fr', 'en', 'ar')),
  is_super_admin boolean NOT NULL DEFAULT false,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  failed_logins int NOT NULL DEFAULT 0,
  locked_until  timestamptz,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('admin', 'collaborator', 'student')),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
CREATE INDEX ON memberships (user_id);

-- Collaborateur ↔ étudiants suivis (détermine l'accès aux rapports)
CREATE TABLE coach_students (
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  coach_user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, coach_user_id, student_user_id)
);

CREATE TABLE invitations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email       citext NOT NULL,
  role        text NOT NULL CHECK (role IN ('admin', 'collaborator', 'student')),
  token_hash  text UNIQUE NOT NULL,
  invited_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  coach_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at  timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON invitations (tenant_id);

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text UNIQUE NOT NULL,
  tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
  ip          text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz
);
CREATE INDEX ON sessions (user_id);

CREATE TABLE password_resets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text UNIQUE NOT NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE consents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('privacy_policy', 'microphone', 'audio_retention', 'documents', 'share_with_staff')),
  granted     boolean NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON consents (user_id, kind, created_at DESC);

-- ---------------------------------------------------------------------------
-- Pédagogie
-- ---------------------------------------------------------------------------
CREATE TABLE student_profiles (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  completed   boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON student_profiles (tenant_id);

CREATE TABLE student_documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename    text NOT NULL,
  mime_type   text NOT NULL,
  size_bytes  int NOT NULL,
  extracted_text text NOT NULL DEFAULT '',
  content     bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE scenarios (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,   -- NULL = bibliothèque FoSyCo
  code        text NOT NULL,
  category    text NOT NULL CHECK (category IN ('classic', 'study_project', 'atypical', 'hard_questions', 'professional', 'practical', 'pressure', 'full', 'custom')),
  title       jsonb NOT NULL,          -- {fr, en, ar}
  description jsonb NOT NULL DEFAULT '{}'::jsonb,
  objectives  text[] NOT NULL DEFAULT '{}',
  focus_topics text[] NOT NULL DEFAULT '{}',
  interviewer_guidance text NOT NULL DEFAULT '',
  default_level text NOT NULL DEFAULT 'intermediate' CHECK (default_level IN ('beginner', 'intermediate', 'advanced', 'expert')),
  max_questions int NOT NULL DEFAULT 10 CHECK (max_questions BETWEEN 3 AND 40),
  is_active   boolean NOT NULL DEFAULT true,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX scenarios_code_global ON scenarios (code) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX scenarios_code_tenant ON scenarios (tenant_id, code) WHERE tenant_id IS NOT NULL;

CREATE TABLE assignments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  scenario_id uuid NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level       text NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced', 'expert')),
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  due_at      date,
  note        text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON assignments (tenant_id, student_user_id);

CREATE TABLE simulations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scenario_id uuid NOT NULL REFERENCES scenarios(id),
  assignment_id uuid REFERENCES assignments(id) ON DELETE SET NULL,
  level       text NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced', 'expert')),
  mode        text NOT NULL CHECK (mode IN ('text', 'voice', 'avatar')),
  status      text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'abandoned')),
  interviewer jsonb NOT NULL DEFAULT '{}'::jsonb,   -- personnage fictif choisi
  model       text,
  question_count int NOT NULL DEFAULT 0,
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz
);
CREATE INDEX ON simulations (tenant_id, student_user_id, started_at DESC);

CREATE TABLE messages (
  id          bigserial PRIMARY KEY,
  simulation_id uuid NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('interviewer', 'student')),
  content     text NOT NULL,
  input_mode  text NOT NULL DEFAULT 'text' CHECK (input_mode IN ('text', 'voice')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON messages (simulation_id, id);

CREATE TABLE evaluations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  simulation_id uuid UNIQUE NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  overall_score int CHECK (overall_score BETWEEN 0 AND 100),
  criteria    jsonb NOT NULL DEFAULT '[]'::jsonb,
  report      jsonb NOT NULL DEFAULT '{}'::jsonb,
  model       text,
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON evaluations (tenant_id, student_user_id);

CREATE TABLE project_analyses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  result      jsonb NOT NULL,
  model       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE goals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       text NOT NULL,
  criterion   text,
  target_score int CHECK (target_score BETWEEN 0 AND 100),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'achieved', 'archived')),
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE resources (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,   -- NULL = ressource FoSyCo
  kind        text NOT NULL CHECK (kind IN ('official', 'pedagogical')),
  title       text NOT NULL,
  url         text,
  body        text NOT NULL DEFAULT '',
  locale      text NOT NULL DEFAULT 'fr',
  country     text,
  is_published boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Commercial, usage, audit
-- ---------------------------------------------------------------------------
CREATE TABLE sales_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('demo', 'account', 'other')),
  organization text NOT NULL,
  contact_name text NOT NULL,
  email       citext NOT NULL,
  phone       text,
  country     text,
  students_estimate int,
  message     text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'won', 'lost', 'archived')),
  internal_notes text NOT NULL DEFAULT '',
  tenant_id   uuid REFERENCES tenants(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE usage_events (
  id          bigserial PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  kind        text NOT NULL,   -- simulation_started, ai_tokens, stt_seconds, tts_chars, evaluation
  quantity    numeric NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON usage_events (tenant_id, kind, created_at);

CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  target      text,
  meta        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_logs (tenant_id, created_at DESC);

-- ===========================================================================
-- ROW LEVEL SECURITY
-- ===========================================================================

-- Peut-on voir les données pédagogiques d'un étudiant donné ?
--  - l'étudiant lui-même
--  - un admin de l'établissement
--  - un collaborateur qui le suit, ou tous les collaborateurs si l'établissement l'autorise
--  - le Super Admin
CREATE OR REPLACE FUNCTION can_access_student(p_tenant uuid, p_student uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT app_is_super()
      OR (p_tenant = app_tenant_id() AND (
            p_student = app_user_id()
         OR app_role() = 'admin'
         OR (app_role() = 'collaborator' AND (
               EXISTS (SELECT 1 FROM coach_students c
                        WHERE c.tenant_id = p_tenant AND c.coach_user_id = app_user_id()
                          AND c.student_user_id = p_student)
            OR coalesce((SELECT (t.settings->>'collaborators_see_all')::boolean FROM tenants t WHERE t.id = p_tenant), false)
         ))
      ))
$$;

ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY plans_read ON plans FOR SELECT USING (true);
CREATE POLICY plans_write ON plans FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenants_read ON tenants FOR SELECT USING (app_is_super() OR id = app_tenant_id());
CREATE POLICY tenants_super ON tenants FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());
CREATE POLICY tenants_admin_update ON tenants FOR UPDATE
  USING (id = app_tenant_id() AND app_role() = 'admin')
  WITH CHECK (id = app_tenant_id() AND app_role() = 'admin');

ALTER TABLE licenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY licenses_read ON licenses FOR SELECT USING (app_is_super() OR (tenant_id = app_tenant_id() AND app_role() = 'admin'));
CREATE POLICY licenses_super ON licenses FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY users_read ON users FOR SELECT USING (
  app_is_super() OR id = app_user_id()
  OR (app_is_staff() AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.tenant_id = app_tenant_id()))
);
CREATE POLICY users_self_update ON users FOR UPDATE USING (id = app_user_id() OR app_is_super()) WITH CHECK (id = app_user_id() OR app_is_super());
CREATE POLICY users_super_all ON users FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY memberships_read ON memberships FOR SELECT USING (
  app_is_super() OR user_id = app_user_id() OR (tenant_id = app_tenant_id() AND app_is_staff())
);
CREATE POLICY memberships_admin ON memberships FOR ALL
  USING (app_is_super() OR (tenant_id = app_tenant_id() AND app_role() = 'admin'))
  WITH CHECK (app_is_super() OR (tenant_id = app_tenant_id() AND app_role() = 'admin'));
-- Un collaborateur ne peut gérer que des comptes étudiants
CREATE POLICY memberships_collab ON memberships FOR UPDATE
  USING (tenant_id = app_tenant_id() AND app_role() = 'collaborator' AND role = 'student')
  WITH CHECK (tenant_id = app_tenant_id() AND app_role() = 'collaborator' AND role = 'student');

ALTER TABLE coach_students ENABLE ROW LEVEL SECURITY;
CREATE POLICY coach_read ON coach_students FOR SELECT USING (app_is_super() OR (tenant_id = app_tenant_id() AND (app_is_staff() OR student_user_id = app_user_id())));
CREATE POLICY coach_write ON coach_students FOR ALL
  USING (app_is_super() OR (tenant_id = app_tenant_id() AND app_is_staff()))
  WITH CHECK (app_is_super() OR (tenant_id = app_tenant_id() AND app_is_staff()));

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY invitations_staff ON invitations FOR ALL
  USING (app_is_super() OR (tenant_id = app_tenant_id() AND (app_role() = 'admin' OR (app_role() = 'collaborator' AND role = 'student'))))
  WITH CHECK (app_is_super() OR (tenant_id = app_tenant_id() AND (app_role() = 'admin' OR (app_role() = 'collaborator' AND role = 'student'))));

ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY sessions_self ON sessions FOR ALL USING (user_id = app_user_id() OR app_is_super()) WITH CHECK (user_id = app_user_id() OR app_is_super());

ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;  -- accès uniquement via fonctions SECURITY DEFINER

ALTER TABLE consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY consents_self ON consents FOR ALL USING (user_id = app_user_id() OR app_is_super()) WITH CHECK (user_id = app_user_id());

ALTER TABLE student_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_read ON student_profiles FOR SELECT USING (can_access_student(tenant_id, user_id));
CREATE POLICY profiles_write ON student_profiles FOR ALL
  USING (user_id = app_user_id() AND tenant_id = app_tenant_id())
  WITH CHECK (user_id = app_user_id() AND tenant_id = app_tenant_id());

ALTER TABLE student_documents ENABLE ROW LEVEL SECURITY;
-- Documents personnels : visibles uniquement par l'étudiant (et suppression par Super Admin)
CREATE POLICY documents_self ON student_documents FOR ALL
  USING ((user_id = app_user_id() AND tenant_id = app_tenant_id()) OR app_is_super())
  WITH CHECK (user_id = app_user_id() AND tenant_id = app_tenant_id());

ALTER TABLE scenarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY scenarios_read ON scenarios FOR SELECT USING (app_is_super() OR tenant_id IS NULL OR tenant_id = app_tenant_id());
CREATE POLICY scenarios_global_write ON scenarios FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());
CREATE POLICY scenarios_tenant_write ON scenarios FOR ALL
  USING (tenant_id = app_tenant_id() AND app_is_staff())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_staff());

ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY assignments_read ON assignments FOR SELECT USING (can_access_student(tenant_id, student_user_id));
CREATE POLICY assignments_write ON assignments FOR ALL
  USING (tenant_id = app_tenant_id() AND app_is_staff() AND can_access_student(tenant_id, student_user_id))
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_staff() AND can_access_student(tenant_id, student_user_id));
CREATE POLICY assignments_student_done ON assignments FOR UPDATE
  USING (tenant_id = app_tenant_id() AND student_user_id = app_user_id())
  WITH CHECK (tenant_id = app_tenant_id() AND student_user_id = app_user_id());

ALTER TABLE simulations ENABLE ROW LEVEL SECURITY;
CREATE POLICY simulations_read ON simulations FOR SELECT USING (can_access_student(tenant_id, student_user_id));
CREATE POLICY simulations_own ON simulations FOR ALL
  USING ((tenant_id = app_tenant_id() AND student_user_id = app_user_id()) OR app_is_super())
  WITH CHECK (tenant_id = app_tenant_id() AND student_user_id = app_user_id());

ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY messages_read ON messages FOR SELECT USING (can_access_student(tenant_id, student_user_id));
CREATE POLICY messages_own ON messages FOR ALL
  USING ((tenant_id = app_tenant_id() AND student_user_id = app_user_id()) OR app_is_super())
  WITH CHECK (tenant_id = app_tenant_id() AND student_user_id = app_user_id());

ALTER TABLE evaluations ENABLE ROW LEVEL SECURITY;
CREATE POLICY evaluations_read ON evaluations FOR SELECT USING (can_access_student(tenant_id, student_user_id));
CREATE POLICY evaluations_own ON evaluations FOR ALL
  USING ((tenant_id = app_tenant_id() AND student_user_id = app_user_id()) OR app_is_super())
  WITH CHECK (tenant_id = app_tenant_id() AND student_user_id = app_user_id());

ALTER TABLE project_analyses ENABLE ROW LEVEL SECURITY;
CREATE POLICY analyses_read ON project_analyses FOR SELECT USING (can_access_student(tenant_id, student_user_id));
CREATE POLICY analyses_own ON project_analyses FOR ALL
  USING ((tenant_id = app_tenant_id() AND student_user_id = app_user_id()) OR app_is_super())
  WITH CHECK (tenant_id = app_tenant_id() AND student_user_id = app_user_id());

ALTER TABLE goals ENABLE ROW LEVEL SECURITY;
CREATE POLICY goals_read ON goals FOR SELECT USING (can_access_student(tenant_id, student_user_id));
CREATE POLICY goals_write ON goals FOR ALL
  USING (tenant_id = app_tenant_id() AND can_access_student(tenant_id, student_user_id))
  WITH CHECK (tenant_id = app_tenant_id() AND can_access_student(tenant_id, student_user_id));

ALTER TABLE resources ENABLE ROW LEVEL SECURITY;
CREATE POLICY resources_read ON resources FOR SELECT USING (app_is_super() OR tenant_id IS NULL OR tenant_id = app_tenant_id());
CREATE POLICY resources_global ON resources FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());
CREATE POLICY resources_tenant ON resources FOR ALL
  USING (tenant_id = app_tenant_id() AND app_role() = 'admin')
  WITH CHECK (tenant_id = app_tenant_id() AND app_role() = 'admin');

ALTER TABLE sales_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY sales_super ON sales_requests FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());

ALTER TABLE usage_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY usage_read ON usage_events FOR SELECT USING (app_is_super() OR (tenant_id = app_tenant_id() AND app_is_staff()));
CREATE POLICY usage_insert ON usage_events FOR INSERT WITH CHECK (app_is_super() OR tenant_id = app_tenant_id());

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_read ON audit_logs FOR SELECT USING (app_is_super() OR (tenant_id = app_tenant_id() AND app_role() = 'admin'));
CREATE POLICY audit_insert ON audit_logs FOR INSERT WITH CHECK (app_is_super() OR tenant_id = app_tenant_id() OR tenant_id IS NULL);

-- ===========================================================================
-- Fonctions d'authentification (avant qu'un contexte utilisateur n'existe)
-- Elles s'exécutent avec les droits du propriétaire et exposent le strict minimum.
-- ===========================================================================
CREATE OR REPLACE FUNCTION auth_find_user(p_email citext)
RETURNS TABLE (id uuid, password_hash text, status text, locked_until timestamptz, is_super_admin boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id, password_hash, status, locked_until, is_super_admin FROM users WHERE email = p_email
$$;

CREATE OR REPLACE FUNCTION auth_record_login(p_user uuid, p_success boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_success THEN
    UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = p_user;
  ELSE
    UPDATE users SET failed_logins = failed_logins + 1,
      locked_until = CASE WHEN failed_logins + 1 >= 8 THEN now() + interval '15 minutes' ELSE locked_until END
    WHERE id = p_user;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION auth_create_session(p_user uuid, p_token_hash text, p_tenant uuid, p_ip text, p_ua text, p_ttl interval)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO sessions (user_id, token_hash, tenant_id, ip, user_agent, expires_at)
  VALUES (p_user, p_token_hash, p_tenant, p_ip, p_ua, now() + p_ttl) RETURNING id
$$;

CREATE OR REPLACE FUNCTION auth_resolve_session(p_token_hash text)
RETURNS TABLE (session_id uuid, user_id uuid, tenant_id uuid, is_super_admin boolean, user_status text, expires_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE sessions s SET last_seen_at = now()
    FROM users u
   WHERE s.token_hash = p_token_hash AND s.revoked_at IS NULL AND s.expires_at > now() AND u.id = s.user_id
  RETURNING s.id, s.user_id, s.tenant_id, u.is_super_admin, u.status, s.expires_at
$$;

CREATE OR REPLACE FUNCTION auth_user_memberships(p_user uuid)
RETURNS TABLE (tenant_id uuid, role text, status text, tenant_name text, tenant_slug citext, tenant_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.tenant_id, m.role, m.status, t.name, t.slug, t.status
    FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = p_user
$$;

-- Lecture publique d'une invitation (pour afficher la page d'acceptation)
CREATE OR REPLACE FUNCTION invite_peek(p_token_hash text)
RETURNS TABLE (invitation_id uuid, email citext, role text, tenant_id uuid, tenant_name text, tenant_branding jsonb, user_exists boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.id, i.email, i.role, i.tenant_id, t.name, t.branding,
         EXISTS (SELECT 1 FROM users u WHERE u.email = i.email)
    FROM invitations i JOIN tenants t ON t.id = i.tenant_id
   WHERE i.token_hash = p_token_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL
     AND i.expires_at > now() AND t.status = 'active'
$$;

-- Acceptation : crée le compte si nécessaire (hash fourni par l'API) et l'appartenance.
CREATE OR REPLACE FUNCTION invite_accept(p_token_hash text, p_display_name text, p_password_hash text, p_locale text, p_existing_user uuid)
RETURNS TABLE (user_id uuid, tenant_id uuid, role text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE inv invitations%ROWTYPE; uid uuid;
BEGIN
  SELECT * INTO inv FROM invitations WHERE token_hash = p_token_hash
     AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invitation_invalid' USING ERRCODE = 'P0001'; END IF;

  SELECT id INTO uid FROM users WHERE email = inv.email;
  IF uid IS NULL THEN
    IF p_password_hash IS NULL THEN RAISE EXCEPTION 'password_required' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO users (email, password_hash, display_name, locale)
      VALUES (inv.email, p_password_hash, p_display_name, coalesce(p_locale, 'fr')) RETURNING id INTO uid;
  ELSIF p_existing_user IS DISTINCT FROM uid THEN
    -- Un compte existe déjà : il faut être connecté avec ce compte pour accepter.
    RAISE EXCEPTION 'login_required' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO memberships (tenant_id, user_id, role) VALUES (inv.tenant_id, uid, inv.role)
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = 'active';
  IF inv.coach_user_id IS NOT NULL AND inv.role = 'student' THEN
    INSERT INTO coach_students (tenant_id, coach_user_id, student_user_id)
      VALUES (inv.tenant_id, inv.coach_user_id, uid) ON CONFLICT DO NOTHING;
  END IF;
  UPDATE invitations SET accepted_at = now() WHERE id = inv.id;
  INSERT INTO audit_logs (tenant_id, actor_user_id, action, target) VALUES (inv.tenant_id, uid, 'invitation.accepted', inv.id::text);
  RETURN QUERY SELECT uid, inv.tenant_id, inv.role;
END $$;

CREATE OR REPLACE FUNCTION public_create_sales_request(p_kind text, p_org text, p_name text, p_email citext, p_phone text, p_country text, p_students int, p_message text)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO sales_requests (kind, organization, contact_name, email, phone, country, students_estimate, message)
  VALUES (p_kind, p_org, p_name, p_email, p_phone, p_country, p_students, p_message) RETURNING id
$$;

CREATE OR REPLACE FUNCTION public_tenant_branding(p_slug citext)
RETURNS TABLE (id uuid, name text, slug citext, branding jsonb, languages jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id, name, slug, branding, coalesce(settings->'languages', '["fr","en","ar"]'::jsonb)
    FROM tenants WHERE slug = p_slug AND status = 'active'
$$;

CREATE OR REPLACE FUNCTION auth_create_password_reset(p_email citext, p_token_hash text)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO password_resets (user_id, token_hash, expires_at)
  SELECT id, p_token_hash, now() + interval '1 hour' FROM users WHERE email = p_email AND status = 'active'
  RETURNING user_id
$$;

CREATE OR REPLACE FUNCTION auth_consume_password_reset(p_token_hash text, p_password_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r password_resets%ROWTYPE;
BEGIN
  SELECT * INTO r FROM password_resets WHERE token_hash = p_token_hash AND used_at IS NULL AND expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE password_resets SET used_at = now() WHERE id = r.id;
  UPDATE users SET password_hash = p_password_hash, failed_logins = 0, locked_until = NULL, updated_at = now() WHERE id = r.user_id;
  UPDATE sessions SET revoked_at = now() WHERE user_id = r.user_id AND revoked_at IS NULL;
  RETURN true;
END $$;

-- Droits du rôle applicatif
GRANT USAGE ON SCHEMA public TO fosyco_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO fosyco_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO fosyco_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO fosyco_app;
