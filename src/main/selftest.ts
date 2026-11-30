import { app, type WebContents } from 'electron';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { FocusApp } from './app';
import { localDay } from './db';
import { blockAllWeek } from './engine/schedule';
import { NEW_TAB_URL } from './urls';

/**
 * End-to-end self-test that runs inside the real Electron app (npm run e2e).
 * Hosts *.test resolve to a local HTTP server via Chromium's
 * --host-resolver-rules, so no external network is used.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A check that can't run in this environment (reported as SKIP, not PASS). */
class SkipError extends Error {}

async function waitFor(cond: () => boolean | Promise<boolean>, timeoutMs = 8000, label = 'condition'): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await cond()) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/** Bytes the test server sent, and whether it saw Save-Data, for the speed test. */
export const speedLog = { bytes: 0, saveData: false };

/**
 * Simulated 2G link for the speed test (Chrome DevTools' "2G" preset):
 * 300 ms latency per request, and all responses share one 250 kbit/s link.
 * Done in the server because Chromium's network emulation doesn't throttle
 * loopback traffic.
 */
const TWO_G = { latencyMs: 300, bytesPerSec: 250_000 / 8 };
let linkFreeAt = 0;
async function sendOver2G(res: import('node:http').ServerResponse, buf: Buffer): Promise<void> {
  await sleep(TWO_G.latencyMs);
  for (let off = 0; off < buf.length; off += 4096) {
    const chunk = buf.subarray(off, off + 4096);
    const now = Date.now();
    linkFreeAt = Math.max(now, linkFreeAt) + (chunk.length / TWO_G.bytesPerSec) * 1000;
    await sleep(linkFreeAt - now);
    res.write(chunk);
  }
  res.end();
}

function startServer(): Promise<{ server: Server; port: number }> {
  const server = createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0];
    // Speed test: a realistic ad-heavy article page (see "slow connection" check).
    if (host === 'speed.test' || host?.endsWith('doubleclick.net')) {
      if (req.headers['save-data'] === 'on') speedLog.saveData = true;
      const port = (server.address() as AddressInfo).port;
      const send = (type: string, body: Buffer | string) => {
        const buf = typeof body === 'string' ? Buffer.from(body) : body;
        speedLog.bytes += buf.length;
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Length': String(buf.length) });
        void sendOver2G(res, buf);
      };
      if (req.url === '/ad.js') return send('text/javascript', `/*ad*/${'x'.repeat(300_000)}`);
      if (req.url === '/tracker.js') return send('text/javascript', `/*t*/${'y'.repeat(120_000)}`);
      if (req.url === '/font.woff2') return send('font/woff2', Buffer.alloc(150_000, 1));
      const article = '<p>Readable article text. </p>'.repeat(200);
      return send('text/html; charset=utf-8', `<!doctype html><html><head><title>Article</title>
        <style>@font-face{font-family:F;src:url(/font.woff2) format("woff2")} body{font-family:F,sans-serif}</style></head>
        <body><h1 id="h">Article</h1>${article}
        <script src="http://ads.doubleclick.net:${port}/ad.js"></script>
        <script src="http://stats.doubleclick.net:${port}/tracker.js"></script></body></html>`);
    }
    if (req.url === '/redirect') {
      const port = (server.address() as AddressInfo).port;
      res.writeHead(302, { Location: `http://blocked.test:${port}/after-redirect` });
      return res.end();
    }
    const rta = host === 'rta.test' ? '<meta name="rating" content="RTA-5042-1996-1400-1577-RTA">' : '';
    // A mixed-content "video site" whose pages differ: a lecture and a vlog.
    if (host === 'tube.test' && (req.url === '/lecture' || req.url === '/vlog')) {
      const lecture = req.url === '/lecture';
      const title = lecture ? 'Kinematics One Shot | Class 11 Physics Lecture | JEE Mains' : 'Funny Prank on My Brother | Daily Vlog';
      const channel = lecture ? 'Physics Wallah' : 'Prank Star';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><html><head><title>${title}</title><meta name="author" content="${channel}">
        <meta name="description" content="${lecture ? 'Complete chapter explained with derivations and PYQs.' : 'We pranked him again, watch till the end!'}"></head>
        <body style="font:16px system-ui;padding:40px"><h1>${title}</h1><p>${channel}</p></body></html>`);
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><title>Test page ${host}</title>${rta}</head>
      <body style="font:16px system-ui;padding:40px"><h1>Hello from ${host}</h1><p>Local test server page.</p></body></html>`);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as AddressInfo).port })));
}

