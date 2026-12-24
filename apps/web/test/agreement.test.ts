import { AGREEMENT_VERSION } from '@mentroo/shared/constants';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api';

const { review, token } = vi.hoisted(() => ({
  review: vi.fn<(id: string, accept: () => Promise<unknown>) => Promise<boolean>>(),
  token: vi.fn<(id?: string) => Promise<string | null>>(),
}));
vi.mock('../src/components/review-agreement', () => ({ reviewAgreement: review }));
vi.mock('../src/lib/supabase', () => ({
  accessToken: token,
  supabase: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: 'owner' }, access_token: 'session' } },
      }),
    },
  }),
}));

const request = vi.fn<typeof fetch>();
const pending = () => Response.json({ error: 'agreement_required' }, { status: 403 });

beforeEach(() => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('fetch', request);
  token.mockResolvedValue('session');
  request.mockResolvedValueOnce(pending());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('submits the current version only after review, then retries for the original user', async () => {
  review.mockImplementation(async (id, accept) => {
    expect(id).toBe('owner');
    await accept();
    return true;
  });
  request
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ id: 'owner' }));
  await expect(api.me()).resolves.toEqual({ id: 'owner' });
  expect(request).toHaveBeenCalledTimes(3);
  const [url, init] = request.mock.calls[1] ?? [];
  expect(url).toMatch(/\/me\/agreement$/);
  expect(init?.method).toBe('POST');
  expect(JSON.parse(String(init?.body))).toEqual({
    version: AGREEMENT_VERSION,
    adult: true,
    acceptTerms: true,
    readPrivacy: true,
  });
  expect(token).toHaveBeenLastCalledWith('owner');
});

it('leaves a declined request denied without submitting an agreement', async () => {
  review.mockResolvedValue(false);
  await expect(api.me()).rejects.toMatchObject({ code: 'agreement_required', status: 403 });
  expect(review).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledOnce();
});

it('does not apply a previous session’s acceptance after a user change', async () => {
  review.mockImplementation(async (_, accept) => {
    token.mockResolvedValue(null);
    await accept();
    return true;
  });
  await expect(api.me()).rejects.toMatchObject({ code: 'session_changed' });
  expect(token).toHaveBeenLastCalledWith('owner');
  expect(request).toHaveBeenCalledOnce();
});

it('does not loop on a version mismatch during rollout', async () => {
  review.mockImplementation(async (_, accept) => {
    await accept();
    return true;
  });
  request.mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(pending());
  await expect(api.me()).rejects.toMatchObject({ code: 'agreement_required' });
  expect(review).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledTimes(3);
});
