/**
 * Error reports from the web app's server side (Sentry): page rendering errors, and it forwards
 * the browser's reports (the tunnel). Off unless SENTRY_DSN is set.
 */
import { MINIMAL_DATA_COLLECTION, scrubReport } from '@mentroo/shared';
import * as Sentry from '@sentry/nextjs';

const dsn = process.env.SENTRY_DSN;

if (dsn)
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_APP_ENV ?? 'development',
    release: process.env.NEXT_PUBLIC_RELEASE,
    dataCollection: MINIMAL_DATA_COLLECTION,
    tracesSampleRate: 0,
    initialScope: { tags: { service: 'web' } },
    integrations: [Sentry.serveTunnelIntegration()],
    beforeSend: (event) => scrubReport(event),
  });
