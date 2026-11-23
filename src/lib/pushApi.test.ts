import { afterEach, expect, it, vi } from 'vitest';
import { deleteDevice, fetchVapidKey, PUSH_CALL_TIMEOUT_MS, PUSH_SERVER_URL, PushApiError, putDevice, sendTestPush, timeZone } from './pushApi';
import { mockPushServer, TEST_ENDPOINT, TEST_VAPID_KEY } from '../test/push';

const ID = '0123456789abcdef0123456789abcdef';
const subscription = { endpoint: TEST_ENDPOINT, expirationTime: null, keys: { p256dh: 'p', auth: 'a' } };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('talks to the RepTender push server', () => {
  expect(PUSH_SERVER_URL).toBe('https://reptender.178-104-195-69.sslip.io');
  expect(timeZone()).toEqual(expect.any(String));
});

it('reads the VAPID key and sends the device, the test and the delete', async () => {
  const server = mockPushServer();
  expect(await fetchVapidKey()).toBe(TEST_VAPID_KEY);
  const reminders = [{ id: 'r1', at: '2026-11-23T00:00:00.000Z', title: 'Feed Noodle', body: '', url: '#/pets/p1' }];
  await putDevice(ID, { subscription, reminders, tz: 'America/New_York' });
  await sendTestPush(ID);
  await deleteDevice(ID);
  expect(server.calls).toEqual([
    { method: 'GET', path: '/api/vapid-public-key' },
    { method: 'PUT', path: `/api/devices/${ID}`, body: { subscription, reminders, tz: 'America/New_York' } },
    { method: 'POST', path: `/api/devices/${ID}/test` },
    { method: 'DELETE', path: `/api/devices/${ID}` },
  ]);
  const [, init] = server.fetchMock.mock.calls[1];
  expect(init).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, cache: 'no-store' });
});

it('turns failures into PushApiError with a message to show', async () => {
  mockPushServer({ GET: 0, PUT: 503, POST: 410 });
  await expect(fetchVapidKey()).rejects.toThrow("Couldn't reach the reminder server");
  await expect(putDevice(ID, { subscription, reminders: [], tz: 'UTC' })).rejects.toMatchObject({ name: 'PushApiError', status: 503 });
  const err = await sendTestPush(ID).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(PushApiError);
  expect((err as PushApiError).status).toBe(410);
  expect((err as PushApiError).message).toBe('The reminder server answered with an error (410). Please try again later.');
});

it('gives up on a call that hangs', async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
  );
  vi.stubGlobal('fetch', fetchMock);
  const result = sendTestPush(ID).catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(PUSH_CALL_TIMEOUT_MS);
  const err = await result;
  expect(err).toBeInstanceOf(PushApiError);
  expect((err as PushApiError).message).toContain("Couldn't reach the reminder server");
  expect(vi.getTimerCount()).toBe(0);
});

it('refuses a key that is not a P-256 public key', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ publicKey: 'not a key!' }), { status: 200 })));
  await expect(fetchVapidKey()).rejects.toThrow('The reminder server sent no key');
});
