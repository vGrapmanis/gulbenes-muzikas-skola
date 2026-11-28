import type { NextConfig } from 'next';

// Origin of an absolute URL env var, or null for relative/missing values.
function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

const supabaseOrigin = originOf(process.env.NEXT_PUBLIC_SUPABASE_URL);
const mediaOrigin = originOf(process.env.NEXT_PUBLIC_MEDIA_BASE_URL);

// CSP. 'unsafe-inline' for scripts is required by Next.js hydration without a
// per-request nonce, and nonces would need middleware (CLAUDE.md rule 2).
// Admin uploads go server → R2, so R2 is not needed in connect-src.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  ['img-src', "'self'", 'data:', 'blob:', 'https://media.gulbenesms.lv', mediaOrigin]
    .filter(Boolean)
    .join(' '),
  "font-src 'self'",
  [
    'connect-src',
    "'self'",
    supabaseOrigin,
    supabaseOrigin?.replace(/^https:/, 'wss:'),
  ]
    .filter(Boolean)
    .join(' '),
  // Contacts page: Google Maps embed (loaded only after the visitor clicks).
  'frame-src https://maps.google.com https://www.google.com',
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  'upgrade-insecure-requests',
].join('; ');

// Baseline security headers for every Worker-rendered response. Static assets
// served by the ASSETS binding get theirs from public/_headers — keep in sync.
// includeSubDomains is safe: media.gulbenesms.lv (R2) is served over HTTPS only.
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=15552000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
  // Enforced since 2026-11-28 after a clean Report-Only check of every section.
  // To debug a new embed, temporarily switch the key back to
  // 'Content-Security-Policy-Report-Only'.
  { key: 'Content-Security-Policy', value: csp },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // One canonical host: www.gulbenesms.lv → gulbenesms.lv (SITE_URL).
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'www.gulbenesms.lv' }],
        destination: 'https://gulbenesms.lv/:path*',
        permanent: true,
      },
    ];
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
