// Runs the in-app end-to-end self-test against the built app.
// Output (report + screenshots) goes to out/e2e/<timestamp>/.
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import electron from 'electron';

const outDir = resolve('out', 'e2e', new Date().toISOString().replace(/[:.]/g, '-'));
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// E2E_EXE=<path to packaged Focus Browser.exe> tests the installed build instead of the dev build.
const exe = process.env.E2E_EXE;
const child = spawn(exe ?? electron, exe ? [] : ['.'], {
  stdio: 'inherit',
  env: { ...process.env, FOCUS_SELFTEST: outDir, ELECTRON_ENABLE_LOGGING: '1' },
});
const timer = setTimeout(() => {
  console.error('E2E timed out after 300 s');
  child.kill();
  process.exit(2);
}, 300_000);
child.on('exit', (code) => {
  clearTimeout(timer);
  console.log(`\nE2E output: ${join(outDir)}`);
  process.exit(code ?? 1);
});
