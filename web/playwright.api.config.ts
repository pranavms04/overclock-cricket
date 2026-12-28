import { randomUUID } from 'node:crypto'
import { defineConfig, devices } from '@playwright/test'

/** The tagger against a real API and database. Needs OVERCLOCK_TEST_DATABASE_URL. */
process.env.E2E_PASSWORD ??= randomUUID()

export default defineConfig({
  testDir: 'e2e-api',
  outputDir: 'test-results-api',
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:4174',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'uv run --directory ../api python -m tests.e2e_server',
      url: 'http://localhost:8001/health',
      reuseExistingServer: false,
    },
    {
      command:
        'npx vite build --outDir dist-api --logLevel error && npx vite preview --outDir dist-api --port 4174 --strictPort',
      url: 'http://localhost:4174',
      env: { VITE_API_URL: 'http://localhost:8001' },
      reuseExistingServer: false,
    },
  ],
})
