import { defineConfig, devices } from '@playwright/test';

const PORT = 5199, DEV = 5198, data = '/tmp/jukebox-e2e';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // One server, and rooms are limited per minute, so the tests take turns.
  workers: 1,
  use: { baseURL: `http://127.0.0.1:${PORT}`, ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure', launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } },
  webServer: [
    // The built app with its real security headers. Only YouTube's title lookup is stubbed.
    { command: 'npm run build && node --import ./tests/e2e/stub.ts server/index.ts', url: `http://127.0.0.1:${PORT}`, env: { PORT: String(PORT), DATA_DIR: data }, timeout: 120_000 },
    // The dev server, for tests that import a module by itself.
    { command: 'npx vite --bypass-lock', url: `http://127.0.0.1:${DEV}`, env: { PORT: String(DEV), DATA_DIR: `${data}-dev` } },
  ],
});
