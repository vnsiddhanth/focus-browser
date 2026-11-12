// Runs the unit test suite under several time zones, including DST edge cases
// (America/New_York, Europe/London, a 30-minute DST zone, and a no-DST zone).
import { spawnSync } from 'node:child_process';

const zones = ['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Asia/Kolkata'];
let failed = 0;
for (const tz of zones) {
  console.log(`\n=== TZ=${tz} ===`);
  const r = spawnSync('npx', ['vitest', 'run'], { stdio: 'inherit', shell: true, env: { ...process.env, TZ: tz } });
  if (r.status !== 0) failed++;
}
console.log(failed ? `\n${failed} zone(s) failed` : '\nAll zones passed');
process.exit(failed ? 1 : 0);
