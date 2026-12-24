import { copyDrawing } from '@mentroo/shared/constants';
import { IndexeddbPersistence, storeState } from 'y-indexeddb';
import * as Y from 'yjs';
import { readLocalDoc } from './move';
import {
  boardFiles,
  deleteBoard,
  getBoard,
  getCollection,
  type LocalBoard,
  listBoards,
  localDocName,
  publishCopies,
} from './store';

async function copyBoard(source: LocalBoard, id: string) {
  const original = new Y.Doc();
  const copy = new Y.Doc();
  const local = new IndexeddbPersistence(localDocName('board', id), copy);
  try {
    await local.whenSynced;
    Y.applyUpdate(original, await readLocalDoc(localDocName('board', source.id)));
    const { ids, count } = copy.transact(() => copyDrawing(original, copy));
    for (const file of ids) {
      const image = await boardFiles(source.id).download(file);
      await boardFiles(id).upload(file, image);
    }
    await storeState(local, true);
    if (!(await getBoard(source.id))) throw new Error('The original was moved or deleted.');
    return count ? source.preview : undefined;
  } finally {
    await local.destroy();
    original.destroy();
    copy.destroy();
  }
}

export async function duplicateDevice(kind: 'boards' | 'collections', id: string, title: string) {
  const destination = crypto.randomUUID();
  const folder = kind === 'collections' ? { id: destination, title } : undefined;
  const source = folder ? await getCollection(id) : await getBoard(id);
  if (!source) throw new Error('The original was moved or deleted.');
  const originals = folder
    ? (await listBoards()).filter((b) => b.collectionId === id)
    : [source as LocalBoard];
  const items: LocalBoard[] = [];
  try {
    for (const b of originals) {
      const now = Date.now();
      const item: LocalBoard = {
        id: folder ? crypto.randomUUID() : destination,
        collectionId: folder?.id,
        title: folder ? b.title : title,
        createdAt: now,
        updatedAt: now,
      };
      items.push(item);
      item.preview = await copyBoard(b, item.id);
    }
    await publishCopies(items, folder);
    return { id: destination };
  } catch (err) {
    await Promise.allSettled(items.map((item) => deleteBoard(item.id)));
    throw err;
  }
}
