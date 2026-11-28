import { join, resolve } from 'node:path';

const env = (k: string, d: string) => process.env[k] ?? d;
const storage = env('STORAGE', 'local');
if (storage !== 'local' && storage !== 's3') throw new Error('STORAGE must be local or s3');

/** Repo root, from both src/ (tests) and dist/ (runtime). */
const repoRoot = resolve(__dirname, '..', '..', '..');

export const config = {
  port: Number(env('PORT', '4000')),
  production: env('NODE_ENV', 'development') === 'production',
  /** App role: NO BYPASSRLS. All tenant work goes through this. */
  databaseUrl: env('DATABASE_URL', 'postgres://jahaaz_app:jahaaz_app@127.0.0.1:5432/jahaaz'),
  /** Owner role (BYPASSRLS): migrations, identity, outbox/job relay, clock sweeper, seed only. */
  sysDatabaseUrl: env('SYS_DATABASE_URL', 'postgres://jahaaz:jahaaz@127.0.0.1:5432/jahaaz'),
  /** Local data folder for stored files and captured outgoing mail (D-42, D-43). */
  dataDir: env('DATA_DIR', join(repoRoot, '.data')),
  /** `local` stores files under dataDir; `s3` uses any S3-compatible store. */
  storage,
  s3: {
    endpoint: env('S3_ENDPOINT', 'http://localhost:9000'),
    publicEndpoint: env('S3_PUBLIC_ENDPOINT', 'http://localhost:9000'),
    bucket: env('S3_BUCKET', 'jahaaz'),
    accessKey: env('S3_ACCESS_KEY', 'jahaaz'),
    secretKey: env('S3_SECRET_KEY', 'jahaaz-secret'),
  },
  /** Empty → outgoing mail is written as .eml files under dataDir/mail. */
  smtpUrl: env('SMTP_URL', ''),
  mailFrom: env('MAIL_FROM', 'Jahaaz <no-reply@jahaaz.local>'),
  webOrigin: env('WEB_ORIGIN', 'http://localhost:3100'),
  /** 32-byte hex key for sealing secrets and signing download links. Dev default; set APP_KEY elsewhere. */
  appKey: env('APP_KEY', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  cookieSecure: env('COOKIE_SECURE', 'false') === 'true',
  session: { idleHours: 12, absoluteDays: 7 },
  upload: { maxBytes: 15 * 1024 * 1024 },
};
