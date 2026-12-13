import { afterEach, expect, it, vi } from 'vitest';
import {
  createInvite, createShare, getShareInfo, isShareGone, joinShare, leaveShare, SHARE_CALL_TIMEOUT_MS, ShareApiError, stopShare, syncShareApi,
} from './shareApi';
import { mockShareServer } from '../test/shareServer';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const row = { id: 'pet-1', name: 'Noodle' };

it('creates, invites, joins, syncs and leaves, sending the token as a Bearer header', async () => {
  const server = mockShareServer();
  const dad = await createShare({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
  expect(dad).toEqual({ shareId: expect.stringMatching(/^[0-9a-f]{32}$/), memberId: expect.any(String), token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
  const first = await syncShareApi(dad.shareId, dad.token, { since: 0, changes: [{ table: 'pets', id: 'pet-1', row }], pushDeviceId: null });
  expect(first).toMatchObject({ seq: 1, more: false, changes: [{ table: 'pets', id: 'pet-1', row, by: dad.memberId, createdBy: dad.memberId, seq: 1 }] });
  const invite = await createInvite(dad.shareId, dad.token);
  expect(invite.code).toMatch(/^.{4}-.{4}$/);
  const alex = await joinShare({ code: invite.code, name: 'Alex' });
  expect(alex).toMatchObject({ shareId: dad.shareId, petName: 'Noodle', species: 'Corn Snake', ownerName: 'Dad' });
  expect((await getShareInfo(dad.shareId, alex.token)).members.map((m) => m.name)).toEqual(['Dad', 'Alex']);
  await leaveShare(dad.shareId, alex.token);
  await stopShare(dad.shareId, dad.token);

  const [create, sync] = server.fetchMock.mock.calls;
  expect(create![1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store' });
  expect(sync![1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dad.token}` } });
  expect(server.calls.map((c) => c.route)).toEqual(['create', 'sync', 'invite', 'join', 'info', 'leave', 'stop']);
});

it('turns failures into ShareApiError with the status', async () => {
  const server = mockShareServer();
  server.fail.create = 0;
  await expect(createShare({ name: 'Dad', petName: 'Noodle', species: '' })).rejects.toThrow("Couldn't reach the RepTender server");
  server.fail.join = 429;
  const err = await joinShare({ code: 'ABCD-EFGH', name: 'Alex' }).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ShareApiError);
  expect(err).toMatchObject({ status: 429, message: 'The RepTender server answered with an error (429). Please try again later.' });
  await expect(syncShareApi('a'.repeat(32), 't'.repeat(43), { since: 0, changes: [] })).rejects.toMatchObject({ status: 404 });
});

it('refuses answers it does not understand', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ seq: 1, changes: [{ table: 'pets' }], more: false, members: [] }), { status: 200 })));
  await expect(syncShareApi('a'.repeat(32), 't'.repeat(43), { since: 0, changes: [] })).rejects.toThrow("an answer this app doesn't understand");
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ shareId: 'x', memberId: 'y', token: 'z' }), { status: 200 })));
  await expect(createShare({ name: 'Dad', petName: 'Noodle', species: '' })).rejects.toBeInstanceOf(ShareApiError);
});

it('gives up on a call that hangs', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))),
  );
  const result = createInvite('a'.repeat(32), 't'.repeat(43)).catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(SHARE_CALL_TIMEOUT_MS);
  expect(await result).toBeInstanceOf(ShareApiError);
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps the server\'s error text, and only its "share not found" 404 means the share is gone', async () => {
  const server = mockShareServer();
  const gone = await syncShareApi('a'.repeat(32), 't'.repeat(43), { since: 0, changes: [] }).catch((e: unknown) => e);
  expect(gone).toMatchObject({ status: 404, serverError: 'share not found' });
  expect(isShareGone(gone)).toBe(true);
  server.fail.sync = 404; // the mock answers {"error":"forced"}
  const other = await syncShareApi('a'.repeat(32), 't'.repeat(43), { since: 0, changes: [] }).catch((e: unknown) => e);
  expect(other).toMatchObject({ status: 404, serverError: 'forced' });
  expect(isShareGone(other)).toBe(false);
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Not Found</html>', { status: 404 })));
  const proxy = await getShareInfo('a'.repeat(32), 't'.repeat(43)).catch((e: unknown) => e);
  expect(proxy).toMatchObject({ status: 404, serverError: undefined });
  expect(isShareGone(proxy)).toBe(false);
});

it('gives up on an answer whose body never finishes', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) })));
  const result = createInvite('a'.repeat(32), 't'.repeat(43)).catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(SHARE_CALL_TIMEOUT_MS);
  expect(await result).toMatchObject({ name: 'ShareApiError', message: expect.stringContaining("Couldn't reach the RepTender server") });
  expect(vi.getTimerCount()).toBe(0);
});

it('gives up on an error answer whose body never finishes', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: () => new Promise(() => {}) })));
  const result = createInvite('a'.repeat(32), 't'.repeat(43)).catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(SHARE_CALL_TIMEOUT_MS);
  expect(await result).toMatchObject({ name: 'ShareApiError', status: 500 });
  expect(vi.getTimerCount()).toBe(0);
});
