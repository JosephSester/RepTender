import { vi } from 'vitest';
import { urlBase64ToBytes } from '../lib/pushClient';
import { PUSH_SERVER_URL } from '../lib/pushApi';

/** A real-looking VAPID public key (65 bytes, base64url). */
export const TEST_VAPID_KEY = 'BKG8elCS_lGr4GZa8kxK-2BGKNqafDs_vpxnyY18bmkYvxikrZKwXnLNMe5mPDhwkPShesQAhzWDceDSvk8w21g';
export const TEST_ENDPOINT = 'https://fcm.googleapis.com/fcm/send/test-endpoint';

interface MockPushOptions {
  /** Notification.permission before the tap. */
  permission?: NotificationPermission;
  /** What Notification.requestPermission() answers. */
  answer?: NotificationPermission;
  /** Start with a subscription made with TEST_VAPID_KEY. */
  subscribed?: boolean;
  /** navigator.serviceWorker.getRegistration() finds nothing (dev server). */
  noRegistration?: boolean;
}

/**
 * Stubs Notification, PushManager and navigator.serviceWorker with a working fake.
 * Undo with unmockPush() in afterEach.
 */
export function mockPush({ permission = 'default', answer = 'granted', subscribed = false, noRegistration = false }: MockPushOptions = {}) {
  const state: { permission: NotificationPermission; subscription: ReturnType<typeof makeSubscription> | undefined } = {
    permission,
    subscription: undefined,
  };
  let count = 0;
  function makeSubscription(key: ArrayBuffer) {
    count += 1;
    const endpoint = count === 1 ? TEST_ENDPOINT : `${TEST_ENDPOINT}-${count}`;
    const sub = {
      endpoint,
      options: { applicationServerKey: key, userVisibleOnly: true },
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } }),
      unsubscribe: vi.fn(async () => {
        if (state.subscription === sub) state.subscription = undefined;
        return true;
      }),
    };
    return sub;
  }
  const pushManager = {
    getSubscription: vi.fn(async () => state.subscription ?? null),
    subscribe: vi.fn(async (options: PushSubscriptionOptionsInit) => {
      state.subscription = makeSubscription((options.applicationServerKey as Uint8Array).slice().buffer as ArrayBuffer);
      return state.subscription;
    }),
  };
  const registration = { active: {}, pushManager };
  const requestPermission = vi.fn(async () => {
    state.permission = answer;
    return answer;
  });
  class FakeNotification {
    static get permission() {
      return state.permission;
    }
    static requestPermission = requestPermission;
  }
  const listeners = new Set<(e: MessageEvent) => void>();
  const serviceWorker = {
    getRegistration: vi.fn(async () => (noRegistration ? undefined : registration)),
    ready: new Promise(() => {}), // never needed: the fake registration is already active
    addEventListener: vi.fn((type: string, fn: (e: MessageEvent) => void) => type === 'message' && listeners.add(fn)),
    removeEventListener: vi.fn((type: string, fn: (e: MessageEvent) => void) => type === 'message' && listeners.delete(fn)),
    startMessages: vi.fn(),
  };
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true });
  if (subscribed) state.subscription = makeSubscription(urlBase64ToBytes(TEST_VAPID_KEY).buffer);
  /** A message from the service worker to the page. */
  const postFromWorker = (data: unknown) => listeners.forEach((fn) => fn(new MessageEvent('message', { data })));
  return { state, pushManager, registration, requestPermission, serviceWorker, postFromWorker, listeners };
}

export function unmockPush() {
  vi.unstubAllGlobals();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
}

export interface ServerCall {
  method: string;
  path: string;
  body?: unknown;
}

/**
 * Stubs fetch with the push server: GET key, PUT/DELETE device, POST test.
 * `status` overrides the answer for a path ("PUT /api/devices/…" style keys use the method and path).
 */
export function mockPushServer(status: Record<string, number> = {}) {
  const calls: ServerCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (!url.startsWith(PUSH_SERVER_URL)) throw new TypeError(`unexpected fetch ${url}`);
    const path = url.slice(PUSH_SERVER_URL.length);
    const method = init.method ?? 'GET';
    calls.push({ method, path, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
    const code = status[`${method} ${path}`] ?? status[method] ?? (method === 'DELETE' ? 204 : 200);
    if (code === 0) throw new TypeError('Failed to fetch');
    if (code === 204) return new Response(null, { status: 204 });
    const body = path === '/api/vapid-public-key' ? { publicKey: TEST_VAPID_KEY } : code < 300 ? { ok: true } : { error: 'nope' };
    return new Response(JSON.stringify(body), { status: code, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}
