import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;

export default defineConfig({
  root,
  publicDir: resolve(root, '../public'),
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  build: {
    outDir: resolve(root, '../dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
        popup: resolve(root, 'popup.html'),
        settings: resolve(root, 'settings.html'),
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
  },
  test: {
    // A cached app.css would miss classes added or removed in other files.
    fsModuleCache: false,
    // stylesBudget.test.ts reads the generated stylesheet.
    css: { include: [/app\.css/] },
  },
});
