import path from 'node:path'
import type { NextConfig } from 'next'
import { withSentryConfig } from '@sentry/nextjs/config'

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../../'),
  // The generated Ops Prisma client and ops-pdf's committed fonts are loaded by path, so the trace must
  // include them (S11-T02: packages/ops-pdf/src/fonts.ts finds the fonts from the working directory).
  outputFileTracingIncludes: {
    '/**': ['../../packages/ops-db/generated/client/**', '../../packages/ops-pdf/fonts/**'],
  },
  // Type checking is CI's job (`checks`), not the build's, as in apps/web.
  typescript: { ignoreBuildErrors: true },
  poweredByHeader: false,
  // S37-T03: Next 16.5's dev-tools indicator injects focusable controls and inline styles into every page under
  // `next dev` (keyboard and CSP specs then trip on it). Production never has it; errors still show in the overlay.
  devIndicators: false,
  images: { unoptimized: true },
  // S08: the intake parsers load native or worker code that must not be bundled (pdfjs legacy build, SheetJS
  // in a worker thread, sharp's native binary, exceljs and mammoth's zip readers).
  serverExternalPackages: [
    '@prisma/client',
    '.prisma/client',
    '@indus/ops-db',
    'pdfjs-dist',
    'xlsx',
    'sharp',
    'exceljs',
    'mammoth',
    // S11-T02: the PDF renderer (yoga, fontkit, its own React reconciler) runs as Node, never bundled.
    '@react-pdf/renderer',
  ],
  transpilePackages: ['@indus/ops-core', '@indus/ops-ui', '@indus/ops-pdf', '@indus/intake'],
  experimental: {
    serverActions: {
      // D14 (S18): the neutral client-page host joins only when OPS_DOCS_HOST is set.
      allowedOrigins: [
        'operations.indushydraulics.com',
        ...(process.env.OPS_DOCS_HOST ? [process.env.OPS_DOCS_HOST] : []),
      ],
      bodySizeLimit: '4mb',
    },
  },
  typedRoutes: true,
}

// Source-map upload and releases need SENTRY_AUTH_TOKEN, which exists only on
// Vercel; without it the upload half is switched off so builds stay quiet. Runtime
// error reporting needs only the DSN (sentry.*.config.ts).
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: 'indus-operations',
  authToken: sentryAuthToken,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  // S37-T01: browser events post to our own origin; the proxy lets this one path through (public-paths.ts).
  tunnelRoute: '/monitoring',
  sourcemaps: sentryAuthToken ? { deleteSourcemapsAfterUpload: true } : { disable: true },
  release: sentryAuthToken ? { create: true } : { create: false, name: '' },
  webpack: { treeshake: { removeDebugLogging: true } },
})
