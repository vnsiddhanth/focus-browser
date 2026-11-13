// Bundles the Electron main process and preload scripts with esbuild.
// The preload must be a single self-contained file because sandboxed
// preloads can only require('electron').
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  sourcemap: true,
  external: ['electron'],
  logLevel: 'info',
};

await build({
  ...common,
  entryPoints: ['src/main/index.ts'],
  outfile: 'dist/main/index.js',
});

await build({
  ...common,
  entryPoints: ['src/preload/index.ts'],
  outfile: 'dist/preload/index.js',
});

// Classification data and the window icon ship next to the main bundle.
mkdirSync('dist/data', { recursive: true });
cpSync('data', 'dist/data', { recursive: true });
cpSync('build/icon.png', 'dist/icon.png');
cpSync('build/icon.ico', 'dist/icon.ico');
