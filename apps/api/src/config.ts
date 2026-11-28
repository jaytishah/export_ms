const env = (k: string, d: string) => process.env[k] ?? d;

export const config = {
  port: Number(env('PORT', '4000')),
  production: env('NODE_ENV', 'development') === 'production',
  /** App role: NO BYPASSRLS. All tenant work goes through this. */
  databaseUrl: env('DATABASE_URL', 'postgres://jahaaz_app:jahaaz_app@localhost:5433/jahaaz'),
  /** Owner role: migrations, identity (users/sessions), outbox relay, clock sweeper, seed only. */
  sysDatabaseUrl: env('SYS_DATABASE_URL', 'postgres://jahaaz:jahaaz@localhost:5433/jahaaz'),
  redisUrl: env('REDIS_URL', 'redis://localhost:6379'),
  s3: {
    endpoint: env('S3_ENDPOINT', 'http://localhost:9000'),
    publicEndpoint: env('S3_PUBLIC_ENDPOINT', 'http://localhost:9000'),
    bucket: env('S3_BUCKET', 'jahaaz'),
    accessKey: env('S3_ACCESS_KEY', 'jahaaz'),
    secretKey: env('S3_SECRET_KEY', 'jahaaz-secret'),
  },
  smtpUrl: env('SMTP_URL', 'smtp://localhost:1025'),
  mailFrom: env('MAIL_FROM', 'Jahaaz <no-reply@jahaaz.local>'),
  webOrigin: env('WEB_ORIGIN', 'http://localhost:3100'),
  /** 32-byte hex key for sealing secrets (TOTP seeds, connector credentials). */
  appKey: env('APP_KEY', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  cookieSecure: env('COOKIE_SECURE', 'false') === 'true',
  session: { idleHours: 12, absoluteDays: 7 },
  upload: { maxBytes: 15 * 1024 * 1024 },
};
