import { defineConfig } from '@playwright/test';

/**
 * Stage-gate e2e specs run against a running stack (docker compose up, or local api/worker/web).
 * BASE_URL defaults to the local web port used on this machine (3000 is taken by another project).
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  // Specs share one demo user; parallel sign-ins would reuse a TOTP code, which MFA replay protection rejects.
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:3100',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
});
