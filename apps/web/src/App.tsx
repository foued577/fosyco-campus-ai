import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { I18nProvider, useI18n } from './lib/i18n';
import { AuthProvider, useAuth } from './lib/auth';
import { applyBranding, useTheme } from './lib/theme';
import { AppShell } from './components/Chrome';
import { Loading, Notice } from './components/ui';
import Landing from './pages/public/Landing';
import { Login, ForgotPassword, ResetPassword, Invite } from './pages/public/Auth';
import { Privacy, LegalNotice } from './pages/public/Legal';

// Pages authentifiées chargées à la demande (bundle initial léger pour le site vitrine)
const StudentDashboard = lazy(() => import('./pages/student/Dashboard'));
const AvatarQa = lazy(() => import('./pages/qa/AvatarQa'));
/** Contrôle qualité des avatars : prévisualisations Cloudflare et développement local uniquement */
const QA_HOST = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || /^[0-9a-z-]+\.fosyco-campus-ai\.pages\.dev$/.test(window.location.hostname));
const Profile = lazy(() => import('./pages/student/Profile'));
const Practice = lazy(() => import('./pages/student/Practice'));
const Room = lazy(() => import('./pages/student/Room'));
const Report = lazy(() => import('./pages/student/Report'));
const History = lazy(() => import('./pages/student/History'));
const Progress = lazy(() => import('./pages/student/Progress'));
const Analyzer = lazy(() => import('./pages/student/Analyzer'));
const Resources = lazy(() => import('./pages/student/Resources'));
const Settings = lazy(() => import('./pages/student/Settings'));
const StaffDashboard = lazy(() => import('./pages/staff/Dashboard'));
const Members = lazy(() => import('./pages/staff/Members'));
const StudentDetail = lazy(() => import('./pages/staff/StudentDetail'));
const Scenarios = lazy(() => import('./pages/staff/Scenarios'));
const Assignments = lazy(() => import('./pages/staff/Assignments'));
const Branding = lazy(() => import('./pages/staff/Branding'));
const Audit = lazy(() => import('./pages/staff/Audit'));
const SuperOverview = lazy(() => import('./pages/super/Overview'));
const Tenants = lazy(() => import('./pages/super/Tenants'));
const TenantDetail = lazy(() => import('./pages/super/TenantDetail'));
const SuperMisc = { Plans: lazy(() => import('./pages/super/Misc').then((m) => ({ default: m.Plans }))), Users: lazy(() => import('./pages/super/Misc').then((m) => ({ default: m.Users }))), Sales: lazy(() => import('./pages/super/Misc').then((m) => ({ default: m.Sales }))), Resources: lazy(() => import('./pages/super/Misc').then((m) => ({ default: m.GlobalResources }))) };

function Guard({ children, roles, superOnly }: { children: ReactNode; roles?: ('student' | 'admin' | 'collaborator')[]; superOnly?: boolean }) {
  const { me, loading } = useAuth();
  if (loading) return <Loading />;
  if (!me) return <Navigate to="/login" replace />;
  if (superOnly && !me.isSuper) return <Navigate to="/app" replace />;
  if (roles && (!me.role || !roles.includes(me.role))) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

/** Applique la marque de l'établissement (couleurs) à chaque navigation */
function BrandingSync() {
  const { me } = useAuth(); const loc = useLocation();
  useEffect(() => { if (!loc.pathname.startsWith('/app/staff/branding')) applyBranding(me?.tenant?.branding); }, [me, loc.pathname]);
  return null;
}

function Home() {
  const { me } = useAuth(); const { t } = useI18n();
  if (me?.role === 'student') return <StudentDashboard />;
  if (me?.role === 'admin' || me?.role === 'collaborator') return <StaffDashboard />;
  if (me?.isSuper) return <Navigate to="/app/super" replace />;
  return <Notice tone="warn">{t('auth.noTenant')}</Notice>;
}

function AppRoutes() {
  useTheme();
  const S = (el: ReactNode, roles?: ('student' | 'admin' | 'collaborator')[], superOnly?: boolean) => <Guard roles={roles} superOnly={superOnly}><AppShell><Suspense fallback={<Loading />}>{el}</Suspense></AppShell></Guard>;
  return (
    <>
      <BrandingSync />
      <Routes>
        <Route path="/" element={<Landing />} />
        {QA_HOST && <Route path="/qa/avatars" element={<AvatarQa />} />}
        <Route path="/login" element={<Login />} />
        <Route path="/login/:slug" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/invite/:token" element={<Invite />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/legal" element={<LegalNotice />} />
        <Route path="/app" element={S(<Home />)} />
        <Route path="/app/profile" element={S(<Profile />, ['student'])} />
        <Route path="/app/practice" element={S(<Practice />, ['student'])} />
        <Route path="/app/sim/:id" element={S(<Room />, ['student'])} />
        <Route path="/app/report/:id" element={S(<Report />, ['student', 'admin', 'collaborator'])} />
        <Route path="/app/history" element={S(<History />, ['student'])} />
        <Route path="/app/progress" element={S(<Progress />, ['student'])} />
        <Route path="/app/analyzer" element={S(<Analyzer />, ['student'])} />
        <Route path="/app/resources" element={S(<Resources />, ['student', 'admin', 'collaborator'])} />
        <Route path="/app/settings" element={S(<Settings />)} />
        <Route path="/app/staff/members" element={S(<Members />, ['admin', 'collaborator'])} />
        <Route path="/app/staff/students/:id" element={S(<StudentDetail />, ['admin', 'collaborator'])} />
        <Route path="/app/staff/scenarios" element={S(<Scenarios />, ['admin', 'collaborator'])} />
        <Route path="/app/staff/assignments" element={S(<Assignments />, ['admin', 'collaborator'])} />
        <Route path="/app/staff/branding" element={S(<Branding />, ['admin'])} />
        <Route path="/app/staff/audit" element={S(<Audit />, ['admin'])} />
        <Route path="/app/super" element={S(<SuperOverview />, undefined, true)} />
        <Route path="/app/super/tenants" element={S(<Tenants />, undefined, true)} />
        <Route path="/app/super/tenants/:id" element={S(<TenantDetail />, undefined, true)} />
        <Route path="/app/super/plans" element={S(<SuperMisc.Plans />, undefined, true)} />
        <Route path="/app/super/users" element={S(<SuperMisc.Users />, undefined, true)} />
        <Route path="/app/super/sales" element={S(<SuperMisc.Sales />, undefined, true)} />
        <Route path="/app/super/resources" element={S(<SuperMisc.Resources />, undefined, true)} />
        <Route path="/app/super/audit" element={S(<Audit scope="super" />, undefined, true)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <BrowserRouter><AppRoutes /></BrowserRouter>
      </AuthProvider>
    </I18nProvider>
  );
}
