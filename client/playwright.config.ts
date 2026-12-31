import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PLAYWRIGHT_PORT ?? 4173);
const baseURL = `http://127.0.0.1:${port}`;
const systemChrome = [
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((candidate) => fs.existsSync(candidate));

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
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
        ...(systemChrome
          ? {
              launchOptions: {
                executablePath: systemChrome,
                args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
              },
            }
          : {}),
      },
    },
  ],
  // Build once and serve the production bundle with Vite preview. This avoids
  // sharing Vite's dev-server command lock with a developer's `npm run dev`
  // instance on port 5173; every spec mocks the API at the browser layer.
  webServer: {
    command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
