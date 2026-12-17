import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'WashLog - Offline Ledger',
    short_name: 'WashLog',
    description: 'Offline-first car wash and personal finance ledger.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#064e3b',
    theme_color: '#047857',
    categories: ['finance', 'productivity'],
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      { name: 'WorkLog', short_name: 'WorkLog', url: '/worklog' },
      { name: 'Money', short_name: 'Money', url: '/money' },
      { name: 'Reports', short_name: 'Reports', url: '/reports' },
    ],
  };
}