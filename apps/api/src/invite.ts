import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Invite tokens: an HMAC of the board and its invite version. Resetting the link bumps the
 * version, which invalidates every token shared before. Tokens travel in the URL fragment
 * (`/b/<id>#i=<token>`), so they never reach server logs or Referer headers.
 */
export function createInvites(secret: string) {
  const sign = (boardId: string, version: number) =>
    createHmac('sha256', secret)
      .update(`board:${boardId}:${version}`)
      .digest('base64url')
      .slice(0, 32);
  return {
    token: sign,
    verify(boardId: string, version: number, token: string) {
      const expected = Buffer.from(sign(boardId, version));
      const given = Buffer.from(token);
      return expected.length === given.length && timingSafeEqual(expected, given);
    },
  };
}
export type Invites = ReturnType<typeof createInvites>;
