import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  currentPushSubscription, newDeviceId, notificationPermission, pushRegistration, pushSupport, subscribePush, urlBase64ToBytes,
} from './pushClient';
import { mockPush, TEST_ENDPOINT, TEST_VAPID_KEY, unmockPush } from '../test/push';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
type Nav = { userAgent?: string; standalone?: boolean };

function pretend(userAgent: string, standalone?: boolean) {
  Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });
  if (standalone !== undefined) Object.defineProperty(navigator, 'standalone', { value: standalone, configurable: true });
}

afterEach(() => {
  delete (navigator as Nav).userAgent;
  delete (navigator as Nav).standalone;
  unmockPush();
  vi.restoreAllMocks();
});

describe('pushSupport', () => {
  it('is unsupported without the Push API (jsdom, old browsers)', () => {
    expect(pushSupport()).toBe('unsupported');
    expect(notificationPermission()).toBe('default');
  });

  it('is supported with service workers, PushManager and Notification', () => {
    mockPush({ permission: 'denied' });
    expect(pushSupport()).toBe('supported');
    expect(notificationPermission()).toBe('denied');
  });

  it('asks for the Home Screen app on an iPhone in Safari', () => {
    pretend(IPHONE, false);
    expect(pushSupport()).toBe('needs-home-screen');
    mockPush();
    expect(pushSupport()).toBe('needs-home-screen');
    pretend(IPHONE, true);
    expect(pushSupport()).toBe('supported');
  });
});

describe('subscriptions', () => {
  it('turns the base64url key into its 65 bytes', () => {
    const bytes = urlBase64ToBytes(TEST_VAPID_KEY);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4); // an uncompressed P-256 point
    expect(Array.from(urlBase64ToBytes('_-8'))).toEqual([0xff, 0xef]);
  });

  it('subscribes with the key, and reuses a subscription made with the same key', async () => {
    const push = mockPush();
    const reg = (await pushRegistration())!;
    const first = await subscribePush(reg, TEST_VAPID_KEY);
    expect(first.endpoint).toBe(TEST_ENDPOINT);
    expect(push.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(TEST_VAPID_KEY) });
    expect(await subscribePush(reg, TEST_VAPID_KEY)).toBe(first);
    expect(push.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect((await currentPushSubscription())?.endpoint).toBe(TEST_ENDPOINT);
  });

  it('gives up when the push service never answers', async () => {
    const push = mockPush();
    push.pushManager.subscribe.mockImplementation(() => new Promise(() => {}));
    const reg = (await pushRegistration())!;
    await expect(subscribePush(reg, TEST_VAPID_KEY, 20)).rejects.toThrow('timed out');
  });

  it('replaces a subscription made with another server key', async () => {
    const push = mockPush({ subscribed: true });
    const old = push.state.subscription!;
    const reg = (await pushRegistration())!;
    const other = `${TEST_VAPID_KEY.slice(0, -2)}AA`;
    const fresh = await subscribePush(reg, other);
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(fresh).not.toBe(old);
    expect(push.pushManager.subscribe).toHaveBeenCalledTimes(1);
  });

  it('finds no registration or subscription where there is no service worker', async () => {
    expect(await pushRegistration()).toBeUndefined();
    expect(await currentPushSubscription()).toBeUndefined();
    mockPush({ noRegistration: true });
    expect(await pushRegistration()).toBeUndefined();
    expect(await currentPushSubscription()).toBeUndefined();
  });

  it('waits a bounded time for a worker that is still installing', async () => {
    const push = mockPush();
    const installing = { active: null, pushManager: push.pushManager };
    push.serviceWorker.getRegistration.mockResolvedValue(installing as never);
    expect(await pushRegistration(20)).toBeUndefined();
    push.serviceWorker.ready = Promise.resolve(push.registration);
    expect(await pushRegistration(20)).toBe(push.registration);
  });
});

it('makes 128-bit device ids as 32 hex digits', () => {
  const a = newDeviceId();
  expect(a).toMatch(/^[0-9a-f]{32}$/);
  expect(newDeviceId()).not.toBe(a);
});
