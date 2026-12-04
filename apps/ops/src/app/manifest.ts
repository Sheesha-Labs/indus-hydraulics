import type { MetadataRoute } from 'next'
import { IO_PDF_COLORS } from '@indus/ops-ui/tokens.pdf'

/**
 * The web app manifest (S30-T02, C43): lets a phone add Indus Operations to its Home Screen, which iOS needs
 * before it allows Web Push (iOS 16.4 or later). Colours from the token map; the icon is a neutral monogram.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Indus Operations',
    short_name: 'Indus Ops',
    start_url: '/today',
    scope: '/',
    display: 'standalone',
    theme_color: IO_PDF_COLORS['io-navy'],
    background_color: IO_PDF_COLORS['io-paper'],
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  }
}
