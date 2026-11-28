import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Set before globalSetup and workers start (test.env is not visible to globalSetup).
Object.assign(process.env, {
  DATABASE_URL: 'postgres://jahaaz_app:jahaaz_app@localhost:5433/jahaaz_test',
  SYS_DATABASE_URL: 'postgres://jahaaz:jahaaz@localhost:5433/jahaaz_test',
  S3_BUCKET: 'jahaaz-test',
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
