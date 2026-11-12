// Startup benchmark: launches the built app N times and records timing marks
// (ms since main-process start) until the first page has loaded.
//   node scripts/perf.mjs [runs=7] [label]
// Uses a dedicated benchmark profile under out/perf/, never the user's profile.
// "first launch" = brand-new profile (first-run onboarding page);
// "repeat launch" = the same profile reused (typical everyday launch).
// Note: OS file caches are warm after the first run; a true post-reboot cold
// start is not measured here.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import electron from 'electron';

const runs = Number(process.argv[2] ?? 7);
const label = process.argv[3] ?? 'run';
const base = resolve('out', 'perf');
mkdirSync(base, { recursive: true });

function launch(profile, outFile) {
  const r = spawnSync(electron, ['.'], {
    env: { ...process.env, FOCUS_PERF: outFile, FOCUS_USER_DATA: profile },
    timeout: 60_000,
    stdio: 'ignore',
  });
  if (r.error) throw r.error;
}

function readMarks(file) {
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

function summarize(name, samples) {
  const keys = ['main-module-loaded', 'app-ready', 'services-ready', 'window-shown', 'first-page-loaded', 'newtab-ready'];
  const row = Object.fromEntries(keys.map((k) => [k, median(samples.map((s) => s[k]).filter((v) => v !== undefined))]));
  console.log(`${name.padEnd(14)} n=${samples.length}  ` + keys.map((k) => `${k}=${row[k]}ms`).join('  '));
  return { name, n: samples.length, median: row, samples };
}

// First launch: fresh profile each time.
const firstFile = join(base, `${label}-first.jsonl`);
rmSync(firstFile, { force: true });
for (let i = 0; i < runs; i++) {
  const profile = join(base, `profile-fresh-${i}`);
  rmSync(profile, { recursive: true, force: true });
  launch(profile, firstFile);
  rmSync(profile, { recursive: true, force: true });
}

// Repeat launches: one profile, reused (first launch discarded as warm-up).
const repeatFile = join(base, `${label}-repeat.jsonl`);
rmSync(repeatFile, { force: true });
const warmProfile = join(base, 'profile-warm');
rmSync(warmProfile, { recursive: true, force: true });
launch(warmProfile, join(base, 'warmup.jsonl'));
for (let i = 0; i < runs; i++) launch(warmProfile, repeatFile);

const result = {
  label,
  date: new Date().toISOString(),
  machine: process.env.COMPUTERNAME ?? '',
  first: summarize('first launch', readMarks(firstFile)),
  repeat: summarize('repeat launch', readMarks(repeatFile)),
};
writeFileSync(join(base, `${label}.json`), JSON.stringify(result, null, 2));
console.log(`\nSaved out/perf/${label}.json`);
