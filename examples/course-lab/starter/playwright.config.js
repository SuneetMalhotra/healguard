// The lab runner (lab.js) sets the LAB_* variables. You do not need to edit this file.
const { defineConfig } = require('@playwright/test');
const port = process.env.LAB_PORT || '4321';

module.exports = defineConfig({
  testDir: process.env.LAB_TESTS || './tests',
  workers: 1, // one at a time, so the tables come out in a fixed order
  retries: 0,
  timeout: 20000,
  expect: { timeout: 3000 },
  reporter: [['list'], ['json', { outputFile: 'results/last-run.json' }]],
  use: { baseURL: `http://127.0.0.1:${port}`, viewport: { width: 1100, height: 760 } },
  webServer: {
    command: 'node server.js',
    url: `http://127.0.0.1:${port}/index.html`,
    env: { ...process.env, LAB_PORT: port, LAB_RELEASE: process.env.LAB_RELEASE || 'v1' },
    reuseExistingServer: false,
  },
});
