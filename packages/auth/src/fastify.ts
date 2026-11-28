import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { AuthError, type AuthUser, bearerToken, type TokenVerifier } from './verify';

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
  interface FastifyInstance {
    /**
     * Rejects the request with 401 unless a valid token for a real account is present. Guests
     * (anonymous sign-ins) are refused here: they only reach routes that opt in.
     */
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Like `authenticate`, but guests (anonymous sign-ins) are let through too. */
    authenticateGuest: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export interface AuthPluginOptions {
  verifyToken: TokenVerifier;
}

const plugin: FastifyPluginAsync<AuthPluginOptions> = async (app, { verifyToken }) => {
  app.decorateRequest('user', null);

  const verify = (guests: boolean) => async (request: FastifyRequest, reply: FastifyReply) => {
    const token = bearerToken(request.headers.authorization);
    if (!token) {
      return reply.code(401).send({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Missing bearer token',
      });
    }
    let user: AuthUser;
    try {
      user = await verifyToken(token);
    } catch (err) {
      const message = err instanceof AuthError ? err.message : 'Invalid token';
      return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message });
    }
    if (user.isAnonymous && !guests) {
      return reply.code(401).send({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Sign in to continue',
      });
    }
    request.user = user;
  };
  app.decorate('authenticate', verify(false));
  app.decorate('authenticateGuest', verify(true));
};

export const authPlugin = fp(plugin, { name: '@mentroo/auth', fastify: '5.x' });
