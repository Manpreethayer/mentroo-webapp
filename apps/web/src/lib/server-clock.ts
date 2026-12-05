/**
 * The server's clock, as seen from here. A browser's clock can be seconds or minutes off, and
 * a recording placed by it would drift from the strokes (which the servers timestamp). Every
 * API response carries `x-server-time`; the sample with the shortest round trip wins (refreshed
 * every few minutes, as clocks drift).
 */
let offset = 0;
let best: { rtt: number; at: number } | null = null;
const FRESH_MS = 5 * 60_000;

export function sampleServerTime(header: string | null, sentAt: number, receivedAt: number) {
  const server = Number(header);
  if (!header || !Number.isFinite(server)) return;
  const rtt = receivedAt - sentAt;
  if (best && rtt > best.rtt && receivedAt - best.at < FRESH_MS) return;
  offset = server - (sentAt + receivedAt) / 2;
  best = { rtt, at: receivedAt };
}

/** Now, by the server's clock (whole milliseconds since the epoch). */
export const serverNow = () => Math.round(Date.now() + offset);
