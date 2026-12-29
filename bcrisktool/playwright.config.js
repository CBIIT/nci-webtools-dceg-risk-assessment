// Browser tests for the front end. Run from this folder: npx playwright test
const fs = require('fs');
const path = require('path');
const { defineConfig, devices } = require('@playwright/test');

const PORT = process.env.E2E_PORT || 8129;
const BASE_URL = `http://127.0.0.1:${PORT}`;

// The local virtual environment when there is one, otherwise whatever "python" is (CI)
const localPython = path.join(__dirname, '.venv', 'bin', 'python');
const PYTHON = process.env.PYTHON || (fs.existsSync(localPython) ? localPython : 'python');

module.exports = defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'reports/e2e-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/e2e-html', open: 'never' }],
    ['junit', { outputFile: 'reports/e2e-junit.xml' }],
  ],
  globalSetup: require.resolve('./tests/e2e/support/global-setup.js'),
  globalTeardown: require.resolve('./tests/e2e/support/global-teardown.js'),
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  // Chromium only: JavaScript coverage is a Chromium feature
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // The app's own development server, which also serves the pages and rat-commons
  webServer: {
    command: `"${PYTHON}" bcratRest.py -p ${PORT}`,
    cwd: path.join(__dirname, 'server'),
    url: `${BASE_URL}/api/ping`,
    reuseExistingServer: !process.env.CI,
    // The server logs every request; show that only when asked (E2E_SERVER_LOG=1)
    stderr: process.env.E2E_SERVER_LOG ? 'pipe' : 'ignore',
    timeout: 30_000,
  },
});
