/**
 * What error reports may carry. Mentroo's URLs hold secrets in places that look harmless:
 * invite tokens in the hash (`/b/<id>#i=…`) and signatures in signed storage links (`?X-Amz-…`).
 * Error reports (Sentry) keep the place, never those parts, and never cookies, headers, request
 * bodies or anything about a person but their id.
 *
 * Typed loosely on purpose: the same function serves the browser and the servers' SDKs.
 */
interface Reportable {
  request?: {
    url?: string;
    cookies?: unknown;
    headers?: unknown;
    data?: unknown;
    query_string?: unknown;
  };
  user?: { id?: string | number } & Record<string, unknown>;
  breadcrumbs?: { message?: string; data?: Record<string, unknown> }[];
  extra?: Record<string, unknown>;
  message?: string;
  exception?: { values?: { value?: string }[] };
}

/** A URL without its query and hash (where tokens and signatures live). */
export function withoutSecrets(url: string) {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

export function scrubReport<T extends Reportable>(event: T): T {
  // Raw exception text and console arguments can include database parameters,
  // typed content or SMTP responses. Keep exception types and stack frames.
  delete event.extra;
  if (event.message) event.message = 'Application error';
  for (const entry of event.exception?.values ?? []) {
    if (entry.value) entry.value = 'Application error';
  }
  if (event.request) {
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = withoutSecrets(event.request.url);
  }
  // Only the id: no email, name or address.
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  for (const crumb of event.breadcrumbs ?? []) {
    delete crumb.message;
    if (!crumb.data) continue;
    const safe: Record<string, unknown> = {};
    for (const key of ['url', 'from', 'to'] as const) {
      const value = crumb.data[key];
      if (typeof value === 'string') safe[key] = withoutSecrets(value);
    }
    crumb.data = safe;
  }
  return event;
}

/**
 * Sentry's own collection, turned down to nothing personal: no user details, cookies, headers,
 * request or response bodies, or URL query values. (scrubReport is the second line of defence.)
 */
export const MINIMAL_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [] as never[],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
};

/** Errors that say nothing about Mentroo: a flaky connection, a closed tab, a browser extension. */
export const IGNORED_ERRORS = [
  'ResizeObserver loop',
  'AbortError',
  'The user aborted a request',
  'Failed to fetch',
  'NetworkError when attempting to fetch resource',
  'Load failed',
  'Network request failed',
];
