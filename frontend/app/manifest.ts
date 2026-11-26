import type { MetadataRoute } from 'next';

// Rend le site installable sur téléphone (écran d'accueil, plein écran).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'NovaCoin Wallet',
    short_name: 'NovaCoin',
    description: 'Wallet, minage et explorateur NovaCoin (NVC)',
    start_url: '/',
    display: 'standalone',
    background_color: '#05070f',
    theme_color: '#05070f',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/apple-icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
}
