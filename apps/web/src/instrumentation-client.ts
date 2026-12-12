/**
 * Error reports from the browser (Sentry). Off unless NEXT_PUBLIC_SENTRY_DSN is set. Reports go
 * through our own origin (the tunnel), so the security policy stays as strict as it is and ad
 * blockers don't drop them. No session replay, no tracing, nothing personal (see scrubReport).
 */
import { IGNORED_ERRORS, MINIMAL_DATA_COLLECTION, scrubReport } from '@mentroo/shared';
import * as Sentry from '@sentry/nextjs';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn)
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_APP_ENV ?? 'development',
    release: process.env.NEXT_PUBLIC_RELEASE,
    tunnel: true,
    dataCollection: MINIMAL_DATA_COLLECTION,
    tracesSampleRate: 0,
    initialScope: { tags: { service: 'web' } },
    ignoreErrors: IGNORED_ERRORS,
    // Browser extensions throw into the page; those aren't ours to fix.
    denyUrls: [/^chrome-extension:\/\//, /^moz-extension:\/\//, /^safari-(web-)?extension:\/\//],
    beforeSend: (event) => scrubReport(event),
  });

export const onRouterTransitionStart = dsn ? Sentry.captureRouterTransitionStart : undefined;
