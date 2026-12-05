import type { NextConfig } from 'next';

// The browser talks to /api on the same origin so auth cookies stay first-party.
// In production Caddy routes /api to FastAPI; in development Next proxies it.
// Where /api is proxied. KS_API_URL wins; on Vercel the default is the deployed Render service.
const API = process.env.KS_API_URL || (process.env.VERCEL ? 'https://krishi-api-xntp.onrender.com' : 'http://127.0.0.1:8000');
const dev = process.env.NODE_ENV !== 'production';

// Next inlines its bootstrap scripts, so script-src needs 'unsafe-inline' without a nonce setup; everything else is
// locked to this origin. Map tiles are the only third-party content.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org",
  "media-src 'self' blob:",
  `connect-src 'self'${dev ? ' ws:' : ''}`,
  "font-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const config: NextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API}/api/:path*` }];
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(self), payment=()' },
      ],
    }];
  },
};
export default config;
