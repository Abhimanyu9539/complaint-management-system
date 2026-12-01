import { defineConfig } from '@playwright/test';

// The page is static: tests run against Python's file server on site/.
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', browserName: 'chromium' },
  webServer: {
    command: 'python -m http.server 4173 --directory site',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 20_000,
  },
});
