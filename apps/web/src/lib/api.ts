import type {
  AccessMember,
  Board,
  BoardListQuery,
  BoardSummary,
  Book,
  BookUpload,
  Collection,
  CollectionSharing,
  CreateBookBody,
  IceServer,
  LinkPreview,
  LinkThumbnail,
  Me,
  Page,
  PageDraft,
  PageEditor,
  PageInsights,
  PageScene,
  Permission,
  PublicPage,
  RecentItem,
  Replay,
  ReplayUpdates,
  Session,
  SessionListItem,
  SfuDescription,
  SharedBook,
} from '@mentroo/shared';
import { AGREEMENT_VERSION } from '@mentroo/shared/constants';
import { env } from './env';
import { sampleServerTime } from './server-clock';
import { accessToken, supabase } from './supabase';

const pageQuery = (cursor?: string) => (cursor ? `?cursor=${encodeURIComponent(cursor)}` : '');

/** `?a=1&b=2` from the set values (empty when none are set). */
const query = (params: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  {
    contentType,
    signal,
    expectedUserId,
    reviewed,
  }: {
    contentType?: string;
    signal?: AbortSignal;
    expectedUserId?: string;
    reviewed?: boolean;
  } = {},
): Promise<T> {
  // Public drawings are independent of the viewer's sign-in or token refresh.
  const token = path.startsWith('/pages/') ? null : await accessToken(expectedUserId);
  if (expectedUserId && !token)
    throw new ApiError(401, 'session_changed', 'Your session has changed.');
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body instanceof Blob) {
    payload = body;
    headers['content-type'] = contentType ?? body.type;
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['content-type'] = 'application/json';
  }
  const sentAt = Date.now();
  const res = await fetch(`${env.apiUrl}/v1${path}`, {
    method,
    headers,
    body: payload,
    signal: signal ?? (method === 'GET' ? AbortSignal.timeout(15000) : undefined),
  });
  sampleServerTime(res.headers.get('x-server-time'), sentAt, Date.now());
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (
    res.status === 403 &&
    json?.error === 'agreement_required' &&
    !reviewed &&
    token &&
    !signal?.aborted &&
    typeof window !== 'undefined' &&
    path !== '/me/page/publication' &&
    path !== '/me/agreement'
  ) {
    const { data } = await supabase().auth.getSession();
    if (data.session?.access_token === token) {
      const id = data.session.user.id;
      const { reviewAgreement } = await import('@/components/review-agreement');
      if (await reviewAgreement(id, () => api.acceptAgreement(id)))
        return request<T>(method, path, body, {
          contentType,
          signal,
          expectedUserId: id,
          reviewed: true,
        });
    }
  }
  if (!res.ok)
    throw new ApiError(
      res.status,
      json?.error ?? 'error',
      json?.message ?? `Request failed (${res.status})`,
    );
  return json as T;
}

