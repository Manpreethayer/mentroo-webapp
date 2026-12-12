import * as Sentry from '@sentry/nextjs';

/** Starts error reports on the server (the web app has no edge code). */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('./sentry.server');
}

/** Errors while rendering a page on the server. */
export const onRequestError = Sentry.captureRequestError;
