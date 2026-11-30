import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { invoke, on } from '../lib/api';
import { formatClock } from '../lib/format';
import {
  IconBan, IconBookmark, IconChart, IconClock, IconDownload, IconHelp, IconHistory, IconPrivacy, IconSettings, IconShield, IconTarget,
} from '../lib/icons';
import { navigate, useRoute } from './router';
import { BlockedPage } from './pages/Blocked';
import { ErrorPage } from './pages/ErrorPage';
import { NewTabPage } from './pages/NewTab';
import type { FocusState, GeneralSettings } from '../../shared/model';

// Pages opened on every new tab or block (new tab, blocked, error) are in the
// main chunk. Everything else, including the charting library, loads on demand
// so a new tab doesn't parse code it never uses.
const AboutPage = lazy(() => import('./pages/About').then((m) => ({ default: m.AboutPage })));
const BlockingPage = lazy(() => import('./pages/Blocking').then((m) => ({ default: m.BlockingPage })));
const BookmarksPage = lazy(() => import('./pages/Bookmarks').then((m) => ({ default: m.BookmarksPage })));
const DashboardPage = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.DashboardPage })));
const DownloadsPage = lazy(() => import('./pages/Downloads').then((m) => ({ default: m.DownloadsPage })));
const HelpPage = lazy(() => import('./pages/Help').then((m) => ({ default: m.HelpPage })));
const FocusPage = lazy(() => import('./pages/Focus').then((m) => ({ default: m.FocusPage })));
const HistoryPage = lazy(() => import('./pages/History').then((m) => ({ default: m.HistoryPage })));
const PrivacyPage = lazy(() => import('./pages/Privacy').then((m) => ({ default: m.PrivacyPage })));
const SafetyPage = lazy(() => import('./pages/Safety').then((m) => ({ default: m.SafetyPage })));
const ScreenTimePage = lazy(() => import('./pages/ScreenTime').then((m) => ({ default: m.ScreenTimePage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));

interface NavItem { path: string; label: string; icon: ReactNode; title: string }

// Minimal navigation: what you use daily, then the browser basics, separated
// by whitespace rather than headings. Help and Privacy live as quiet links in
// the footer; every page is still reachable from the ⋮ menu too.
const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Main',
    items: [
      { path: 'dashboard', label: 'Today', icon: <IconChart size={17} />, title: 'Today' },
      { path: 'focus', label: 'Focus', icon: <IconTarget size={17} />, title: 'Focus' },
      { path: 'blocking', label: 'Blocking', icon: <IconBan size={17} />, title: 'Blocking' },
      { path: 'safety', label: 'Safety', icon: <IconShield size={17} />, title: 'Content safety' },
      { path: 'screentime', label: 'Reports', icon: <IconClock size={17} />, title: 'Screen time reports' },
    ],
  },
  {
    label: 'Browser',
    items: [
      { path: 'history', label: 'History', icon: <IconHistory size={17} />, title: 'History' },
      { path: 'bookmarks', label: 'Bookmarks', icon: <IconBookmark size={17} />, title: 'Bookmarks' },
      { path: 'downloads', label: 'Downloads', icon: <IconDownload size={17} />, title: 'Downloads' },
    ],
  },
];
const NAV_FOOT: NavItem[] = [
  { path: 'settings', label: 'Settings', icon: <IconSettings size={17} />, title: 'Settings' },
];
const NAV_LINKS: NavItem[] = [
  { path: 'help', label: 'Help', icon: <IconHelp size={13} />, title: 'How to use' },
  { path: 'privacy', label: 'Privacy', icon: <IconPrivacy size={13} />, title: 'Privacy & data' },
];
const NAV = [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOT, ...NAV_LINKS];

/** Live focus-session state for the sidebar badge. */
function useFocusBadge(): string | null {
  const [state, setState] = useState<FocusState | null>(null);
  const [snapAt, setSnapAt] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    void invoke<FocusState>('focus:state').then((s) => { setState(s); setSnapAt(Date.now()); }).catch(() => {});
    const off = on<FocusState>('focus', (s) => { setState(s); setSnapAt(Date.now()); });
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => { off(); clearInterval(t); };
  }, []);
  if (!state) return null;
  if (state.phase === 'running') return formatClock(Math.max(0, state.plannedMs - state.elapsedMs - (now - snapAt)));
  if (state.phase === 'paused') return 'Paused';
  if (state.phase === 'break') return 'Break';
  return null;
}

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
  const focusBadge = useFocusBadge();
  useTheme();
  const current = NAV.find((n) => n.path === route.path);
  useEffect(() => {
    const titles: Record<string, string> = { newtab: 'New tab', blocked: 'Blocked', error: 'Can’t reach this page', onboarding: 'New tab' };
    document.title = titles[route.path] ?? current?.title ?? 'Focus Browser';
  }, [route.path, current]);

  // Full-bleed pages without the sidebar.
  // Setup now lives on the new tab page; old "Welcome" tabs from a restored session show it too.
  if (route.path === 'newtab' || route.path === 'onboarding') return <NewTabPage />;
  if (route.path === 'blocked') return <BlockedPage params={route.params} />;
  if (route.path === 'error') return <ErrorPage params={route.params} />;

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
    case 'help': page = <HelpPage />; break;
    default: page = <DashboardPage />;
  }

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Focus Browser">
        <div className="brand"><span className="brand-mark" />Focus</div>
        {NAV_GROUPS.map((g) => (
          <div key={g.label} className="nav-group" aria-label={g.label} role="group">
            {g.items.map((n) => <NavButton key={n.path} item={n} active={route.path === n.path} badge={n.path === 'focus' ? focusBadge : null} />)}
          </div>
        ))}
        <div className="nav-foot">
          {NAV_FOOT.map((n) => <NavButton key={n.path} item={n} active={route.path === n.path} />)}
          <div className="nav-links">
            {NAV_LINKS.map((n) => (
              <button key={n.path} className={`nav-link ${route.path === n.path ? 'active' : ''}`} onClick={() => navigate(n.path)}>{n.label}</button>
            ))}
            <span className="faint" title="Your browsing data never leaves this computer">· On-device</span>
          </div>
        </div>
      </nav>
      <main className="content"><Suspense fallback={<div className="faint">Loading…</div>}>{page}</Suspense></main>
    </div>
  );
}

function NavButton({ item, active, badge }: { item: NavItem; active: boolean; badge?: string | null }) {
  return (
    <button className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => navigate(item.path)}>
      {item.icon}<span>{item.label}</span>
      {badge && <span className="nav-badge num">{badge}</span>}
    </button>
  );
}
