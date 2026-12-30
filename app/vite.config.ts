import type { Server } from 'node:http';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { createRooms } from './server/app.ts';
import { noEval } from './scripts/closures.ts';
import { env, publicConfig } from './server/env.ts';
import { headersFor, page } from './server/headers.ts';

/** Runs the room service inside the dev server, so `npm run dev` is one process on one address. */
function rooms(): Plugin {
  return {
    name: 'jukebox-rooms',
    apply: 'serve',
    configureServer(server) {
      const service = createRooms();
      if (server.httpServer) service.attach(server.httpServer as Server);
      server.httpServer?.on('close', () => void service.close());
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url ?? '/', 'http://x').pathname;
        for (const [k, v] of Object.entries(headersFor(path))) {
          // Fast refresh needs one inline script. The built app doesn't, and keeps the strict policy.
          if (k !== 'Cache-Control') res.setHeader(k, v.replace("script-src 'self' https", "script-src 'self' 'unsafe-inline' https"));
        }
        void service.http(req, res, next);
      });
      server.httpServer?.once('listening', () => {
        const c = publicConfig();
        if (c.reachable) server.config.logger.info(`\n  For guests: ${c.shareBase}\n`);
      });
    },
  };
}

/** The review copy sits on plain file hosting, where the security policy has to travel inside the page. */
const review = (): Plugin => ({
  name: 'jukebox-review', apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', injectTo: 'head-prepend', attrs: { 'http-equiv': 'Content-Security-Policy', content: page.split('; ').filter((p) => !p.startsWith('frame-ancestors')).join('; ').replace("connect-src 'self'", "connect-src 'self' https://www.youtube.com") } }],
});

export default defineConfig(({ mode }) => ({
  // The review copy runs in a folder or at the top of a domain. See src/root.ts.
  base: mode === 'review' ? './' : '/',
  plugins: [react(), noEval(), rooms(), ...(mode === 'review' ? [review()] : [])],
  server: { host: env.host, port: env.port, strictPort: true },
  optimizeDeps: { exclude: ['essentia.js'] },
  worker: { format: 'es', plugins: () => [noEval()], rollupOptions: { output: { entryFileNames: 'assets/[name]-[hash].js' } } },
  build: { target: 'es2022', sourcemap: false },
  test: { include: ['tests/unit/**/*.test.ts'] },
}));
