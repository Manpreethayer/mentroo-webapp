import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { BoardImages, type FileMeta, type Outbox } from '../src/lib/board-images';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const image = (id: string) =>
  ({
    id,
    mimeType: 'image/png',
    created: 123,
    dataURL: 'data:image/png;base64,iVBORw0KGgo=',
  }) as BinaryFileData;

function scenario(ids: string[] = []) {
  const saved = new Map<string, Awaited<ReturnType<Outbox['list']>>[number]>();
  const outbox: Outbox = {
    list: async () => [...saved.values()],
    put: async (file) => {
      saved.set(file.id, file);
    },
    remove: async (id) => {
      saved.delete(id);
    },
  };
  const api = {
    getFiles: () => ({}),
    getSceneElementsIncludingDeleted: () => ids.map((fileId) => ({ type: 'image', fileId })),
    addFiles: vi.fn(),
  } as unknown as ExcalidrawImperativeAPI;
  const files = new Y.Doc().getMap<FileMeta>('files');
  const store = { upload: vi.fn(async () => {}), download: vi.fn<() => Promise<Blob>>() };
  const status = vi.fn();
  const start = () => new BoardImages(api, files, store, status, outbox);
  return { start, saved, files, store, status, outbox };
}

it('restores offline bytes, uploads once and clears the outbox only on success', async () => {
  const { start, saved, files, store, status } = scenario();
  vi.stubGlobal('navigator', { onLine: false });
  const first = start();
  first.add(image('abc'));
  await vi.advanceTimersByTimeAsync(0);
  expect(saved.size).toBe(1);
  expect(store.upload).not.toHaveBeenCalled();
  first.dispose();

  vi.stubGlobal('navigator', { onLine: true });
  store.upload.mockRejectedValueOnce(new Error('network down'));
  const next = start();
  await next.restore();
  await vi.advanceTimersByTimeAsync(0);
  expect(status).toHaveBeenLastCalledWith(
    expect.objectContaining({ pending: 1, failed: true, unsafe: false }),
  );
  expect(saved.size).toBe(1);
  expect(files.size).toBe(0);
  for (let i = 0; i < 50; i++) next.add(image('abc'));
  expect(store.upload).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(files.get('abc')).toEqual({ mimeType: 'image/png', created: 123 });
  expect(saved.size).toBe(0);
  expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ pending: 0, failed: false }));
});

it('shows a device storage failure and supports manual retry without reinserting', async () => {
  const { start, outbox, store, status, files } = scenario();
  vi.spyOn(outbox, 'put').mockRejectedValueOnce(new Error('quota'));
  store.upload.mockRejectedValueOnce(new Error('network'));
  const transfers = start();
  transfers.add(image('xyz'));
  await vi.advanceTimersByTimeAsync(0);
  expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ unsafe: true, pending: 1 }));
  transfers.retry();
  await vi.advanceTimersByTimeAsync(0);
  expect(files.size).toBe(1);
  expect(store.upload).toHaveBeenCalledTimes(2);
});

it('bounds simultaneous transfers and ignores late completions after leaving a board', async () => {
  const ids = Array.from({ length: 20 }, (_, i) => String(i));
  const { start, files, store, saved } = scenario(ids);
  for (const id of ids) files.set(id, { mimeType: 'image/png', created: 123 });
  const sent = Promise.withResolvers<void>();
  store.upload.mockReturnValue(sent.promise);
  store.download.mockReturnValue(new Promise(() => {}));
  const transfers = start();
  for (const id of ids) transfers.add(image(`new-${id}`));
  transfers.loadMissing();
  transfers.loadMissing();
  await vi.advanceTimersByTimeAsync(0);
  expect(store.upload).toHaveBeenCalledTimes(2);
  expect(store.download).toHaveBeenCalledTimes(4);
  transfers.dispose();
  sent.resolve();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(saved.size).toBe(20);
  expect(files.size).toBe(20);
  expect(store.upload).toHaveBeenCalledTimes(2);
});

it('backs off repeated network errors and waits for manual retry on rejected files', async () => {
  const { start, store, files } = scenario();
  store.upload
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('still offline'))
    .mockRejectedValueOnce(Object.assign(new Error('view only'), { status: 403 }));
  const images = start();
  images.add(image('abc'));
  await vi.advanceTimersByTimeAsync(5999);
  expect(store.upload).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(store.upload).toHaveBeenCalledTimes(3);
  images.retry();
  await vi.advanceTimersByTimeAsync(0);
  expect(files.has('abc')).toBe(true);
});
