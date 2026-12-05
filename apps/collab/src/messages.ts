import * as decoding from 'lib0/decoding';

/** Hocuspocus message types we look at (see MessageType in @hocuspocus/server). */
export const AWARENESS = 1;
export const BROADCAST_STATELESS = 6;

/**
 * Hocuspocus trusts clients more than we can:
 * - a client's BroadcastStateless message is relayed to everyone, so anyone could fake
 *   "you were removed" or "you were muted". Only this server sends those; clients can't.
 * - awareness updates can carry any client id and any name. Each connection may only set
 *   state for its own client ids, as its signed-in user, with its real role (the host's
 *   crown). Clients also echo other people's states back; that's allowed as long as it's
 *   nothing newer than what the server already has, so it can't change anything.
 * A message that breaks this throws, which closes the connection.
 */
export function checkMessage(
  data: Uint8Array,
  who: { socketId: string; userId: string; isOwner: boolean },
  board: {
    /** Which connection set each awareness client id. */
    owners: Map<number, string>;
    clock: (clientId: number) => number | undefined;
    isOpen: (socketId: string) => boolean;
  },
) {
  const d = decoding.createDecoder(data);
  decoding.readVarString(d);
  const type = decoding.readVarUint(d);
  if (type === BROADCAST_STATELESS) throw new Error('forbidden: broadcast');
  if (type !== AWARENESS) return;
  const update = decoding.createDecoder(decoding.readVarUint8Array(d));
  const count = decoding.readVarUint(update);
  for (let i = 0; i < count; i++) {
    const clientId = decoding.readVarUint(update);
    const clock = decoding.readVarUint(update);
    const state = JSON.parse(decoding.readVarString(update)) as {
      user?: { id?: unknown; owner?: unknown };
    } | null;
    // An echo of what the server already has changes nothing (Yjs keeps the newer clock).
    const current = board.clock(clientId);
    if (current !== undefined && clock <= current) continue;
    const owner = board.owners.get(clientId);
    if (owner && owner !== who.socketId && board.isOpen(owner))
      throw new Error('forbidden: awareness id');
    board.owners.set(clientId, who.socketId);
    if (state?.user && (state.user.id !== who.userId || state.user.owner !== who.isOwner))
      throw new Error('forbidden: awareness user');
  }
}
