import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { randomBytes } from 'node:crypto';

export default defineConfig(({ command }) => {
  const nonce = command === 'serve' ? randomBytes(24).toString('base64') : undefined;
  return {
    root: 'apps/desktop/renderer',
    base: './',
    plugins: [
      react(),
      {
        name: 'veyleaf-dev-csp',
        apply: 'serve',
        transformIndexHtml(html) {
          return html.replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`);
        },
      },
    ],
    html: { cspNonce: nonce },
    build: { outDir: '../../../dist/renderer', emptyOutDir: true },
    server: { host: '127.0.0.1', port: 5178, strictPort: true },
  };
});
