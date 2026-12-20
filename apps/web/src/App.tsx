// SPDX-License-Identifier: GPL-3.0-or-later
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import type { MeDto } from '@carwash/shared';
import { api, ApiError, setCsrf, setUnauthorizedHandler } from './lib/api.ts';
import { useApp } from './lib/store.ts';
import { t } from './lib/i18n.ts';
import { Layout } from './components/Layout.tsx';
import { Loading } from './components/ui.tsx';
import { Toasts } from './components/Toasts.tsx';
import { LoginPage } from './pages/Login.tsx';
import { useLive } from './lib/live.ts';
import { SetupPage } from './pages/Setup.tsx';
import { OnboardingProvider } from './onboarding/index.ts';

const Dashboard = lazy(() => import('./pages/Dashboard.tsx'));
const Tickets = lazy(() => import('./pages/Tickets.tsx'));
const Queue = lazy(() => import('./pages/Queue.tsx'));
const TicketDetail = lazy(() => import('./pages/TicketDetail.tsx'));
const Cards = lazy(() => import('./pages/Cards.tsx'));
const Supplies = lazy(() => import('./pages/Supplies.tsx'));
const Board = lazy(() => import('./pages/Board.tsx'));
const Customers = lazy(() => import('./pages/Customers.tsx'));
const Staff = lazy(() => import('./pages/Staff.tsx'));
const Cash = lazy(() => import('./pages/Cash.tsx'));
const Payroll = lazy(() => import('./pages/Payroll.tsx'));
const PrintTicket = lazy(() => import('./print/PrintTicket.tsx'));
const Settings = lazy(() => import('./pages/Settings.tsx'));
const Guide = lazy(() => import('./onboarding/components.tsx'));

type Boot = 'loading' | 'setup' | 'login' | 'ready' | 'offline';

export function App() {
  const [boot, setBoot] = useState<Boot>('loading');
  const [needsToken, setNeedsToken] = useState(false);
  const setMe = useApp((s) => s.setMe);
  const setMode = useApp((s) => s.setMode);
  const setVersion = useApp((s) => s.setVersion);
  const me = useApp((s) => s.me);
  const can = useApp((s) => s.can);
  const loc = useLocation();

  const load = async () => {
    try {
      const st = await api.get<{ setup: boolean; mode: 'desktop' | 'server'; needsToken: boolean; version: string }>('/setup/status');
      setMode(st.mode);
      setVersion(st.version);
      setNeedsToken(st.needsToken);
      if (!st.setup) return setBoot('setup');
      try {
        const m = await api.get<MeDto>('/auth/me');
        setCsrf(m.csrfToken);
        setMe(m);
        setBoot('ready');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setBoot('login');
        else throw e;
      }
    } catch {
      setBoot('offline');
    }
  };

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setMe(null);
      setBoot('login');
    });
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (boot === 'loading') return <Loading />;
  if (boot === 'offline')
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div>
          <div className="text-lg font-semibold">{t('Không kết nối được máy chủ HOLO Carwash')}</div>
          <button className="mt-4 rounded bg-brand-600 px-4 py-2 text-white" onClick={() => void load()}>
            {t('Thử lại')}
          </button>
        </div>
      </div>
    );
  if (boot === 'setup')
    return (
      <>
        <SetupPage needsToken={needsToken} onDone={() => setBoot('login')} />
        <Toasts />
      </>
    );
  if (boot === 'login' || !me)
    return (
      <>
        <LoginPage onLogin={() => void load()} />
        <Toasts />
      </>
    );

  // Màn hình TV: toàn màn hình, không menu
  if (loc.pathname.startsWith('/print/'))
    return (
      <Suspense fallback={null}>
        <Routes>
          <Route path="/print/ticket/:id" element={<PrintTicket />} />
          <Route path="/print/receipt/:id" element={<PrintTicket receipt />} />
        </Routes>
      </Suspense>
    );
  if (loc.pathname === '/board')
    return (
      <Suspense fallback={<Loading />}>
        <Board />
      </Suspense>
    );

  const home = can('rotation.view') ? '/queue' : '/dashboard';
  // Hướng dẫn / product tour (module độc lập, xem docs/onboarding.md); trang in và màn TV nằm ngoài nên không có tour
  return (
    <OnboardingProvider>
      <Live />
      <Layout>
        <Suspense fallback={<Loading />}>
          <Routes>
            {/* Vào phần mềm là tới Hàng chờ xe (việc làm nhiều nhất); ai không xem hàng chờ thì vào Tổng quan */}
            <Route path="/" element={<Navigate to={home} replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/queue" element={<Queue />} />
            <Route path="/rotation" element={<Navigate to="/queue" replace />} />
            <Route path="/tickets" element={can('ticket.create') ? <Tickets /> : <Navigate to="/" replace />} />
            <Route path="/tickets/:id" element={<TicketDetail />} />
            <Route path="/cards" element={<Cards />} />
            <Route path="/supplies" element={<Supplies />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/staff" element={<Staff />} />
            <Route path="/cash" element={<Cash />} />
            <Route path="/payroll" element={<Payroll />} />
            <Route path="/reports" element={<Navigate to="/dashboard" replace />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/guide" element={<Guide />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Layout>
      <Toasts />
    </OnboardingProvider>
  );
}

/** Nhận thông báo dữ liệu đổi từ máy chủ để các màn hình đang mở tự cập nhật. */
function Live() {
  useLive();
  return null;
}
