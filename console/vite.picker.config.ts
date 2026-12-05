import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The worktree picker's script, built after the console (vite.config.ts) into the same folder.
// It is one file, assets/picker.js. Its page is public/picker.html, which the console's build
// copies, and it draws with the console's style sheet, so this build writes nothing else.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  publicDir: false,
  build: {
    outDir: mode === 'demo' ? 'dist' : '../internal/webui/next',
    emptyOutDir: false,
    target: 'es2020',
    modulePreload: false,
    rollupOptions: {
      input: 'src/picker.tsx',
      output: { entryFileNames: 'assets/picker.js', chunkFileNames: 'assets/picker-[name].js', assetFileNames: 'assets/picker-[name][extname]' },
    },
  },
}));
