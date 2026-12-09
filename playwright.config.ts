import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.CARDFORGE_E2E_BASE_URL || 'http://localhost:9002';
// CI runs the browser lane against a production build (`next build` first) so
// route compilation never happens inside a test timeout. Local runs keep `npm run dev`.
const productionServer = process.env.CARDFORGE_E2E_SERVER === 'production';
const chromiumExecutablePath = process.env.CARDFORGE_E2E_CHROMIUM_EXECUTABLE_PATH?.trim();

export default defineConfig({
  testDir: './tests/product/workflows',
  reporter: process.env.CI
    ? [['line'], ['html', { open: 'never' }]]
    : 'list',
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  webServer: process.env.CARDFORGE_E2E_SKIP_WEBSERVER ? undefined : {
    command: productionServer ? 'npm run start -- -p 9002' : 'npm run dev',
    env: { CARDFORGE_E2E_BROWSER: 'true' },
    url: baseURL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumExecutablePath ? { launchOptions: { executablePath: chromiumExecutablePath } } : {}),
      },
    },
  ],
});
