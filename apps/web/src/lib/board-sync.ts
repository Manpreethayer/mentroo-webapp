import { CaptureUpdateAction, getSceneVersion, reconcileElements } from '@excalidraw/excalidraw';
import type { RemoteExcalidrawElement } from '@excalidraw/excalidraw/data/reconcile';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type {
  BinaryFileData,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types';
import { DOC } from '@mentroo/shared';
import type * as Y from 'yjs';

export type FileMeta = { mimeType: string; created: number };

export interface FileStore {
  upload(fileId: string, blob: Blob): Promise<void>;
  download(fileId: string): Promise<Blob>;
}

/** Marks our own transactions so we don't echo them back into the canvas. */
const LOCAL = Symbol('local');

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
  private synced = new Map<string, number>();
  private sceneVersion = -1;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private latest: readonly OrderedExcalidrawElement[] = [];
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
      const remote: OrderedExcalidrawElement[] = [];
      for (const key of event.keysChanged) {
        const el = this.elements.get(key);
        if (el) remote.push(el);
      }
      this.applyRemote(remote);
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

  /** Excalidraw's onChange. Cheap when nothing changed; writes at most every 50 ms. */
  onLocalChange(elements: readonly OrderedExcalidrawElement[], files: BinaryFiles) {
    const version = getSceneVersion(elements);
    if (version !== this.sceneVersion) {
      this.sceneVersion = version;
      this.latest = elements;
      this.pending ??= setTimeout(() => {
        this.pending = null;
        this.pushLocal(this.latest);
      }, 50);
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
    const changed = elements.filter((el) => this.synced.get(el.id) !== el.version);
    if (!changed.length) return;
    this.doc.transact(() => {
      for (const el of changed) {
        const current = this.elements.get(el.id);
        // Never overwrite a newer version that arrived meanwhile.
        if (current && current.version > el.version) continue;
        this.elements.set(el.id, el);
        this.synced.set(el.id, el.version);
      }
    }, LOCAL);
  }

  private applyRemote(remote: OrderedExcalidrawElement[]) {
    if (!remote.length) return;
    for (const el of remote) this.synced.set(el.id, el.version);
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
      const blob = await (await fetch(file.dataURL)).blob();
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
    for (const d of this.disposers) d();
  }
}

export const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
