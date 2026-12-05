import { defineConfig } from '@playwright/test';

// Runs against a production build (`npm run build` then the standalone server)
// and a dev API with seed data (`python -m scripts.seed`). Set KS_E2E_URL to test elsewhere.
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: process.env.KS_E2E_URL ?? 'http://localhost:3100', locale: 'bn-BD' },
});
