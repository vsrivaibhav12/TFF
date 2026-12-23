const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co' },
    ],
  },
  // This folder is the root even when a parent folder also has a lockfile (a git worktree).
  turbopack: { root: __dirname },
  // AGENTS.md is written by hand: next dev must not add its own blocks to it.
  agentRules: false,
  // R-7: Security headers for the financial portal
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(self), payment=()',
          },
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-eval' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline' fonts.googleapis.com",
              "font-src 'self' fonts.gstatic.com",
              "img-src 'self' data: blob: *.supabase.co",
              // http://127.0.0.1:4318 is the Tally connector on the office computer (read-only, loopback only).
              "connect-src 'self' *.supabase.co *.supabase.in wss://*.supabase.co http://127.0.0.1:4318",
              "base-uri 'self'",
              "form-action 'self'",
              "frame-ancestors 'none'",
            ].join('; '),
          },
        ],
      },
    ];
  },
  experimental: {
    agentUpgrade: false,
    // Seconds a page already loaded (dynamic) or loaded early on hover (static) may be shown again without asking
    // the server. Saving anything clears both, so people always see their own changes at once.
    staleTimes: { dynamic: 30, static: 60 },
    optimizePackageImports: [
      'lucide-react',
      'framer-motion',
      'recharts',
      '@tanstack/react-table',
      '@tanstack/react-virtual',
      '@dnd-kit/core',
      '@dnd-kit/sortable',
      '@dnd-kit/utilities',
    ],
    serverActions: {
      bodySizeLimit: '10mb',
      // Allow the preview domain (request goes through K8s ingress + FastAPI proxy on 8001 -> 3000)
      allowedOrigins: [
        'localhost:3000',
        '127.0.0.1:3000',
        '127.0.0.1:8001',
        'portal.fiscalfulcrum.in',
        'fiscalfulcrum.in',
      ],
    },
  },
};

// The old Collections pages became part of Billing.
nextConfig.redirects = async () => [
  { source: '/admin/collections', destination: '/admin/billing', permanent: false },
  { source: '/admin/collections/analytics', destination: '/admin/billing/analytics', permanent: false },
  { source: '/admin/collections/unbilled', destination: '/admin/billing/unbilled', permanent: false },
  { source: '/admin/collections/:path*', destination: '/admin/billing', permanent: false },
  { source: '/team/collections/:path*', destination: '/team/billing', permanent: false },
  { source: '/team/collections', destination: '/team/billing', permanent: false },
];

module.exports = withBundleAnalyzer(nextConfig);
