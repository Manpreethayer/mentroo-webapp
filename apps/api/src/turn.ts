import { type IceServer, IceServer as IceServerSchema } from '@mentroo/shared';
import { z } from 'zod';

/** Free, unauthenticated STUN (lets browsers find their public address for direct calls). */
export const CLOUDFLARE_STUN = 'stun:stun.cloudflare.com:3478';

/**
 * TURN credentials live as long as a long session (6 h), so a relayed
 * call never loses its allocation mid-way. Cloudflare allows up to 48 h.
 */
export const TURN_CREDENTIAL_TTL_SECONDS = 6 * 3600;

/** Issues ICE servers for one SFU connection. */
export interface TurnIssuer {
  /** STUN + short-lived TURN credentials. Throws if the provider is unavailable. */
  iceServers(): Promise<IceServer[]>;
}

const CloudflareResponse = z.object({
  iceServers: z.array(z.object({ urls: z.union([z.string(), z.array(z.string())]) }).loose()),
});

/** STUN only: local development without TURN keys (works on one machine / LAN). */
export const stunOnly: TurnIssuer = {
  iceServers: async () => [{ urls: [CLOUDFLARE_STUN] }],
};

/**
 * Cloudflare Realtime TURN. The key id and API token stay on the server; browsers only get a
 * username/credential pair that expires after `ttlSeconds`.
 * https://developers.cloudflare.com/realtime/turn/generate-credentials/
 */
export function createCloudflareTurn(opts: {
  keyId: string;
  apiToken: string;
  ttlSeconds?: number;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): TurnIssuer {
  const doFetch = opts.fetch ?? fetch;
  const url = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(opts.keyId)}/credentials/generate-ice-servers`;

  return {
    async iceServers() {
      const res = await doFetch(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${opts.apiToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ ttl: opts.ttlSeconds ?? TURN_CREDENTIAL_TTL_SECONDS }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 5_000),
      });
      if (!res.ok) throw new Error(`Cloudflare TURN credentials failed: HTTP ${res.status}`);
      const body = CloudflareResponse.parse(await res.json());

      const servers: IceServer[] = [];
      for (const raw of body.iceServers) {
        const urls = (Array.isArray(raw.urls) ? raw.urls : [raw.urls])
          // Browsers block port 53; with it in the list they'd only wait for a timeout.
          .filter((u) => !/:53(\?|$)/.test(u));
        if (urls.length === 0) continue;
        const parsed = IceServerSchema.safeParse({ ...raw, urls });
        if (parsed.success) {
          const { urls: u, username, credential } = parsed.data;
          servers.push({
            urls: u,
            ...(username && { username }),
            ...(credential && { credential }),
          });
        }
      }
      if (!servers.some((s) => s.username && s.credential)) {
        throw new Error('Cloudflare TURN returned no credentials');
      }
      if (!servers.some((s) => s.urls.includes(CLOUDFLARE_STUN))) {
        servers.unshift({ urls: [CLOUDFLARE_STUN] });
      }
      return servers;
    },
  };
}
