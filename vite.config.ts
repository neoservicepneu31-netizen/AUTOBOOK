import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Fix: Import process as a default export from node:process to avoid issues with named exports in some environments
import process from 'process';

import project from './services/project.js';

export default defineConfig(({ command }) => {
  if (command === 'serve' && process.env.VERCEL_ENV === 'production') throw new Error('Serveur local réservé à la recette');
  return {
    define: { __AUTOBOOK_WEB__: JSON.stringify(project) },
    plugins: [react(), {
      name: 'autobook-environment',
      transformIndexHtml(html) {
        return project.projectId === 'autobook-test-nsp'
          ? html.replace('<title>AUTOBOOK</title>', '<title>AutoBook · Recette</title><meta name="robots" content="noindex,nofollow">')
            .replace('<div id="root">','<div style="background:#fde68a;color:#191919;text-align:center;font:600 13px/26px sans-serif">TEST · Données fictives uniquement</div><div id="root">')
          : html;
      }
    }, {
      name: 'autobook-worker',
      generateBundle() {
        for (const fileName of ['sw.js', 'manifest.json']) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync(fileName) });
        }
      }
    }],
    server: {
      hmr: false,
    },
    build: {
      chunkSizeWarningLimit: 2500,
      rollupOptions: {
        output: {
          manualChunks: {

            'react-vendor': ['react', 'react-dom'],
            'icons-vendor': ['lucide-react'],
          },
        },
      },
    },
  };
});
