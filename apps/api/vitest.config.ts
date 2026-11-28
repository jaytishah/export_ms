import { resolve } from 'node:path';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Set before globalSetup and workers start (test.env is not visible to globalSetup).
const port = process.env.JAHAAZ_TEST_DB_PORT ?? '5432';
Object.assign(process.env, {
  DATABASE_URL: `postgres://jahaaz_app:jahaaz_app@127.0.0.1:${port}/jahaaz_test`,
  SYS_DATABASE_URL: `postgres://jahaaz:jahaaz@127.0.0.1:${port}/jahaaz_test`,
  DATA_DIR: resolve(__dirname, '..', '..', '.data', 'test'),
  STORAGE: 'local',
  SMTP_URL: '',
  NODE_ENV: 'test',
});

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
});
