import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Two builds of one source tree:
//   vite build              the console the agentflow binary embeds (internal/webui/next)
//   vite build --mode demo  the same console on example data, for the browser tests (dist/)
// The embedded build is output and is never committed: `make console` writes it, and a binary built
// without it serves a placeholder page. `npm run build` empties the folder first
// (scripts/clean-next.mjs keeps the tracked .gitkeep), so Vite does not. The file names are fixed,
// without hashes. The daemon serves them with `Cache-Control: no-store`.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  // the event stream's SharedWorker: one classic script with a fixed name, same-origin like the rest
  worker: { format: 'iife', rollupOptions: { output: { entryFileNames: 'assets/event-worker.js' } } },
  build: {
    outDir: mode === 'demo' ? 'dist' : '../internal/webui/next',
    emptyOutDir: mode === 'demo',
    target: 'es2020',
    // one script on purpose: the console is served from this machine, not over a network
    chunkSizeWarningLimit: 800,
    // the daemon's Content-Security-Policy allows only same-origin files: no inlined module preload helper
    modulePreload: false,
    // fonts and images stay files: `font-src` is not in the policy, and `data:` is allowed for images only
    assetsInlineLimit: (file: string) => /\.svg$/.test(file),
    rollupOptions: {
      output: {
        entryFileNames: 'assets/console.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
}));
