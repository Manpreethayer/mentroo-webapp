/**
 * Error reports (Sentry) for the collab service. Off unless SENTRY_DSN is set (local development
 * and tests send nothing). Imported first by index.ts, so it starts before anything else runs.
 *
 * Reports carry the service, environment and running commit, and a person's id at most: never
 * request bodies, headers, cookies, invite tokens or signed links (see scrubReport).
 */
import { MINIMAL_DATA_COLLECTION, scrubReport } from '@mentroo/shared';
import * as Sentry from '@sentry/node';

const dsn = process.env.SENTRY_DSN;
export const reporting = Boolean(dsn);

if (dsn)
  Sentry.init({
    dsn,
    environment: process.env.APP_ENV ?? 'development',
    release: process.env.SERVICE_VERSION,
    initialScope: { tags: { service: 'collab' } },
    dataCollection: MINIMAL_DATA_COLLECTION,
    // Errors only: no performance tracing (its cost and overhead aren't needed yet).
    tracesSampleRate: 0,
    beforeSend: (event) => scrubReport(event),
    beforeBreadcrumb: (crumb) => (crumb.category === 'console' ? null : crumb),
  });
