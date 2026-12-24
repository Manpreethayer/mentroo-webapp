import type { Collection } from '@mentroo/shared';
import { api } from './api';
import { createCollection, listBoards, listCollections, updateBoard } from './local/store';

export type Folder = Collection & { device?: boolean; preview?: Blob };
export const collectionPath = (id: string, device = false) =>
  `/dashboard/collection?id=${encodeURIComponent(id)}${device ? '&device=1' : ''}`;
export function accessLabel(c: Folder) {
  if (c.device) return 'On this device';
  if (c.sharing === 'private') return c.hasInvites ? 'Invited people' : 'Private';
  if (c.owner) return c.sharing === 'viewer' ? 'Link access · Viewer' : 'Link access · Editor';
  return c.sharing === 'viewer' ? 'View only' : 'Can edit';
}

export const accessHint = (c: Folder) =>
  c.device
    ? 'Saved on this device.'
    : c.sharing === 'private'
      ? c.hasInvites
        ? `People invited to this collection will have access to this board.${c.allowCloning ? ' They can also clone it with the collection.' : ''}`
        : 'Only you can open this collection.'
      : `${c.hasInvites ? 'Invited people have their own roles. ' : ''}Everyone with the collection link can ${c.sharing === 'viewer' ? 'view' : 'edit'} this board.${c.allowCloning ? ' They can also clone the collection, including this board.' : ''}`;
export async function deviceCollections(
  boards?: { collectionId?: string | null; preview?: Blob }[],
): Promise<Folder[]> {
  const previews = new Map<string, Blob>();
  const counts = new Map<string, number>();
  for (const b of boards ?? (await listBoards()))
    if (b.collectionId) {
      counts.set(b.collectionId, (counts.get(b.collectionId) ?? 0) + 1);
      if (b.preview && !previews.has(b.collectionId)) previews.set(b.collectionId, b.preview);
    }
  return (await listCollections()).map((c) => ({
    id: c.id,
    title: c.title,
    owner: true,
    ownerName: 'You',
    boardCount: counts.get(c.id) ?? 0,
    device: true,
    preview: previews.get(c.id),
    allowCloning: false,
    sharing: 'private',
    inviteUrl: null,
  }));
}
export const newCollection = (title: string, device: boolean) =>
  device ? createCollection(title) : api.createCollection(title);
export const moveInto = (id: string, device: boolean, target: Folder | null) =>
  device ? updateBoard(id, { collectionId: target?.id ?? null }) : api.moveToCollection(id, target);
