import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against a real backend (with a seeded database) and the Vite dev server.
 *   cd backend && npm run db:seed && npm run dev
 *   cd frontend && npm run test:e2e
 * Set PW_CHROME_CHANNEL=chrome to use an installed Google Chrome instead of Playwright's Chromium.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_APP_URL ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHROME_CHANNEL || undefined } }],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
