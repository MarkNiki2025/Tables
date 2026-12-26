import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const source = fileURLToPath(new URL('./src', import.meta.url));
const envFile = new URL('../docker/.env', import.meta.url);
const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: /^@(?=\/)/, replacement: source },
      {
        find: /^@(?=(app|pages|features|entities|components|i18n)(\/|$))/,
        replacement: `${source}/`,
      },
    ],
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${env.PORT ?? '3000'}`, ws: true } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/tests/testSetup.ts'],
    testTimeout: 15_000,
  },
});
