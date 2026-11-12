import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { invoke } from '../lib/api';
import {
  IconBan, IconBookmark, IconChart, IconClock, IconDownload, IconHistory, IconPrivacy, IconSettings, IconShield, IconTarget,
} from '../lib/icons';
import { navigate, useRoute } from './router';
import { BlockedPage } from './pages/Blocked';
import { ErrorPage } from './pages/ErrorPage';
import { NewTabPage } from './pages/NewTab';
import type { GeneralSettings } from '../../shared/model';

// Pages opened on every new tab or block (new tab, blocked, error) are in the
// main chunk. Everything else, including the charting library, loads on demand
// so a new tab doesn't parse code it never uses.
const AboutPage = lazy(() => import('./pages/About').then((m) => ({ default: m.AboutPage })));
const BlockingPage = lazy(() => import('./pages/Blocking').then((m) => ({ default: m.BlockingPage })));
const BookmarksPage = lazy(() => import('./pages/Bookmarks').then((m) => ({ default: m.BookmarksPage })));
const DashboardPage = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.DashboardPage })));
const DownloadsPage = lazy(() => import('./pages/Downloads').then((m) => ({ default: m.DownloadsPage })));
const FocusPage = lazy(() => import('./pages/Focus').then((m) => ({ default: m.FocusPage })));
const HistoryPage = lazy(() => import('./pages/History').then((m) => ({ default: m.HistoryPage })));
const OnboardingPage = lazy(() => import('./pages/Onboarding').then((m) => ({ default: m.OnboardingPage })));
const PrivacyPage = lazy(() => import('./pages/Privacy').then((m) => ({ default: m.PrivacyPage })));
const SafetyPage = lazy(() => import('./pages/Safety').then((m) => ({ default: m.SafetyPage })));
const ScreenTimePage = lazy(() => import('./pages/ScreenTime').then((m) => ({ default: m.ScreenTimePage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));

const NAV: { path: string; label: string; icon: ReactNode; title: string }[] = [
  { path: 'dashboard', label: 'Dashboard', icon: <IconChart size={17} />, title: 'Dashboard' },
  { path: 'screentime', label: 'Screen time', icon: <IconClock size={17} />, title: 'Screen time' },
  { path: 'focus', label: 'Focus', icon: <IconTarget size={17} />, title: 'Focus' },
  { path: 'blocking', label: 'Blocking & schedules', icon: <IconBan size={17} />, title: 'Website blocking' },
  { path: 'safety', label: 'Content safety', icon: <IconShield size={17} />, title: 'Content safety' },
  { path: 'history', label: 'History', icon: <IconHistory size={17} />, title: 'History' },
  { path: 'bookmarks', label: 'Bookmarks', icon: <IconBookmark size={17} />, title: 'Bookmarks' },
  { path: 'downloads', label: 'Downloads', icon: <IconDownload size={17} />, title: 'Downloads' },
  { path: 'settings', label: 'Settings', icon: <IconSettings size={17} />, title: 'Settings' },
  { path: 'privacy', label: 'Privacy & data', icon: <IconPrivacy size={17} />, title: 'Privacy & data' },
];

/** Applies the user's theme preference (system / light / dark). */
function useTheme() {
  useEffect(() => {
    void invoke<{ general: GeneralSettings }>('settings:get').then(({ general }) => {
      if (general.theme === 'system') delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = general.theme;
    }).catch(() => {});
  }, []);
}

export function App() {
  const route = useRoute();
  useTheme();
  const current = NAV.find((n) => n.path === route.path);
  useEffect(() => {
    const titles: Record<string, string> = { newtab: 'New tab', blocked: 'Blocked', error: 'Can’t reach this page', onboarding: 'Welcome' };
    document.title = titles[route.path] ?? `${current?.title ?? 'Focus Browser'} — Focus Browser`;
  }, [route.path, current]);

  // Full-bleed pages without the sidebar.
  if (route.path === 'newtab') return <NewTabPage />;
  if (route.path === 'blocked') return <BlockedPage params={route.params} />;
  if (route.path === 'error') return <ErrorPage params={route.params} />;
  if (route.path === 'onboarding') return <Suspense fallback={null}><OnboardingPage /></Suspense>;

  let page: ReactNode;
  switch (route.path) {
    case 'screentime': page = <ScreenTimePage />; break;
    case 'focus': page = <FocusPage />; break;
    case 'blocking': page = <BlockingPage initialTab={route.params.get('tab')} />; break;
    case 'safety': page = <SafetyPage />; break;
    case 'history': page = <HistoryPage />; break;
    case 'bookmarks': page = <BookmarksPage />; break;
    case 'downloads': page = <DownloadsPage />; break;
    case 'settings': page = <SettingsPage />; break;
    case 'privacy': page = <PrivacyPage />; break;
    case 'about': page = <AboutPage />; break;
    default: page = <DashboardPage />;
  }

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Focus Browser">
        <div className="brand"><span className="brand-mark" />Focus</div>
        {NAV.map((n) => (
          <button key={n.path} className={`nav-item ${route.path === n.path ? 'active' : ''}`}
            aria-current={route.path === n.path ? 'page' : undefined} onClick={() => navigate(n.path)}>
            {n.icon}<span>{n.label}</span>
          </button>
        ))}
        <div className="sidebar-foot faint">Your data stays on this device.</div>
      </nav>
      <main className="content"><Suspense fallback={<div className="faint">Loading…</div>}>{page}</Suspense></main>
    </div>
  );
}
