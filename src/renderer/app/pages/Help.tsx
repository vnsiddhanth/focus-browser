import type { ReactNode } from 'react';
import { IconBan, IconChart, IconClock, IconPrivacy, IconTarget } from '../../lib/icons';
import { PageHead } from '../components';
import { navigate } from '../router';

/** The four things to know, shared by the first-run guide and the help page. */
export const BASICS: { icon: ReactNode; title: string; text: ReactNode }[] = [
  {
    icon: <IconChart size={18} />,
    title: 'See where your time goes',
    text: <>Browse as usual. Focus Browser only counts the tab you’re looking at, and skips time when you’re away. Click the <b>Today</b> icon (the bar chart) in the toolbar to see your day.</>,
  },
  {
    icon: <IconBan size={18} />,
    title: 'Block distracting sites',
    text: <>Click the <b>Block</b> icon (the crossed-out circle) in the toolbar, type a site (like instagram.com) and choose when: always, during work hours, or your own times.</>,
  },
  {
    icon: <IconTarget size={18} />,
    title: 'Focus for a set time',
    text: <>Click <b>Focus</b> in the toolbar, pick 25–90 minutes and what to block. The toolbar shows a countdown until you’re done.</>,
  },
  {
    icon: <IconClock size={18} />,
    title: 'Keep an eye on limits',
    text: <>On any website, the clock chip in the address bar shows your time there today, and how much of a limit is left.</>,
  },
];

const SECTIONS: { title: string; steps: ReactNode[]; link?: [string, string] }[] = [
  {
    title: 'Block a website or category',
    steps: [
      <>Click the <b>Block</b> icon in the toolbar (or <b>Blocking</b> in the sidebar).</>,
      <>Type a site, or pick one of the common ones. To block every social network at once, choose <b>A whole category</b>.</>,
      <>Choose when it’s blocked: <b>Always</b>, <b>During work hours</b>, <b>Evenings only</b>, <b>Weekends only</b>, or <b>Custom</b> to set each day yourself.</>,
      <>Click <b>Block</b>. The site’s card shows whether it’s blocked right now and until when. Use the switch to pause it.</>,
    ],
    link: ['blocking', 'Open Blocking'],
  },
  {
    title: 'Set a daily time limit',
    steps: [
      <>Open <b>Blocking → Time limits</b>.</>,
      <>Fill in the sentence, e.g. “Limit <b>Social media</b> to <b>30</b> minutes a <b>day</b>”, and click <b>Add limit</b>.</>,
      <>You’ll get a heads-up at 80%. When the time is used up, it’s blocked until tomorrow.</>,
    ],
    link: ['blocking?tab=limits', 'Open Time limits'],
  },
  {
    title: 'Run a focus session',
    steps: [
      <>Click <b>Focus</b> in the toolbar.</>,
      <>Pick how long, and what to block (a focus profile such as “Deep work”), then click <b>Start</b>.</>,
      <>Pause or end it any time. Paused time doesn’t count, and finished sessions show up on <b>Today</b>.</>,
    ],
    link: ['focus', 'Open Focus'],
  },
  {
    title: 'When a site is blocked',
    steps: [
      <>You’ll see a page that says why it’s blocked and when it opens again.</>,
      <>Really need it? Allow it for 5–30 minutes. The pass ends on its own.</>,
      <>Adult content can only be allowed from <b>Content safety</b>, and not at all in Strict mode.</>,
    ],
  },
  {
    title: 'Content safety',
    steps: [
      <><b>Standard</b> blocks known adult sites. <b>Strict</b> also blocks gambling, dating, drugs and violence, and forces SafeSearch.</>,
      <>Site blocked by mistake? Add it to the allowlist in Content safety, or report it.</>,
    ],
    link: ['safety', 'Open Content safety'],
  },
];

const SHORTCUTS: [string, string][] = [
  ['Ctrl + T', 'New tab'], ['Ctrl + W', 'Close tab'], ['Ctrl + Shift + T', 'Reopen closed tab'],
  ['Ctrl + L', 'Go to the address bar'], ['Ctrl + Shift + A', 'Search open tabs'], ['Ctrl + Shift + N', 'Private window'],
  ['Ctrl + D', 'Bookmark this page'], ['Ctrl + H', 'History'], ['Ctrl + J', 'Downloads'], ['Ctrl + F', 'Find in page'],
  ['Ctrl + Tab', 'Next tab'], ['F1', 'This help page'],
];

export function HelpPage() {
  return (
    <>
      <PageHead title="How to use Focus Browser" subtitle="Everything you need in two minutes." />
      <div className="help-basics">
        {BASICS.map((b) => (
          <div key={b.title} className="card help-basic">
            <span className="help-icon">{b.icon}</span>
            <strong>{b.title}</strong>
            <p className="muted">{b.text}</p>
          </div>
        ))}
      </div>

      <div className="grid two" style={{ marginTop: 16, alignItems: 'start' }}>
        {SECTIONS.map((s) => (
          <section key={s.title} className="card stack" style={{ gap: 10 }}>
            <h2 className="section" style={{ margin: 0 }}>{s.title}</h2>
            <ol className="help-steps">{s.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
            {s.link && <div><button className="btn sm" onClick={() => navigate(s.link![0])}>{s.link[1]}</button></div>}
          </section>
        ))}
        <section className="card stack" style={{ gap: 10 }}>
          <h2 className="section" style={{ margin: 0 }}>Your privacy</h2>
          <p className="muted" style={{ margin: 0 }}>
            <IconPrivacy size={13} /> Everything Focus Browser records stays on this computer. There’s no account and nothing is uploaded.
            Private windows (Ctrl + Shift + N) save no history or screen time. You can export or delete everything in <b>Privacy &amp; data</b>.
          </p>
          <div><button className="btn sm" onClick={() => navigate('privacy')}>Open Privacy &amp; data</button></div>
        </section>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <h2 className="section">Keyboard shortcuts</h2>
        <div className="shortcut-grid">
          {SHORTCUTS.map(([k, d]) => <div key={k} className="shortcut"><kbd>{k}</kbd><span>{d}</span></div>)}
        </div>
      </section>
    </>
  );
}
