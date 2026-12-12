/**
 * The workload both load tests run (boards.ts locally, hosted.ts against a deployed
 * environment): people connected to boards, drawing non-stop, timing how long each stroke takes
 * to reach the others.
 */
import { randomUUID } from 'node:crypto';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { DOC } from '@mentroo/shared';
import * as Y from 'yjs';

/** A stroke grows this often while it's drawn, as the app sends it. */
const STEP_MS = 100;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const pct = (xs: number[], p: number) => {
  if (!xs.length) return Number.NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] as number;
};

/** A freehand stroke shaped like Excalidraw's, so documents grow as real boards do. */
export function stroke(id: string, points: [number, number][], sentAt: number, by: string) {
  return {
    id,
    type: 'freedraw',
    x: points[0]?.[0] ?? 0,
    y: points[0]?.[1] ?? 0,
    width: 200,
    height: 200,
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: 1,
    version: points.length,
    versionNonce: Math.floor(Math.random() * 2 ** 31),
    isDeleted: false,
    boundElements: null,
    updated: sentAt,
    link: null,
    locked: false,
    points,
    pressures: [],
    simulatePressure: true,
    lastCommittedPoint: null,
    // Not Excalidraw's: lets the other people's clients time the delivery.
    customData: { sentAt, by },
  };
}

export type Client = ReturnType<typeof connect>;

/** One person on one board: their copy of it, and the delivery times they observe. */
export function connect(o: {
  url: string;
  boardId: string;
  userId: string;
  token: string;
  latencies: number[];
  connectMs: number[];
  failures?: string[];
}) {
  const doc = new Y.Doc();
  const started = performance.now();
  const provider = new HocuspocusProvider({
    url: o.url,
    name: o.boardId,
    document: doc,
    token: o.token,
    onSynced: () => o.connectMs.push(performance.now() - started),
    onAuthenticationFailed: ({ reason }) => o.failures?.push(`auth: ${reason}`),
  });
  const elements = doc.getMap<ReturnType<typeof stroke>>(DOC.elements);
  elements.observe((e) => {
    if (e.transaction.local) return;
    const now = Date.now();
    for (const key of e.keysChanged) {
      const el = elements.get(key);
      if (el?.customData && el.customData.by !== o.userId)
        o.latencies.push(now - el.customData.sentAt);
    }
  });
  return { userId: o.userId, doc, provider, elements };
}

export async function allSynced(clients: Client[], seconds = 60) {
  for (let i = 0; !clients.every((c) => c.provider.isSynced); i++) {
    if (i > seconds * 10)
      throw new Error(
        `${clients.filter((c) => !c.provider.isSynced).length} of ${clients.length} clients not synced within ${seconds} s`,
      );
    await sleep(100);
  }
}

/** Everyone draws non-stop for `seconds`: strokes of 1–3 s, short pauses. Returns updates sent. */
export async function draw(clients: Client[], seconds: number) {
  let sent = 0;
  const end = Date.now() + seconds * 1000;
  await Promise.all(
    clients.map(async (c, ci) => {
      await sleep((ci * 37) % 1000); // not all in step
      while (Date.now() < end) {
        const id = randomUUID();
        const points: [number, number][] = [];
        const steps = 10 + Math.floor(Math.random() * 20);
        let x = Math.random() * 2000;
        let y = Math.random() * 2000;
        for (let s = 0; s < steps && Date.now() < end; s++) {
          for (let k = 0; k < 4; k++) {
            x += Math.random() * 8 - 4;
            y += Math.random() * 8 - 4;
            points.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
          }
          c.elements.set(id, stroke(id, points, Date.now(), c.userId));
          sent++;
          await sleep(STEP_MS);
        }
        await sleep(300 + Math.random() * 700);
      }
    }),
  );
  return sent;
}