export const api = {
  acceptAgreement: (expectedUserId: string) =>
    request<{ ok: true }>(
      'POST',
      '/me/agreement',
      {
        version: AGREEMENT_VERSION,
        adult: true,
        acceptTerms: true,
        readPrivacy: true,
      },
      { expectedUserId, signal: AbortSignal.timeout(15000) },
    ),
  myPublication: (userId: string, signal: AbortSignal) =>
    request<{ handle: string | null }>('GET', '/me/page/publication', undefined, {
      expectedUserId: userId,
      signal,
    }),
  pageInsights: (signal: AbortSignal) =>
    request<PageInsights>('GET', '/me/page/insights', undefined, { signal }),
  myPage: () => request<PageEditor>('GET', '/me/page'),
  publicPage: (handle: string, signal: AbortSignal) =>
    request<PublicPage>('GET', `/pages/${handle}`, undefined, { signal }),
  linkPreview: (url: string, signal: AbortSignal) =>
    request<LinkPreview>('POST', '/me/page/preview', { url }, { signal }),
  linkThumbnail: (file: Blob, signal: AbortSignal) =>
    request<LinkThumbnail>('POST', '/me/page/thumbnail', file, { signal }),
  savePage: (userId: string, draft: PageDraft, revision: number, publish: boolean) =>
    request<PageEditor>(
      'PUT',
      '/me/page',
      { draft, revision, publish },
      { expectedUserId: userId },
    ),
  unpublish: (userId: string, revision: number) =>
    request<PageEditor>('DELETE', '/me/page/publication', { revision }, { expectedUserId: userId }),
  pageWork: (handle: string, id: string) =>
    request<{ id: string; title: string }[]>('GET', `/pages/${handle}/work/${id}`),
  pageScene: (handle: string, id: string, board: string) =>
    request<PageScene>('GET', `/pages/${handle}/work/${id}/${board}`),
  cloneWork: (handle: string, kind: 'boards' | 'collections', id: string, title: string) =>
    request<{ id: string }>('POST', `/${kind}/${id}/copy`, { title, fromPage: handle }),
  deleteAccount: (userId: string) =>
    request('DELETE', '/me', undefined, { expectedUserId: userId }),
  me: () => request<Me>('GET', '/me'),
  /** Boards and books you opened lately (the sidebar's Recent). */
  recents: () => request<RecentItem[]>('GET', '/recents'),
  updateMe: (displayName: string) => request<Me>('PATCH', '/me', { displayName }),

  boards: (params: BoardListQuery = {}) =>
    request<Page<BoardSummary>>('GET', `/boards${query(params)}`),
  /** Every replay across your boards and the ones shared with you. */
  replays: (cursor?: string) =>
    request<Page<SessionListItem>>('GET', `/sessions${pageQuery(cursor)}`),
  /** The board's card picture (see board-preview.ts). */
  boardPreview: (boardId: string, image: Blob | null) =>
    image
      ? request('PUT', `/boards/${boardId}/preview`, image)
      : request('DELETE', `/boards/${boardId}/preview`),
  copy: (kind: 'boards' | 'collections', id: string, title: string) =>
    request<{ id: string }>('POST', `/${kind}/${id}/copy`, { title }),
  collections: () => request<Collection[]>('GET', '/collections'),
  collection: (id: string) => request<Collection>('GET', `/collections/${id}`),
  joinCollection: (id: string, token: string) =>
    request<Collection>('POST', `/collections/${id}/join`, { token }),
  leaveCollection: (id: string) => request('DELETE', `/collections/${id}/membership`),
  createCollection: (title: string) => request<Collection>('POST', '/collections', { title }),
  updateCollection: (
    id: string,
    patch:
      | { title: string }
      | { allowCloning: boolean }
      | { sharing: CollectionSharing; allowCloning?: boolean },
  ) => request<Collection>('PATCH', `/collections/${id}`, patch),
  deleteCollection: (id: string) => request('DELETE', `/collections/${id}`),
  moveToCollection: (
    id: string,
    collection: Pick<Collection, 'id' | 'sharing' | 'allowCloning' | 'hasInvites'> | null,
  ) =>
    request('PATCH', `/boards/${id}/collection`, {
      collectionId: collection?.id ?? null,
      expectedSharing: collection?.sharing,
      expectedCloning: collection?.allowCloning,
      expectedInvites: collection?.hasInvites,
    }),
  createBoard: (
    title: string,
    collection?: Pick<Collection, 'id' | 'sharing' | 'allowCloning' | 'hasInvites'>,
  ) =>
    request<BoardSummary>('POST', '/boards', {
      title,
      collectionId: collection?.id,
      expectedSharing: collection?.sharing,
      expectedCloning: collection?.allowCloning,
      expectedInvites: collection?.hasInvites,
    }),
  renameBoard: (id: string, title: string) => request('PATCH', `/boards/${id}`, { title }),
  archiveBoard: (id: string) => request('DELETE', `/boards/${id}`),
  eraseBoard: (id: string) => request('DELETE', `/boards/${id}/forever`),
  restoreBoard: (id: string) => request('POST', `/boards/${id}/restore`),

  quickBoard: () => request<Board>('POST', '/boards/quick', {}),
  board: (id: string) => request<Board>('GET', `/boards/${id}`),
  join: (id: string, token: string) => request<Board>('POST', `/boards/${id}/join`, { token }),
  saveBoard: (id: string, title: string) => request<Board>('POST', `/boards/${id}/save`, { title }),
  resetInvite: (id: string) => request<Board>('POST', `/boards/${id}/invite/reset`),
  resetCollectionInvite: (id: string) =>
    request<Collection>('POST', `/collections/${id}/invite/reset`),
  revokeBoard: (id: string, detachFrom: string | null) =>
    request<Board>('POST', `/boards/${id}/access/revoke`, { detachFrom }),
  members: (kind: 'board' | 'collection', id: string, q: string, cursor?: string) =>
    request<Page<AccessMember>>('GET', `/${kind}s/${id}/members${query({ q, cursor })}`),
  invitePerson: (kind: 'board' | 'collection', id: string, email: string, permission: Permission) =>
    request<{ sent: boolean }>('POST', `/${kind}s/${id}/invitations`, { email, permission }),
  changeRole: (kind: 'board' | 'collection', id: string, invite: string, permission: Permission) =>
    request('PATCH', `/${kind}s/${id}/invitations/${invite}`, { permission }),
  removeGrant: (kind: 'board' | 'collection', id: string, invite: string) =>
    request('DELETE', `/${kind}s/${id}/invitations/${invite}`),
  revokeCollection: (id: string) => request<Collection>('POST', `/collections/${id}/access/revoke`),
  updateSettings: (
    id: string,
    settings:
      | { sharing: CollectionSharing }
      | { everyoneCanDraw: boolean }
      | { allowCloning: boolean },
  ) => request<Board>('PATCH', `/boards/${id}/settings`, settings),
  mute: (id: string, userId: string | 'everyone') =>
    request('POST', `/boards/${id}/people/${userId}/mute`),
  removeMember: (id: string, userId: string) =>
    request('DELETE', `/boards/${id}/members/${userId}`),

  sessions: (boardId: string, cursor?: string) =>
    request<Page<Session>>('GET', `/boards/${boardId}/sessions${pageQuery(cursor)}`),
  replayUpdates: (id: string, after?: number) =>
    request<ReplayUpdates>(
      'GET',
      `/sessions/${id}/updates${after === undefined ? '' : `?after=${after}`}`,
    ),
  startSession: (boardId: string) => request<Session>('POST', `/boards/${boardId}/sessions`),
  endSession: (id: string) => request<Session>('POST', `/sessions/${id}/end`),
  replay: (id: string) => request<Replay>('GET', `/sessions/${id}/replay`),
  uploadAudio: (id: string, segment: number, chunk: number, startedAt: number, blob: Blob) =>
    request('PUT', `/sessions/${id}/audio/${segment}/${chunk}?startedAt=${startedAt}`, blob, {
      contentType: blob.type || 'audio/webm',
    }),

  uploadFile: (boardId: string, fileId: string, blob: Blob) =>
    request('PUT', `/boards/${boardId}/files/${encodeURIComponent(fileId)}`, blob, {
      signal: AbortSignal.timeout(120_000),
    }),
  fileUrl: (boardId: string, fileId: string) =>
    request<{ url: string; mime: string }>(
      'GET',
      `/boards/${boardId}/files/${encodeURIComponent(fileId)}`,
      undefined,
      { signal: AbortSignal.timeout(30_000) },
    ),

  books: {
    /** Your library. */
    list: () => request<Book[]>('GET', '/books'),
    create: (body: CreateBookBody) => request<BookUpload>('POST', '/books', body),
    ready: (id: string) => request<Book>('POST', `/books/${id}/ready`),
    setCover: (id: string, image: Blob) => request('PUT', `/books/${id}/cover`, image),
    /** A book you may read (yours, or on a board you're on), and where to read it from. */
    get: (id: string) => request<{ book: Book; url: string }>('GET', `/books/${id}`),
    rename: (id: string, name: string) => request('PATCH', `/books/${id}`, { name }),
    remove: (id: string) => request('DELETE', `/books/${id}`),
    /** The book's reading room (made the first time): read it with others there. */
    room: (id: string) => request<{ roomId: string }>('POST', `/books/${id}/room`),
    /** Books other people invited you to read with them. */
    shared: () => request<SharedBook[]>('GET', '/books/shared'),
  },

  media: {
    session: (boardId: string) =>
      request<{ sessionId: string; iceServers: IceServer[] }>(
        'POST',
        `/boards/${boardId}/media/session`,
      ),
    push: (
      boardId: string,
      body: {
        sessionId: string;
        offer: SfuDescription;
        tracks: { mid: string; trackName: 'audio' | 'video' }[];
      },
    ) => request<{ answer: SfuDescription }>('POST', `/boards/${boardId}/media/push`, body),
    pull: (
      boardId: string,
      body: {
        sessionId: string;
        tracks: { remoteSessionId: string; trackName: 'audio' | 'video' }[];
      },
    ) =>
      request<{
        offer: SfuDescription | null;
        tracks: {
          remoteSessionId: string;
          trackName: string;
          mid: string | null;
          error: string | null;
        }[];
      }>('POST', `/boards/${boardId}/media/pull`, body),
    renegotiate: (boardId: string, body: { sessionId: string; answer: SfuDescription }) =>
      request('POST', `/boards/${boardId}/media/renegotiate`, body),
    close: (boardId: string, body: { sessionId: string; mids: string[]; offer?: SfuDescription }) =>
      request<{ answer: SfuDescription | null }>('POST', `/boards/${boardId}/media/close`, body),
  },
};
