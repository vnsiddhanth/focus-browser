import { app, Menu, protocol } from 'electron';
import { join } from 'node:path';
import { FocusApp } from './app';
import { registerIpc } from './ipc';
import { mark } from './perf';
import { prepareSelfTest, runSelfTest } from './selftest';
import { APP_USER_MODEL_ID } from './windows';

mark('main-module-loaded');

// `npm run e2e` sets FOCUS_SELFTEST to an output directory: isolated profile,
// offline test hosts, automated checks, then exit with the result.
const selfTestDir = process.env.FOCUS_SELFTEST;
if (selfTestDir) {
  prepareSelfTest(selfTestDir);
  // The test window often can't come to the front while someone is using the
  // PC; Windows then treats it as hidden and Chromium stops painting it, so
  // screenshots show stale frames. Keep it painting during self-tests only.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
}
// Benchmarks (scripts/perf.mjs) use their own profile, never the user's.
if (process.env.FOCUS_USER_DATA) app.setPath('userData', process.env.FOCUS_USER_DATA);

// focus:// hosts the browser's own UI. Registered before 'ready' so it behaves
// like a secure, standard origin (fetch, CSP, storage).
protocol.registerSchemesAsPrivileged([
  { scheme: 'focus', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
]);

app.setAppUserModelId(APP_USER_MODEL_ID);
// No default File/Edit/View/Window menu: the toolbar's ⋮ menu replaces it, and
// all shortcuts are handled per-window (windows.ts onKey). Must run before any
// window is created.
Menu.setApplicationMenu(null);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let focusApp: FocusApp | null = null;
  const startMark = performance.now();

  app.on('second-instance', (_e, argv) => {
    const url = argv.find((a) => /^https?:\/\//.test(a));
    if (focusApp) {
      if (url) focusApp.openInTab(url);
      else focusApp.openWindow({ isPrivate: false });
    }
  });

  app.on('window-all-closed', () => app.quit());

  app.on('before-quit', () => {
    focusApp?.shutdown();
    focusApp = null;
  });

  void app.whenReady().then(() => {
    mark('app-ready');
    // dist/main/index.js -> app root is two levels up.
    const root = join(__dirname, '..', '..');
    focusApp = new FocusApp(app.getPath('userData'), root);
    registerIpc(focusApp);
    focusApp.start();
    mark('services-ready');
    const ms = Math.round(performance.now() - startMark);
    // Cold-start measurement for docs/TESTING.md: process start -> services ready.
    console.log(`[focus] services ready in ${ms} ms (process uptime ${Math.round(process.uptime() * 1000)} ms)`);
    if (selfTestDir) {
      void runSelfTest(focusApp, selfTestDir).then((code) => {
        focusApp?.shutdown();
        focusApp = null;
        app.exit(code);
      });
    }
  });
}
