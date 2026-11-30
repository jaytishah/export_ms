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

const DEV_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

/**
 * Production refuses development secrets and insecure cookies. A local production-mode stack (docker compose)
 * opts out with ALLOW_DEV_SECRETS=true; never set it on a reachable server.
 */
export function productionProblems(c = config, allowDev = process.env.ALLOW_DEV_SECRETS === 'true'): string[] {
  if (!c.production || allowDev) return [];
  const problems: string[] = [];
  if (!/^[0-9a-f]{64}$/i.test(c.appKey) || c.appKey === DEV_KEY) problems.push('APP_KEY must be a new 64-character hex key (openssl rand -hex 32)');
  if (!c.cookieSecure) problems.push('COOKIE_SECURE must be true behind HTTPS');
  for (const [name, url] of [['DATABASE_URL', c.databaseUrl], ['SYS_DATABASE_URL', c.sysDatabaseUrl]] as const) {
    if (/:\/\/(jahaaz_app:jahaaz_app|jahaaz:jahaaz)@/.test(url)) problems.push(`${name} uses the development password`);
  }
  if (c.storage === 's3' && c.s3.secretKey === 'jahaaz-secret') problems.push('S3_SECRET_KEY uses the development value');
  if (!c.webOrigin.startsWith('https://')) problems.push('WEB_ORIGIN must be the public https:// address');
  return problems;
}

export function assertProductionConfig() {
  const problems = productionProblems();
  if (problems.length) throw new Error(`Refusing to start in production:\n- ${problems.join('\n- ')}`);
}
