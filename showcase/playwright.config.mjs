import { defineConfig } from '@playwright/test';

// The page is static: tests run against Python's file server on site/.
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  // Python's file server and the font fetches stall under 8 parallel browsers on this machine.
  workers: 2,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', browserName: 'chromium' },
  webServer: {
    command: 'python -m http.server 4173 --directory site',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 20_000,
  },
});
