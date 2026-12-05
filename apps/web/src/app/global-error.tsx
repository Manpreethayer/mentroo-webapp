'use client';

/** Only when the root layout itself breaks, so none of our styles or components can be relied on. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body
        style={{ fontFamily: 'system-ui, sans-serif', padding: '20vh 24px', textAlign: 'center' }}
      >
        <title>Mentroo</title>
        <h1>Mentroo couldn’t load</h1>
        <p>Try again, or reload the page.</p>
        <button type="button" onClick={retry}>
          Try again
        </button>
      </body>
    </html>
  );
}
