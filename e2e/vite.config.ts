import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { readSettings } from './support/settings.ts';

const { backendPort, frontendPort } = readSettings();

export default defineConfig({
  root: fileURLToPath(new URL('../frontend', import.meta.url)),
  preview: {
    host: '127.0.0.1',
    port: frontendPort,
    strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${backendPort}`, ws: true } },
  },
});
