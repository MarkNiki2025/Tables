import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // The empty prefix also loads PORT, which has no VITE_ prefix. It stays in this
  // file: only variables prefixed with VITE_ reach the browser code.
  const env = loadEnv(mode, '..', '');

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': `http://127.0.0.1:${env.PORT ?? '3000'}` },
    },
  };
});
