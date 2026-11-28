import { createRemoteJWKSet, decodeProtectedHeader, errors, jwtVerify } from 'jose';

export interface AuthUser {
  id: string;
  email: string | null;
  role: string;
  /** A Supabase anonymous sign-in: a guest with no account yet. */
  isAnonymous: boolean;
}

export interface TokenVerifierOptions {
  /** e.g. https://abc.supabase.co or http://127.0.0.1:54321 */
  supabaseUrl: string;
  /**
   * Legacy HS256 secret. Only needed for projects that still sign with a shared secret.
   * Projects using asymmetric signing keys are verified via the public JWKS endpoint.
   */
  jwtSecret?: string;
  audience?: string;
}

export class AuthError extends Error {
  override name = 'AuthError';
}

export type TokenVerifier = (token: string) => Promise<AuthUser>;

/**
 * Verifies Supabase access tokens locally (no network call per request).
 * Public keys are fetched once from JWKS and cached; rotation is handled automatically.
 */
export function createTokenVerifier(opts: TokenVerifierOptions): TokenVerifier {
  const issuer = `${opts.supabaseUrl.replace(/\/+$/, '')}/auth/v1`;
  const audience = opts.audience ?? 'authenticated';
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), {
    cacheMaxAge: 10 * 60 * 1000,
    cooldownDuration: 30 * 1000,
  });
  const secret = opts.jwtSecret ? new TextEncoder().encode(opts.jwtSecret) : undefined;

  return async (token) => {
    try {
      const { alg } = decodeProtectedHeader(token);
      const { payload } =
        alg === 'HS256'
          ? await verifyWithSecret(token, secret, issuer, audience)
          : await jwtVerify(token, jwks, { issuer, audience, algorithms: ['ES256', 'RS256'] });

      if (!payload.sub) throw new AuthError('Token has no subject');
      return {
        id: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : null,
        role: typeof payload.role === 'string' ? payload.role : 'authenticated',
        isAnonymous: payload.is_anonymous === true,
      };
    } catch (err) {
      if (err instanceof AuthError) throw err;
      if (err instanceof errors.JWTExpired) throw new AuthError('Token expired');
      throw new AuthError('Invalid token');
    }
  };
}

function verifyWithSecret(
  token: string,
  secret: Uint8Array | undefined,
  issuer: string,
  audience: string,
) {
  if (!secret) throw new AuthError('HS256 tokens are not accepted');
  return jwtVerify(token, secret, { issuer, audience, algorithms: ['HS256'] });
}

/** Extracts the token from an `Authorization: Bearer <token>` header. */
export function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}
