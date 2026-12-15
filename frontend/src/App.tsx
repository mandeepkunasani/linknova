import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation } from 'react-router';
import { Toaster } from 'sonner';
import { useAuth } from './store/auth';
import { useTheme } from './store/theme';
import { refreshAccessToken } from './lib/api';
import { Spinner } from './components/ui';
import { AppLayout } from './layouts/AppLayout';
import { LoginPage, SignupPage, ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage, AuthCallbackPage } from './pages/auth/AuthPages';
import { Landing, Privacy, ReportAbuse, NotFound } from './pages/public/Public';

const Overview = lazy(() => import('./pages/app/Overview'));
const CreateLink = lazy(() => import('./pages/app/CreateLink'));
const Links = lazy(() => import('./pages/app/Links'));
const LinkDetail = lazy(() => import('./pages/app/LinkDetail'));
const QRCodes = lazy(() => import('./pages/app/QRCodes'));
const Analytics = lazy(() => import('./pages/app/Analytics'));
const Campaigns = lazy(() => import('./pages/app/Campaigns'));
const CampaignDetail = lazy(() => import('./pages/app/Campaigns').then((m) => ({ default: m.CampaignDetail })));
const Domains = lazy(() => import('./pages/app/Domains'));
const Folders = lazy(() => import('./pages/app/Folders'));
const ApiManagement = lazy(() => import('./pages/app/ApiManagement'));
const Settings = lazy(() => import('./pages/app/Settings'));
const Billing = lazy(() => import('./pages/app/Billing'));
const admin = () => import('./pages/admin/Admin');
const AdminLayout = lazy(() => admin().then((m) => ({ default: m.AdminLayout })));
const AdminOverview = lazy(() => admin().then((m) => ({ default: m.AdminOverview })));
const AdminUsers = lazy(() => admin().then((m) => ({ default: m.AdminUsers })));
const AdminLinks = lazy(() => admin().then((m) => ({ default: m.AdminLinks })));
const AdminReports = lazy(() => admin().then((m) => ({ default: m.AdminReports })));
const AdminSubscriptions = lazy(() => admin().then((m) => ({ default: m.AdminSubscriptions })));
const AdminHealth = lazy(() => admin().then((m) => ({ default: m.AdminHealth })));
const AdminAudit = lazy(() => admin().then((m) => ({ default: m.AdminAudit })));

const Loading = () => <div className="grid min-h-[50vh] place-items-center"><Spinner /></div>;
const S = ({ children }: { children: ReactNode }) => <Suspense fallback={<Loading />}>{children}</Suspense>;

/** Protected route: requires a session; optionally a role. */
function RequireAuth({ role }: { role?: 'ADMIN' }) {
  const { status, user } = useAuth();
  const loc = useLocation();
  if (status === 'loading') return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (status === 'guest') return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (role && user?.role !== role) return <Navigate to="/app" replace />;
  return <Outlet />;
}

function GuestOnly() {
  const status = useAuth((s) => s.status);
  if (status === 'loading') return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  return status === 'authed' ? <Navigate to="/app" replace /> : <Outlet />;
}

const router = createBrowserRouter([
  { path: '/', element: <Landing /> },
  { path: '/privacy', element: <Privacy /> },
  { path: '/report', element: <ReportAbuse /> },
  { path: '/verify-email', element: <VerifyEmailPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/auth/callback', element: <AuthCallbackPage /> },
  { element: <GuestOnly />, children: [{ path: '/login', element: <LoginPage /> }, { path: '/signup', element: <SignupPage /> }, { path: '/forgot-password', element: <ForgotPasswordPage /> }] },
  {
    element: <RequireAuth />,
    children: [
      {
        path: '/app',
        element: <AppLayout />,
        children: [
          { index: true, element: <S><Overview /></S> },
          { path: 'create', element: <S><CreateLink /></S> },
          { path: 'links', element: <S><Links /></S> },
          { path: 'links/:id', element: <S><LinkDetail /></S> },
          { path: 'qr', element: <S><QRCodes /></S> },
          { path: 'analytics', element: <S><Analytics /></S> },
          { path: 'campaigns', element: <S><Campaigns /></S> },
          { path: 'campaigns/:id', element: <S><CampaignDetail /></S> },
          { path: 'domains', element: <S><Domains /></S> },
          { path: 'folders', element: <S><Folders /></S> },
          { path: 'api', element: <S><ApiManagement /></S> },
          { path: 'settings', element: <S><Settings /></S> },
          { path: 'billing', element: <S><Billing /></S> },
        ],
      },
    ],
  },
  {
    element: <RequireAuth role="ADMIN" />,
    children: [
      {
        path: '/admin',
        element: <S><AdminLayout /></S>,
        children: [
          { index: true, element: <S><AdminOverview /></S> },
          { path: 'users', element: <S><AdminUsers /></S> },
          { path: 'links', element: <S><AdminLinks /></S> },
          { path: 'reports', element: <S><AdminReports /></S> },
          { path: 'subscriptions', element: <S><AdminSubscriptions /></S> },
          { path: 'health', element: <S><AdminHealth /></S> },
          { path: 'audit', element: <S><AdminAudit /></S> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFound /> },
]);

export default function App() {
  const theme = useTheme((s) => s.theme);
  useEffect(() => {
    // Restore the session from the httpOnly refresh cookie.
    refreshAccessToken().then((t) => !t && useAuth.getState().clear());
  }, []);
  return (
    <>
      <RouterProvider router={router} />
      <Toaster theme={theme} position="bottom-right" richColors closeButton />
    </>
  );
}
