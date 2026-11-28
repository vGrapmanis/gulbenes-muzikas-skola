import type { NextConfig } from 'next';

// Baseline security headers for every response. HSTS is also configurable in the
// Cloudflare dashboard; sending it from the app keeps it in version control.
// includeSubDomains is safe: media.gulbenesms.lv (R2) is served over HTTPS only.
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=15552000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '25mb',
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'media.gulbenesms.lv',
      },
    ],
  },
};

export default nextConfig;
