// Creates "Focus Browser" shortcuts (Start menu and Desktop) for the dev build.
//
// In development the app runs as node_modules/electron/dist/electron.exe, whose
// embedded icon is the Electron logo. Windows takes the taskbar, Alt+Tab and
// pinned icon from a Start-menu shortcut whose AppUserModelID matches the
// app's (APP_USER_MODEL_ID in src/main/windows.ts), so this shortcut carries our icon and ID.
// The installed (packaged) app gets the same from its NSIS installer.
//
// Run: npm run shortcut   (re-running overwrites the shortcuts)
const { app, shell } = require('electron');
const { join } = require('node:path');
const { existsSync } = require('node:fs');

const APP_ID = 'app.focusbrowser.desktop.dev'; // the dev ID; keep in sync with APP_USER_MODEL_ID in src/main/windows.ts

app.whenReady().then(() => {
  const root = join(__dirname, '..');
  const icon = join(root, 'build', 'icon.ico');
  if (!existsSync(icon)) {
    console.error('build/icon.ico is missing; run npm run icon first');
    app.exit(1);
    return;
  }
  const link = {
    target: process.execPath, // electron.exe
    args: `"${root}"`,
    cwd: root,
    description: 'Focus Browser',
    icon,
    iconIndex: 0,
    appUserModelId: APP_ID,
  };
  const places = [
    join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Focus Browser.lnk'),
    join(app.getPath('desktop'), 'Focus Browser.lnk'),
  ];
  let failed = false;
  for (const p of places) {
    const ok = shell.writeShortcutLink(p, existsSync(p) ? 'replace' : 'create', link);
    console.log(ok ? 'wrote' : 'FAILED', p);
    failed ||= !ok;
  }
  app.exit(failed ? 1 : 0);
});
