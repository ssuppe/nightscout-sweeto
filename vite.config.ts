/// <reference types="vitest" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  const makeNurseProxy = (prefix: RegExp) => ({
    target: (env.NURSE_NIGHTSCOUT_URL || 'https://placeholder-url.com').replace(/\/+$/, ''),
    changeOrigin: true,
    rewrite: (path: string) => {
      const cleanPath = path.replace(prefix, '');
      const token = env.NURSE_NIGHTSCOUT_TOKEN || '';
      if (!token) return cleanPath;
      const separator = cleanPath.includes('?') ? '&' : '?';
      return `${cleanPath}${separator}token=${encodeURIComponent(token)}`;
    },
    configure: (proxy: { on: (event: string, cb: (...args: any[]) => void) => void }) => {
      proxy.on('proxyReq', (proxyReq, req, res) => {
        const accessCode = env.NURSE_ACCESS_CODE || '';
        if (!accessCode || req.headers['x-nurse-access-code'] !== accessCode) {
          proxyReq.destroy();
          if (!res.headersSent) {
            res.writeHead(401, { 'Content-Type': 'text/plain' });
            res.end('Unauthorized');
          }
          return;
        }
        proxyReq.removeHeader('x-nurse-access-code');
      });
    },
  });

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/api/nurse': makeNurseProxy(/^\/api\/nurse/),
        '/sweeto/api/nurse': makeNurseProxy(/^\/sweeto\/api\/nurse/),
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/setupTests.ts'],
    },
  };
});
