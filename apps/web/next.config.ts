import type { NextConfig } from 'next';

const api = process.env.API_URL ?? 'http://localhost:4000';

const config: NextConfig = {
  // Same-origin API: the session cookie stays first-party and SameSite=strict works.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/:path*` }];
  },
  poweredByHeader: false,
};
export default config;
