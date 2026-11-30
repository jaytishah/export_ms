import { describe, expect, it } from 'vitest';
import { config, productionProblems } from '../src/config';

describe('production configuration guard', () => {
  const prod = { ...config, production: true };

  it('lists every development secret and insecure setting', () => {
    expect(productionProblems(prod, false)).toEqual([
      'APP_KEY must be a new 64-character hex key (openssl rand -hex 32)',
      'COOKIE_SECURE must be true behind HTTPS',
      'DATABASE_URL uses the development password',
      'SYS_DATABASE_URL uses the development password',
      'WEB_ORIGIN must be the public https:// address',
    ]);
  });

  it('accepts a hardened configuration, and development or an explicit local opt-out', () => {
    const hardened = {
      ...prod, appKey: 'a'.repeat(64), cookieSecure: true, webOrigin: 'https://app.example.com',
      databaseUrl: 'postgres://jahaaz_app:Str0ng@db:5432/jahaaz', sysDatabaseUrl: 'postgres://jahaaz:0ther@db:5432/jahaaz',
    };
    expect(productionProblems(hardened, false)).toEqual([]);
    expect(productionProblems(config, false)).toEqual([]);
    expect(productionProblems(prod, true)).toEqual([]);
  });
});
