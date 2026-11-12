import { resolve } from 'node:path';

const __dirname = import.meta.dirname;
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Renderer bundles for the browser chrome (toolbar/tabs) and the internal
// focus:// application pages. Served by the focus:// protocol handler.
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  plugins: [react()],
  build: {
    outDir: resolve(__dirname, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome140',
    rollupOptions: {
      input: {
        chrome: resolve(__dirname, 'src/renderer/chrome.html'),
        app: resolve(__dirname, 'src/renderer/app.html'),
      },
    },
  },
});

