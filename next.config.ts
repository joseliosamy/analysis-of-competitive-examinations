import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
  },
];

const privateRouteHeaders = [
  ...securityHeaders,
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Cache-Control', value: 'no-store' },
];

const PRIVATE_PREFIXES = [
  '/api/:path*',
  '/provas/:path*',
  '/provas',
  '/questoes/:path*',
  '/questoes',
  '/admin/:path*',
  '/admin',
  '/desempenho/:path*',
  '/desempenho',
  '/notas-de-corte/:path*',
  '/notas-de-corte',
  '/conta/:path*',
  '/conta',
  '/dashboard/:path*',
  '/dashboard',
  '/settings/:path*',
  '/settings',
  '/subjects/:path*',
  '/exams/:path*',
  '/imports/:path*',
  '/history/:path*',
  '/taxonomy/:path*',
  '/simulator/:path*',
  '/simulator',
];

const devDistDir =
  process.env.NODE_ENV === 'development' && process.env.NEXT_DIST_DIR?.startsWith('.tmp/')
    ? process.env.NEXT_DIST_DIR
    : undefined;

const nextConfig: NextConfig = {
  ...(devDistDir ? { distDir: devDistDir } : {}),
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ['@electric-sql/pglite'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      ...PRIVATE_PREFIXES.map((source) => ({
        source,
        headers: privateRouteHeaders,
      })),
    ];
  },
};

export default nextConfig;
