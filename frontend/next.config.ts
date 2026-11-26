import type { NextConfig } from 'next';
import path from 'node:path';

const config: NextConfig = {
  transpilePackages: ['@nova/shared'],
  turbopack: { root: path.join(__dirname, '..') },
  poweredByHeader: false,
  // en-têtes de base aussi sur les fichiers statiques (les pages reçoivent la CSP complète via proxy.ts)
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    ] }];
  },
};
export default config;
