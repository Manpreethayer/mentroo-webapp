import type {
  Board,
  BoardSummary,
  IceServer,
  Me,
  Replay,
  Session,
  SfuDescription,
} from '@mentroo/shared';
import { env } from './env';
import { accessToken } from './supabase';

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
  contentType?: string,
): Promise<T> {
  const token = await accessToken();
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
  const res = await fetch(`${env.apiUrl}/v1${path}`, { method, headers, body: payload });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok)
    throw new ApiError(
      res.status,
      json?.error ?? 'error',
      json?.message ?? `Request failed (${res.status})`,
    );
  return json as T;
}

export const api = {
  me: () => request<Me>('GET', '/me'),
  updateMe: (displayName: string) => request<Me>('PATCH', '/me', { displayName }),

  boards: () => request<BoardSummary[]>('GET', '/boards'),
  createBoard: (title: string) => request<BoardSummary>('POST', '/boards', { title }),
  renameBoard: (id: string, title: string) => request('PATCH', `/boards/${id}`, { title }),
  archiveBoard: (id: string) => request('DELETE', `/boards/${id}`),

  quickBoard: () => request<Board>('POST', '/boards/quick', {}),
  board: (id: string) => request<Board>('GET', `/boards/${id}`),
  join: (id: string, token: string) => request<Board>('POST', `/boards/${id}/join`, { token }),
  saveBoard: (id: string, title: string) => request<Board>('POST', `/boards/${id}/save`, { title }),
  resetInvite: (id: string) => request<Board>('POST', `/boards/${id}/invite/reset`),
  updateSettings: (id: string, settings: { everyoneCanDraw: boolean }) =>
    request<Board>('PATCH', `/boards/${id}/settings`, settings),
  mute: (id: string, userId: string | 'everyone') =>
    request('POST', `/boards/${id}/people/${userId}/mute`),
  removeMember: (id: string, userId: string) =>
    request('DELETE', `/boards/${id}/members/${userId}`),

  sessions: (boardId: string) => request<Session[]>('GET', `/boards/${boardId}/sessions`),
  startSession: (boardId: string) => request<Session>('POST', `/boards/${boardId}/sessions`),
  endSession: (id: string) => request<Session>('POST', `/sessions/${id}/end`),
  replay: (id: string) => request<Replay>('GET', `/sessions/${id}/replay`),
  uploadAudio: (id: string, segment: number, chunk: number, startedAt: number, blob: Blob) =>
    request(
      'PUT',
      `/sessions/${id}/audio/${segment}/${chunk}?startedAt=${startedAt}`,
      blob,
      blob.type || 'audio/webm',
    ),

  uploadFile: (boardId: string, fileId: string, blob: Blob) =>
    request('PUT', `/boards/${boardId}/files/${encodeURIComponent(fileId)}`, blob),
  fileUrl: (boardId: string, fileId: string) =>
    request<{ url: string; mime: string }>(
      'GET',
      `/boards/${boardId}/files/${encodeURIComponent(fileId)}`,
    ),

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
      body: { sessionId: string; remoteSessionId: string; trackNames: ('audio' | 'video')[] },
    ) =>
      request<{
        offer: SfuDescription | null;
        tracks: { trackName: string; mid: string | null; error: string | null }[];
      }>('POST', `/boards/${boardId}/media/pull`, body),
    renegotiate: (boardId: string, body: { sessionId: string; answer: SfuDescription }) =>
      request('POST', `/boards/${boardId}/media/renegotiate`, body),
    close: (boardId: string, body: { sessionId: string; mids: string[]; offer?: SfuDescription }) =>
      request<{ answer: SfuDescription | null }>('POST', `/boards/${boardId}/media/close`, body),
  },
};
