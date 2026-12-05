import { CaptureUpdateAction, getSceneVersion, reconcileElements } from '@excalidraw/excalidraw';
import type { RemoteExcalidrawElement } from '@excalidraw/excalidraw/data/reconcile';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type {
  BinaryFileData,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types';
import { DOC } from '@mentroo/shared/constants';
import type * as Y from 'yjs';
import { batched, FRAME_MS } from './batch';

export type FileMeta = { mimeType: string; created: number };

export interface FileStore {
  upload(fileId: string, blob: Blob): Promise<void>;
  download(fileId: string): Promise<Blob>;
}

/** Marks our own transactions so we don't echo them back into the canvas. */
const LOCAL = Symbol('local');

type Versioned = Pick<OrderedExcalidrawElement, 'version' | 'versionNonce'>;

/**
 * Which of two edits to one shape wins. The same rule as Excalidraw's, ties included: two people
 * can each make "version 6" at once, and unless everyone breaks that tie the same way their
 * boards stay different.
 */
export const isNewer = (a: Versioned, b: Versioned) =>
  a.version > b.version || (a.version === b.version && a.versionNonce < b.versionNonce);

const stamp = (el: Versioned) => `${el.version}:${el.versionNonce}`;

/**
 * How long to wait before sending again, given what was just sent. Each change sends the whole
 * shape, so a long stroke or a big drag would otherwise send megabytes a second: this holds it
 * to roughly 100 KB a second, and ordinary drawing stays at 20 updates a second.
 */
export function nextSendDelay(sent: readonly OrderedExcalidrawElement[]) {
  let bytes = 0;
  for (const el of sent) bytes += 500 + ('points' in el ? el.points.length * 20 : 0);
  return Math.min(500, Math.max(50, bytes / 100));
}

/**
 * Two-way sync between an Excalidraw canvas and a Yjs document.
 *
 * The doc holds `Y.Map<elementId, element JSON>`. Excalidraw already resolves concurrent edits
 * per element by `version` (and `versionNonce` for ties), so each element is one value in the
 * map: the newest version wins, Yjs makes every client agree on the outcome, and element order
 * comes from Excalidraw's fractional `index`. Remote changes are applied with
 * `CaptureUpdateAction.NEVER`, so undo only ever reverts your own work.
 */
export class BoardSync {
  readonly elements: Y.Map<OrderedExcalidrawElement>;
  readonly files: Y.Map<FileMeta>;
  /** The version of each element we last saw in the doc (either direction). */
  private synced = new Map<string, string>();
  private sceneVersion = -1;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private latest: readonly OrderedExcalidrawElement[] = [];
  private sendDelay = 50;
  /** Shapes others changed, waiting to go on the canvas together. */
  private arrived = new Set<string>();
  private showArrived = batched(() => this.applyArrived(), FRAME_MS);
  private loadingFiles = new Set<string>();
  private uploadedFiles = new Set<string>();
  private disposers: (() => void)[] = [];

  constructor(
    private doc: Y.Doc,
    private api: ExcalidrawImperativeAPI,
    private fileStore: FileStore,
    private onFileError?: (err: unknown) => void,
  ) {
    this.elements = doc.getMap(DOC.elements);
    this.files = doc.getMap(DOC.files);

    const onElements = (event: Y.YMapEvent<OrderedExcalidrawElement>, tx: Y.Transaction) => {
      if (tx.origin === LOCAL) return;
      for (const key of event.keysChanged) this.arrived.add(key);
      this.showArrived();
    };
    this.elements.observe(onElements);
    this.disposers.push(() => this.elements.unobserve(onElements));

    const onFiles = (event: Y.YMapEvent<FileMeta>) => {
      for (const id of event.keysChanged) if (this.files.has(id)) this.uploadedFiles.add(id);
      void this.loadMissingFiles();
    };
    this.files.observe(onFiles);
    this.disposers.push(() => this.files.unobserve(onFiles));
  }

  /** Call once the provider has synced: puts the stored board on the canvas. */
  loadInitial() {
    for (const id of this.files.keys()) this.uploadedFiles.add(id);
    const all = [...this.elements.values()];
    this.applyRemote(all);
    // Centre on the work at normal zoom. (Fit-to-content misfires when the canvas hasn't been
    // laid out yet, e.g. in a background tab, and zooms right out.)
    if (all.some((e) => !e.isDeleted)) this.api.scrollToContent();
  }

  /** Once a frame, however many people are drawing: matching up the whole board isn't free. */
  private applyArrived() {
    const remote: OrderedExcalidrawElement[] = [];
    for (const id of this.arrived) {
      const el = this.elements.get(id);
      if (el) remote.push(el);
    }
    this.arrived.clear();
    this.applyRemote(remote);
  }

  /** Excalidraw's onChange. Cheap when nothing changed; see `nextSendDelay` for how often it sends. */
  onLocalChange(elements: readonly OrderedExcalidrawElement[], files: BinaryFiles) {
    const version = getSceneVersion(elements);
    if (version !== this.sceneVersion) {
      this.sceneVersion = version;
      this.latest = elements;
      this.pending ??= setTimeout(() => {
        this.pending = null;
        this.pushLocal(this.latest);
      }, this.sendDelay);
    }
    for (const file of Object.values(files)) {
      if (!this.uploadedFiles.has(file.id)) void this.uploadFile(file);
    }
  }

  /** Writes changed elements to the doc now (also on unload, so nothing is lost). */
  flush() {
    if (this.pending) {
      clearTimeout(this.pending);
      this.pending = null;
      this.pushLocal(this.latest);
    }
  }

  private pushLocal(elements: readonly OrderedExcalidrawElement[]) {
    const changed = elements.filter((el) => this.synced.get(el.id) !== stamp(el));
    this.sendDelay = nextSendDelay(changed);
    if (!changed.length) return;
    this.doc.transact(() => {
      for (const el of changed) {
        const current = this.elements.get(el.id);
        // Never overwrite a newer version that arrived meanwhile.
        if (current && isNewer(current, el)) continue;
        this.elements.set(el.id, el);
        this.synced.set(el.id, stamp(el));
      }
    }, LOCAL);
  }

  private applyRemote(remote: OrderedExcalidrawElement[]) {
    if (!remote.length) return;
    for (const el of remote) this.synced.set(el.id, stamp(el));
    const merged = reconcileElements(
      this.api.getSceneElementsIncludingDeleted(),
      remote as RemoteExcalidrawElement[],
      this.api.getAppState(),
    );
    this.api.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
    // Where our local copy won (e.g. we were mid-edit), make sure the doc gets it.
    this.pushLocal(this.api.getSceneElementsIncludingDeleted());
    void this.loadMissingFiles();
  }

  private async uploadFile(file: BinaryFileData) {
    this.uploadedFiles.add(file.id);
    try {
      const blob = dataUrlToBlob(file.dataURL);
      await this.fileStore.upload(file.id, blob);
      this.files.set(file.id, { mimeType: file.mimeType, created: file.created });
    } catch (err) {
      this.uploadedFiles.delete(file.id);
      this.onFileError?.(err);
    }
  }

  /** Images referenced by elements that this canvas doesn't have yet. */
  private async loadMissingFiles() {
    const have = this.api.getFiles();
    const wanted = new Set<string>();
    for (const el of this.api.getSceneElementsIncludingDeleted())
      if (el.type === 'image' && el.fileId && !el.isDeleted && !have[el.fileId])
        wanted.add(el.fileId);
    const loaded: BinaryFileData[] = [];
    await Promise.all(
      [...wanted].map(async (id) => {
        const meta = this.files.get(id);
        if (!meta || this.loadingFiles.has(id)) return;
        this.loadingFiles.add(id);
        try {
          const blob = await this.fileStore.download(id);
          loaded.push({
            id: id as BinaryFileData['id'],
            mimeType: meta.mimeType as BinaryFileData['mimeType'],
            created: meta.created,
            dataURL: (await blobToDataUrl(blob)) as BinaryFileData['dataURL'],
          });
        } catch {
          // Try again on the next change.
        } finally {
          this.loadingFiles.delete(id);
        }
      }),
    );
    if (loaded.length) this.api.addFiles(loaded);
  }

  dispose() {
    this.flush();
    this.showArrived.cancel();
    for (const d of this.disposers) d();
  }
}

/**
 * The bytes in a data: URL. Not `fetch(dataURL)`: the CSP's connect-src (rightly) has no
 * `data:`, so that fetch is refused.
 */
export function dataUrlToBlob(url: string) {
  const comma = url.indexOf(',');
  const head = url.slice(5, comma);
  const type = head.split(';')[0] || 'application/octet-stream';
  const body = url.slice(comma + 1);
  if (!head.endsWith(';base64')) return new Blob([decodeURIComponent(body)], { type });
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
