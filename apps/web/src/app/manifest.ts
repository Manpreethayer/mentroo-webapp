import type { MetadataRoute } from 'next';

/** Lets people add Mentroo to their home screen or dock as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Mentroo',
    short_name: 'Mentroo',
    description: 'The whiteboard with the call built in.',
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
