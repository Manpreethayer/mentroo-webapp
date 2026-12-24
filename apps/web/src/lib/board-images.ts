import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { IndexeddbPersistence } from 'y-indexeddb';
import type * as Y from 'yjs';
import { batched, FRAME_MS } from './batch';
import { blobToDataUrl, dataUrlToBlob } from './data-url';
import { markPending } from './local-boards';

export type FileMeta = { mimeType: string; created: number };
type Upload = { id: string; blob: Blob; meta: FileMeta };
export interface FileStore {
  upload(fileId: string, blob: Blob): Promise<void>;
  download(fileId: string): Promise<Blob>;
}

export interface Outbox {
  list(): Promise<Upload[]>;
  put(file: Upload): Promise<void>;
  remove(id: string): Promise<void>;
}

// y-indexeddb's custom store is private to this account and board. The blobs never
// enter Yjs, and clearing the board on sign-out also clears its pending uploads.
export function imageOutbox(local: IndexeddbPersistence): Outbox {
  async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) {
    await local.whenSynced;
    if (!local.db) throw new Error('Board storage unavailable');
    const tx = local.db.transaction('custom', mode);
    const request = fn(tx.objectStore('custom'));
    return new Promise<T>((resolve, reject) => {
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  const range = IDBKeyRange.bound('image:', 'image:\uffff');
  return {
    list: async () => {
      const files = await run<Upload[]>('readonly', (s) => s.getAll(range));
      markPending(local.name, files.length > 0);
      return files;
    },
    put: async (file) => {
      await run('readwrite', (s) => s.put(file, `image:${file.id}`));
      markPending(local.name, true);
    },
    remove: async (id) => {
      const remaining = await run('readwrite', (s) => {
        s.delete(`image:${id}`);
        return s.count(range);
      });
      markPending(local.name, remaining > 0);
    },
  };
}

export type ImageStatus = {
  pending: number;
  failed: boolean;
  unsafe: boolean;
  downloadFailed: boolean;
};

type Job = {
  file: Upload;
  state: 'writing' | 'waiting' | 'sending' | 'failed';
  durable: boolean;
  needsAction?: boolean;
};

/** A canvas may fire onChange on every pointer move. Only a job or an explicit retry starts I/O. */
export class BoardImages {
  private jobs = new Map<string, Job>();
  private downloads = new Set<string>();
  private failedDownloads = new Set<string>();
  private sending = 0;
  private inFlight = new Set<string>();
  private ready = new Map<string, BinaryFileData>();
  private apply = batched(() => {
    this.api.addFiles([...this.ready.values()]);
    this.ready.clear();
  }, FRAME_MS);
  private stopped = false;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private delay = 2000;
  private restoreFailed = false;

  constructor(
    private api: ExcalidrawImperativeAPI,
    private files: Y.Map<FileMeta>,
    private store: FileStore,
    private notify?: (status: ImageStatus) => void,
    private outbox?: Outbox,
  ) {}

  private get offline() {
    return !!this.outbox && typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  private report() {
    if (this.stopped) return;
    const jobs = [...this.jobs.values()];
    const failed = jobs.some((j) => j.state === 'failed');
    const downloadFailed = this.failedDownloads.size > 0;
    this.notify?.({
      pending: jobs.length,
      failed,
      unsafe:
        this.restoreFailed ||
        jobs.some(
          (j) => !j.durable && (j.state === 'failed' || (!!this.outbox && j.state !== 'writing')),
        ),
      downloadFailed,
    });
    if (!failed && !downloadFailed && !this.restoreFailed) {
      if (!jobs.length && !this.inFlight.size) this.delay = 2000;
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    } else if (
      this.outbox &&
      !this.offline &&
      !this.retryTimer &&
      (this.restoreFailed ||
        downloadFailed ||
        jobs.some((j) => j.state === 'failed' && !j.needsAction))
    ) {
      this.retryTimer = setTimeout(() => this.retry(false), this.delay);
      this.delay = Math.min(this.delay * 2, 60_000);
    }
  }

  async restore() {
    if (!this.outbox) return;
    try {
      const saved = await this.outbox.list();
      if (this.stopped) return;
      this.restoreFailed = false;
      for (const file of saved) {
        if (this.jobs.has(file.id)) continue;
        if (this.files.has(file.id)) {
          void this.outbox.remove(file.id).catch(() => {});
          continue;
        }
        this.jobs.set(file.id, { file, state: 'waiting', durable: true });
      }
      this.loadMissing();
    } catch {
      this.restoreFailed = true;
    }
    this.report();
  }

  knows(id: string) {
    return this.files.has(id) || this.jobs.has(id);
  }

  add(file: BinaryFileData) {
    if (this.knows(file.id)) return;
    const job: Job = {
      file: {
        id: file.id,
        blob: dataUrlToBlob(file.dataURL),
        meta: { mimeType: file.mimeType, created: file.created },
      },
      state: 'writing',
      durable: false,
    };
    this.jobs.set(file.id, job);
    void this.stage(job);
  }

  private async stage(job: Job) {
    job.state = 'writing';
    this.report();
    if (this.outbox) {
      try {
        await this.outbox.put(job.file);
        job.durable = true;
      } catch {
        // Even if device storage is full, try sending directly while the tab is open.
      }
    }
    job.state = 'waiting';
    this.pump();
    this.report();
  }

  private pump() {
    if (this.stopped || this.offline) return;
    for (const job of this.jobs.values()) {
      // IndexedDB already serializes device writes. Start those before the tab can close.
      if (this.outbox && this.sending >= 2) break;
      if (job.state !== 'waiting') continue;
      job.state = 'sending';
      this.sending++;
      void this.send(job);
    }
    while (this.inFlight.size < 4 && this.downloads.size) {
      const id = this.downloads.values().next().value as string;
      this.downloads.delete(id);
      void this.load(id);
    }
  }

  private async send(job: Job) {
    const { id, blob, meta } = job.file;
    try {
      await this.store.upload(id, blob);
      if (this.stopped) return; // The next mount resumes from the outbox.
      if (!this.files.has(id)) this.files.set(id, meta);
      this.jobs.delete(id);
      void this.outbox?.remove(id).catch(() => {});
    } catch (err) {
      // A rejected file or a view-only board needs user action. Avoid a retry loop.
      const code = err instanceof Error && 'status' in err ? Number(err.status) : 0;
      job.needsAction = code >= 400 && code < 500 && code !== 408 && code !== 429;
      job.state = 'failed';
    } finally {
      this.sending--;
      this.report();
      this.pump();
    }
  }

  loadMissing() {
    const have = this.api.getFiles();
    for (const el of this.api.getSceneElementsIncludingDeleted()) {
      if (el.type !== 'image' || !el.fileId || el.isDeleted || have[el.fileId]) continue;
      const id = el.fileId;
      if (this.inFlight.has(id) || this.ready.has(id) || this.failedDownloads.has(id)) continue;
      if (!this.outbox || this.knows(id)) this.downloads.add(id);
    }
    this.pump();
  }

  private async load(id: string) {
    this.inFlight.add(id);
    try {
      const queued = this.jobs.get(id)?.file;
      const blob = queued?.blob ?? (await this.store.download(id));
      if (this.stopped) return;
      let meta = queued?.meta ?? this.files.get(id);
      // A device board can close after writing the blob but before persisting its metadata.
      if (!meta && !this.outbox) {
        meta = { mimeType: blob.type, created: Date.now() };
        this.files.set(id, meta);
      }
      if (!meta) return;
      const dataURL = await blobToDataUrl(blob);
      if (this.stopped) return;
      this.ready.set(id, { id, ...meta, dataURL } as BinaryFileData);
      this.apply();
    } catch {
      this.failedDownloads.add(id);
      this.report();
    } finally {
      this.inFlight.delete(id);
      this.pump();
    }
  }

  retry(manual = true) {
    if (this.stopped || this.offline) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    if (this.restoreFailed) void this.restore();
    for (const job of this.jobs.values()) {
      if (job.state !== 'failed' || (job.needsAction && !manual)) continue;
      if (!job.durable && this.outbox) void this.stage(job);
      else job.state = 'waiting';
    }
    const wasFailed = this.failedDownloads.size > 0;
    this.failedDownloads.clear();
    this.loadMissing();
    if (wasFailed || this.jobs.size) this.report();
  }

  dispose() {
    this.stopped = true;
    this.apply.cancel();
    clearTimeout(this.retryTimer);
  }
}