export async function runSelfTest(fa: FocusApp, outDir: string): Promise<number> {
  mkdirSync(outDir, { recursive: true });
  const results: { name: string; ok: boolean; skipped?: boolean; detail?: string }[] = [];
  const { server, port } = await startServer();
  const url = (host: string, path = '/') => `http://${host}:${port}${path}`;

  // A check may return a short string (e.g. measurements) shown next to PASS.
  const check = async (name: string, fn: () => Promise<void | string>) => {
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail: typeof detail === 'string' ? detail : undefined });
    } catch (e) {
      if (e instanceof SkipError) results.push({ name, ok: true, skipped: true, detail: e.message });
      else results.push({ name, ok: false, detail: e instanceof Error ? e.message : String(e) });
    }
  };

  await waitFor(() => fa.windows.size > 0, 10_000, 'first window');
  const w = [...fa.windows][0]!;
  await waitFor(() => !w.chrome.webContents.isLoading() && w.chrome.webContents.getURL().startsWith('focus://'), 10_000, 'toolbar UI');
  w.win.focus();
  const tab = () => w.activeTab()!.view.webContents;
  const load = async (wc: WebContents, target: string) => {
    await wc.loadURL(target).catch(() => { /* blocked navigations reject */ });
    await waitFor(() => !wc.isLoading(), 8000, `load ${target}`);
    await sleep(300);
  };
  // Screenshots are evidence for review, not assertions: a capture failure
  // (e.g. the compositor not ready yet) is retried and then only logged.
  const shot = async (name: string) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await sleep(250);
        const [chromeImg, tabImg] = await Promise.all([w.chrome.webContents.capturePage(), tab().capturePage()]);
        writeFileSync(join(outDir, `${name}-toolbar.png`), chromeImg.toPNG());
        writeFileSync(join(outDir, `${name}-page.png`), tabImg.toPNG());
        return;
      } catch (e) {
        if (attempt === 2) console.warn(`[selftest] screenshot ${name} failed: ${String(e)}`);
      }
    }
  };
  const isBlockedPage = (wc: WebContents) => wc.getURL().startsWith('focus://app/app.html#/blocked');
  const blockedReason = (wc: WebContents) => new URLSearchParams(wc.getURL().split('?')[1] ?? '').get('reason');

  await check('toolbar UI and new tab page load', async () => {
    // Generous: on a low-memory PC under load the first page can take a while.
    await waitFor(() => tab().getURL().startsWith('focus://app/'), 30_000, 'new tab');
    const state = w.state();
    if (state.tabs.length < 1) throw new Error('no tabs');
  });

  await check('ordinary site loads', async () => {
    await load(tab(), url('allowed.test'));
    if (tab().getTitle() !== 'Test page allowed.test') throw new Error(`title was "${tab().getTitle()}"`);
    await shot('01-allowed');
  });

  const ruleId = fa.db.saveRule({ name: 'Test block', target: { type: 'domain', value: 'blocked.test' }, schedule: blockAllWeek(), enabled: true });
  fa.policyChanged();

  await check('direct navigation to a scheduled-blocked site shows the blocked page', async () => {
    await load(tab(), url('blocked.test'));
    await waitFor(() => isBlockedPage(tab()), 5000, 'blocked page');
    if (blockedReason(tab()) !== 'site_schedule') throw new Error(`reason ${blockedReason(tab())}`);
    await shot('02-blocked');
  });

  await check('subdomain of a blocked site is blocked', async () => {
    await load(tab(), url('www.blocked.test'));
    await waitFor(() => isBlockedPage(tab()), 5000, 'blocked page');
  });

  await check('redirect into a blocked site is blocked', async () => {
    await load(tab(), url('allowed.test', '/redirect'));
    await waitFor(() => isBlockedPage(tab()), 5000, 'blocked page after redirect');
  });

  await check('blocked attempts are recorded', async () => {
    const n = fa.db.blockedAttemptsBetween(localDay(Date.now()), localDay(Date.now())).reduce((s, b) => s + b.n, 0);
    if (n < 3) throw new Error(`only ${n} attempts recorded`);
  });

  await check('an already-open tab is blocked when a rule turns on', async () => {
    fa.db.saveRule({ id: ruleId, name: 'Test block', target: { type: 'domain', value: 'blocked.test' }, schedule: blockAllWeek(), enabled: false });
    fa.policyChanged();
    await load(tab(), url('blocked.test'));
    if (isBlockedPage(tab())) throw new Error('should load while rule disabled');
    fa.db.saveRule({ id: ruleId, name: 'Test block', target: { type: 'domain', value: 'blocked.test' }, schedule: blockAllWeek(), enabled: true });
    fa.policyChanged();
    await waitFor(() => isBlockedPage(tab()), 5000, 're-evaluated tab');
  });

  await check('temporary access lets a blocked site load, then expires', async () => {
    const now = Date.now();
    const id = fa.db.addAllowance({ type: 'domain', value: 'blocked.test' }, now, now + 60_000);
    fa.policyChanged();
    await load(tab(), url('blocked.test'));
    if (isBlockedPage(tab())) throw new Error('allowance did not apply');
    fa.db.revokeAllowance(id); // simulate expiry
    fa.policyChanged();
    await waitFor(() => isBlockedPage(tab()), 5000, 'block after expiry');
  });

  await check('category schedule blocks a site in that category', async () => {
    fa.setClassification('cat.test', 'social');
    fa.db.saveRule({ name: 'Social', target: { type: 'category', value: 'social' }, schedule: blockAllWeek(), enabled: true });
    fa.policyChanged();
    await load(tab(), url('cat.test'));
    await waitFor(() => isBlockedPage(tab()), 5000, 'category block');
    if (blockedReason(tab()) !== 'category_schedule') throw new Error(`reason ${blockedReason(tab())}`);
  });

  await check('content safety blocks a known adult domain', async () => {
    fa.setClassification('adult.test', 'adult');
    await load(tab(), url('adult.test'));
    await waitFor(() => isBlockedPage(tab()), 5000, 'safety block');
    if (blockedReason(tab()) !== 'safety') throw new Error(`reason ${blockedReason(tab())}`);
    await shot('03-safety');
  });

  await check('the licensed UT1 list is loaded and blocks a list-only adult domain', async () => {
    if (!fa.domainList.info.available) throw new SkipError('data/generated/domains.db not built (npm run data:ut1)');
    if (fa.domainList.info.total < 1_000_000) throw new Error(`only ${fa.domainList.info.total} domains`);
    const c = fa.classifier.classify('redgifs.com'); // not in the curated list
    if (c.category !== 'adult' || c.source !== 'list') throw new Error(`classified ${JSON.stringify(c)}`);
    await load(tab(), `http://redgifs.com:${port}/`); // mapped to the local server; blocked before sending anyway
    await waitFor(() => isBlockedPage(tab()), 5000, 'list-based safety block');
    if (blockedReason(tab()) !== 'safety') throw new Error(`reason ${blockedReason(tab())}`);
  });

  await check('a page self-labelled as adult (RTA) is blocked after loading', async () => {
    await load(tab(), url('rta.test'));
    await waitFor(() => isBlockedPage(tab()), 6000, 'page-signal block');
  });

  await check('focus session blocks distracting categories', async () => {
    fa.setClassification('video.test', 'video');
    const pid = fa.db.saveFocusProfile({ name: 'E2E', mode: 'blocklist', domains: [], categories: ['video'] });
    fa.focus.start(pid, 25);
    await load(tab(), url('video.test'));
    await waitFor(() => isBlockedPage(tab()), 5000, 'focus block');
    if (blockedReason(tab()) !== 'focus') throw new Error(`reason ${blockedReason(tab())}`);
    await shot('04-focus');
    fa.focus.end(false);
  });

  await check('SafeSearch rewrites search URLs before the request is sent', async () => {
    // Record main-frame requests only (sub-resources of the results page don't matter).
    const seen: string[] = [];
    const ses = tab().session;
    ses.webRequest.onSendHeaders({ urls: ['*://*.google.com/*'] }, (d) => { if (d.resourceType === 'mainFrame') seen.push(d.url); });
    // Only the request matters, not the (slow, sometimes consent-gated) results page.
    void tab().loadURL('https://www.google.com/search?q=test').catch(() => {});
    await waitFor(() => seen.some((u) => new URL(u).pathname === '/search'), 20_000, 'a Google search request');
    tab().stop();
    ses.webRequest.onSendHeaders(null);
    // The redirect means only the rewritten URL is ever sent to the network.
    const searches = seen.filter((u) => new URL(u).pathname === '/search');
    if (!searches.length) throw new Error('no search request observed (offline?)');
    const unsafe = searches.filter((u) => !u.includes('safe=active'));
    if (unsafe.length) throw new Error(`sent without SafeSearch: ${unsafe[0]}`);
  });

  await check('screen time is recorded for the focused active tab', async () => {
    fa.setClassification('track.test', 'development');
    await load(tab(), url('track.test'));
    // Windows refuses focus to processes that didn't receive the last input;
    // minimize/restore is the sanctioned way to bring our window to the front.
    w.win.minimize();
    w.win.restore();
    w.win.focus();
    await sleep(300);
    // Windows refuses foreground focus while the user is working in another app.
    // Without focus the tracker correctly records nothing, so the check can't run.
    if (!w.win.isFocused()) throw new SkipError('window could not take foreground focus (user active in another app)');
    // An unattended test machine is genuinely idle (no input), which the tracker
    // correctly excludes. Raise the threshold so this test exercises the rest of
    // the path; idle exclusion itself is covered by tracker unit tests.
    const { DEFAULT_TRACKER_CONFIG } = await import('./engine/tracker');
    fa.tracker.setConfig({ ...DEFAULT_TRACKER_CONFIG, idleThresholdSeconds: 10 ** 9 });
    fa.updateTracking();
    await sleep(2500);
    fa.updateTracking();
    const live = fa.tracker.active();
    if (!live && !w.win.isFocused()) throw new SkipError('window lost foreground focus during the check (user switched apps)');
    if (!live) {
      const { BaseWindow } = await import('electron');
      throw new Error(`no active segment: win.isFocused()=${w.win.isFocused()}, ` +
        `getFocusedWindow=${BaseWindow.getFocusedWindow()?.id ?? 'null'}, our id=${w.win.id}, ` +
        `tab focused=${tab().isFocused()}, idle=${(await import('electron')).powerMonitor.getSystemIdleTime()}s`);
    }
    if (live.host !== 'track.test') throw new Error(`tracking ${live.host}`);
    fa.tracker.flush();
    const segs = fa.db.segmentsBetween(localDay(Date.now()), localDay(Date.now())).filter((s) => s.host === 'track.test');
    const ms = segs.reduce((n, s) => n + s.ended_at - s.started_at, 0);
    if (ms < 2000) throw new Error(`only ${ms} ms recorded`);
  });

  await check('history records visits in normal windows', async () => {
    if (!fa.db.searchHistory('allowed.test').length) throw new Error('no history');
  });

  await check('private window records no history', async () => {
    const before = fa.db.searchHistory('private.test').length;
    const pw = fa.openWindow({ isPrivate: true, urls: [url('private.test')] });
    await waitFor(() => !!pw.activeTab() && pw.activeTab()!.view.webContents.getTitle() === 'Test page private.test', 8000, 'private load');
    await sleep(300);
    if (fa.db.searchHistory('private.test').length !== before) throw new Error('private visit written to history');
    pw.win.close();
  });

  await check('page content decides the category on mixed sites: lecture allowed, vlog blocked', async () => {
    fa.classifier.recordPageSignal('tube.test', 'video'); // the site as a whole is "video"
    const rules = [
      fa.db.saveRule({ name: 'No video', target: { type: 'category', value: 'video' }, schedule: blockAllWeek(), enabled: true }),
      fa.db.saveRule({ name: 'No entertainment', target: { type: 'category', value: 'entertainment' }, schedule: blockAllWeek(), enabled: true }),
    ];
    fa.policyChanged();
    try {
      await load(tab(), url('tube.test', '/lecture'));
      await waitFor(() => fa.siteFor(tab().getURL(), tab())?.category === 'education', 20_000, 'lecture classified as education');
      await sleep(300);
      if (isBlockedPage(tab())) throw new Error('lecture was blocked');
      if (tab().isAudioMuted()) throw new Error('lecture left muted after the check');
      await shot('10-page-classification');
      await load(tab(), url('tube.test', '/vlog'));
      await waitFor(() => isBlockedPage(tab()), 20_000, 'vlog blocked after its content was checked');
    } finally {
      for (const id of rules) fa.db.deleteRule(id);
      fa.policyChanged();
    }
  });

  await check('real websites load and are not blocked (YouTube, Wikipedia, GitHub)', async () => {
    const sites = ['https://www.youtube.com/', 'https://en.wikipedia.org/wiki/Web_browser', 'https://github.com/'];
    const problems: string[] = [];
    let reached = 0;
    for (const site of sites) {
      const wc = tab();
      void wc.loadURL(site).catch(() => {});
      try {
        await waitFor(() => !wc.isLoading() && wc.getURL() !== '', 30_000, `load ${site}`);
      } catch { /* judged below */ }
      const now = wc.getURL();
      if (now.startsWith('focus://app/app.html#/error')) {
        const code = new URLSearchParams(now.split('?')[1] ?? '').get('code');
        if (code === '-105' || code === '-106') continue; // no DNS / offline: environment, not the browser
        problems.push(`${site}: network error ${code}`);
      } else if (isBlockedPage(wc)) problems.push(`${site}: wrongly blocked (${blockedReason(wc)})`);
      else if (!wc.getTitle()) problems.push(`${site}: no page title`);
      else reached++;
    }
    if (problems.length) throw new Error(problems.join('; '));
    if (!reached) throw new SkipError('no internet access');
  });

  await check('tab groups keep tabs together, collapse, expand and close', async () => {
    const a = w.createTab(NEW_TAB_URL, { activate: false });
    const b = w.createTab(NEW_TAB_URL, { activate: false });
    const c = w.createTab(NEW_TAB_URL, { activate: false });
    const gid = w.addToNewGroup(a.id);
    if (gid === null) throw new Error('group not created');
    w.updateGroup(gid, { title: 'Research' });
    w.addToGroup(c.id, gid); // c is not next to a: it must move into the group
    const order = w.tabs.map((t) => t.id);
    if (Math.abs(order.indexOf(a.id) - order.indexOf(c.id)) !== 1) throw new Error(`group not contiguous: ${order.join(',')}`);
    if (w.state().groups.find((g) => g.id === gid)?.title !== 'Research') throw new Error('title not stored');
    await sleep(300);
    await shot('09-tab-groups');
    w.activate(b.id);
    w.updateGroup(gid, { collapsed: true });
    if (!w.groups.get(gid)?.collapsed) throw new Error('did not collapse');
    w.activate(a.id);
    if (w.groups.get(gid)?.collapsed) throw new Error('activating a tab in a collapsed group should expand it');
    w.removeFromGroup(c.id);
    if (w.tabs.find((t) => t.id === c.id)?.groupId !== null) throw new Error('remove failed');
    w.closeGroup(gid);
    if (w.groups.has(gid) || w.tabs.some((t) => t.id === a.id)) throw new Error('close group failed');
    w.closeTab(b.id);
    w.closeTab(c.id);
  });

  await check('dashboard renders with real data', async () => {
    await load(tab(), 'focus://app/app.html#/dashboard');
    await sleep(800);
    await shot('05-dashboard');
    await load(tab(), 'focus://app/app.html#/blocking');
    await sleep(500);
    await shot('06-blocking');
    // The "Block a website" form, opened the way a user would.
    await tab().executeJavaScript(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Block a website'))?.click()`);
    await sleep(400);
    await shot('06b-blocking-form');
    await load(tab(), 'focus://app/app.html#/blocking?tab=limits');
    await sleep(500);
    await shot('06c-limits');
    await load(tab(), 'focus://app/app.html#/focus');
    await sleep(500);
    await shot('07-focus');
    await load(tab(), NEW_TAB_URL);
    await sleep(500);
    await shot('08-newtab');
  });

  await check('on simulated 2G, ad blocking + Data Saver load the page faster with fewer bytes', async () => {
    const ses = tab().session;
    // The test server throttles these responses to a simulated 2G link (sendOver2G).
    const run = async (fast: boolean) => {
      fa.settings.setBrowser({ blockAds: fast, dataSaver: fast ? 'on' : 'off' });
      await ses.clearCache();
      speedLog.bytes = 0;
      speedLog.saveData = false;
      const t0 = Date.now();
      await tab().loadURL(url('speed.test', '/article')).catch(() => {});
      await waitFor(() => !tab().isLoading(), 60_000, 'article load');
      const ms = Date.now() - t0;
      const heading = await tab().executeJavaScript('document.getElementById("h")?.textContent');
      if (heading !== 'Article') throw new Error(`page broken (fast=${fast})`);
      return { ms, kb: Math.round(speedLog.bytes / 1024), saveData: speedLog.saveData };
    };
    try {
      const slow = await run(false);
      const fast = await run(true);
      if (!fast.saveData) throw new Error('Save-Data header not sent in Data Saver mode');
      if (slow.saveData) throw new Error('Save-Data sent while Data Saver was off');
      if (!(fast.kb < slow.kb)) throw new Error(`no data saved: ${slow.kb} KB -> ${fast.kb} KB`);
      if (!(fast.ms < slow.ms)) throw new Error(`not faster: ${slow.ms} ms -> ${fast.ms} ms`);
      return `${slow.ms} ms / ${slow.kb} KB -> ${fast.ms} ms / ${fast.kb} KB (${Math.round((1 - fast.ms / slow.ms) * 100)}% faster)`;
    } finally {
      fa.settings.setBrowser({ blockAds: true, dataSaver: 'auto' });
    }
  });

  await check('web pages cannot call privileged APIs', async () => {
    await load(tab(), url('allowed.test'));
    const hasApi = await tab().executeJavaScript('typeof window.focusApi');
    if (hasApi !== 'undefined') throw new Error(`focusApi exposed to web page: ${hasApi}`);
  });

  server.close();
  const passed = results.filter((r) => r.ok && !r.skipped).length;
  const skipped = results.filter((r) => r.skipped).length;
  const report = [
    `Focus Browser E2E self-test — ${new Date().toISOString()}`,
    `Electron ${process.versions.electron} / Chromium ${process.versions.chrome}`,
    '',
    ...results.map((r) => `${r.skipped ? 'SKIP' : r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  — ${r.detail}` : ''}`),
    '',
    `${passed}/${results.length} passed${skipped ? `, ${skipped} skipped` : ''}`,
  ].join('\n');
  writeFileSync(join(outDir, 'report.txt'), report);
  console.log(report);
  // Skipped checks (couldn't run in this environment) don't fail the run.
  return results.every((r) => r.ok) ? 0 : 1;
}

export function prepareSelfTest(outDir: string): void {
  app.setPath('userData', join(outDir, 'profile'));
  // Test hosts (and the one real adult domain used to test the UT1 list) resolve locally.
  app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.test 127.0.0.1, MAP redgifs.com 127.0.0.1, MAP *.doubleclick.net 127.0.0.1');
}
