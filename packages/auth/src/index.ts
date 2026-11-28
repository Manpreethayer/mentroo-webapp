export { type AuthPluginOptions, authPlugin } from './fastify';
export {
  AuthError,
  type AuthUser,
  bearerToken,
  createTokenVerifier,
  type TokenVerifier,
  type TokenVerifierOptions,
} from './verify';
