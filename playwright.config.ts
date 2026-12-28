import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'node apps/server/dist/api.js',
    env: {
      NODE_ENV: 'test',
      SERVE_STATIC: 'true',
      RUN_WORKER_IN_API: 'false',
      PORT: '4173',
      APP_URL: 'http://127.0.0.1:4173',
      LOG_LEVEL: 'error',
      DATABASE_URL: '',
    },
    url: 'http://127.0.0.1:4173/health',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
