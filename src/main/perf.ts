import { app } from 'electron';
import { appendFileSync } from 'node:fs';

/**
 * Startup timing marks, in ms since the main process started
 * (performance.now() is relative to process start in Node).
 * With FOCUS_PERF=<file>, the marks are appended to that file as one JSON line
 * once the first page has loaded, and the app exits (used by scripts/perf.mjs).
 */
const marks: Record<string, number> = {};

/** Marks a renderer may report (via IPC 'perf:mark'). */
export const RENDERER_MARKS = new Set(['newtab-ready']);

export function mark(name: string): void {
  if (marks[name] !== undefined) return;
  marks[name] = Math.round(performance.now());
  // 'newtab-ready' = the new tab page has rendered its data: what the user sees.
  if (name === 'newtab-ready') {
    console.log(`[focus] startup: ${Object.entries(marks).map(([k, v]) => `${k}=${v}ms`).join(' ')}`);
    const out = process.env.FOCUS_PERF;
    if (out) {
      appendFileSync(out, `${JSON.stringify(marks)}\n`);
      setTimeout(() => app.exit(0), 200);
    }
  }
}

export function startupMarks(): Readonly<Record<string, number>> {
  return marks;
}
