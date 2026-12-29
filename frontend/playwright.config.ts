import { defineConfig, devices } from '@playwright/test';

const PORT = 8100;

export default defineConfig({
  testDir: 'e2e',
  // One database is shared, so the specs run one at a time.
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: {
    command: '../scripts/start.sh',
    url: `http://localhost:${PORT}/api/v1/health`,
    env: { PORT: `${PORT}`, DATABASE_URL: 'postgresql:///trustlens_e2e' },
    timeout: 180_000,
  },
});
