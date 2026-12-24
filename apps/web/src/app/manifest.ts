import type { MetadataRoute } from 'next';

/** Lets people add Mentroo to their home screen or dock as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Mentroo',
    short_name: 'Mentroo',
    description: 'Draw on a private board or share a link to work together.',
    // Opens to what's on this device: works offline, and signed-in people go on from there.
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#fcfbf8',
    theme_color: '#fcfbf8',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/brand/icon/192', sizes: '192x192', type: 'image/png' },
      { src: '/brand/icon/512', sizes: '512x512', type: 'image/png' },
    ],
  };
}
