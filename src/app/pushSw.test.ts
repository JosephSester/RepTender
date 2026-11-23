import { describe, expect, it, vi } from 'vitest';
import pushSwSource from '../../public/push-sw.js?raw';

const SCOPE = 'https://josephsester.github.io/RepTender/';
type Handler = (event: unknown) => void;

/** Runs public/push-sw.js against a fake service worker global and returns what it registered. */
function loadPushSw(windows: { url: string; focus: () => Promise<unknown>; postMessage: (m: unknown) => void }[] = []) {
  const handlers: Record<string, Handler> = {};
  const showNotification = vi.fn(async (_title: string, _options?: NotificationOptions) => {});
  const openWindow = vi.fn(async (_url: string) => null);
  const matchAll = vi.fn(async () => windows);
  const fakeSelf = {
    registration: { scope: SCOPE, showNotification },
    clients: { matchAll, openWindow },
    addEventListener: (type: string, fn: Handler) => {
      handlers[type] = fn;
    },
  };
  new Function('self', pushSwSource)(fakeSelf);
  return { handlers, showNotification, openWindow, matchAll };
}

/** Fires an event and waits for the promise it passed to waitUntil. */
async function fire(handler: Handler, event: Record<string, unknown>) {
  let work: Promise<unknown> = Promise.resolve();
  handler({ ...event, waitUntil: (p: Promise<unknown>) => (work = p) });
  await work;
}

const pushEvent = (payload: unknown) => ({
  data: { json: () => (typeof payload === 'string' ? JSON.parse(payload) : payload) },
});

describe('push', () => {
  it('shows the reminder with the app icon, the badge, its tag and where to open', async () => {
    const sw = loadPushSw();
    await fire(sw.handlers.push, pushEvent({ title: 'Feed Noodle · 1 Pinky mouse', body: 'Tap to log the feeding.', url: '#/pets/p1', tag: 'feed:p1:x' }));
    expect(sw.showNotification).toHaveBeenCalledWith('Feed Noodle · 1 Pinky mouse', {
      body: 'Tap to log the feeding.',
      icon: `${SCOPE}icons/icon-192.png`,
      badge: `${SCOPE}icons/badge-96.png`,
      tag: 'feed:p1:x',
      data: { url: '#/pets/p1' },
    });
  });

  it('still shows a notification for an empty, broken or odd message', async () => {
    const sw = loadPushSw();
    await fire(sw.handlers.push, { data: null });
    await fire(sw.handlers.push, pushEvent('{ broken'));
    await fire(sw.handlers.push, pushEvent({ title: 5, url: 'https://evil.example/' }));
    expect(sw.showNotification).toHaveBeenCalledTimes(3);
    for (const [title, options] of sw.showNotification.mock.calls) {
      expect(title).toBe('RepTender');
      expect(options).toMatchObject({ body: '', data: { url: '#/' } });
      expect(options).not.toHaveProperty('tag');
    }
  });
});

describe('notificationclick', () => {
  const click = (url?: string) => ({ notification: { close: vi.fn(), data: url === undefined ? undefined : { url } } });

  it('focuses the open app and tells it which screen to show', async () => {
    const postMessage = vi.fn();
    const app = { url: `${SCOPE}#/schedule`, focus: vi.fn(async () => app), postMessage };
    const sw = loadPushSw([{ url: 'https://other.example/', focus: vi.fn(), postMessage: vi.fn() }, app]);
    const event = click('#/pets/p1');
    await fire(sw.handlers.notificationclick, event);
    expect(event.notification.close).toHaveBeenCalled();
    expect(sw.matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    expect(app.focus).toHaveBeenCalled();
    expect(postMessage).toHaveBeenCalledWith({ type: 'reptender-open', url: '#/pets/p1' });
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it('still sends the screen when focus is refused', async () => {
    const postMessage = vi.fn();
    const sw = loadPushSw([{ url: SCOPE, focus: vi.fn(async () => Promise.reject(new Error('not allowed'))), postMessage }]);
    await fire(sw.handlers.notificationclick, click('#/schedule'));
    expect(postMessage).toHaveBeenCalledWith({ type: 'reptender-open', url: '#/schedule' });
  });

  it('opens the app at that screen when it is not running, and at Home for an odd url', async () => {
    const sw = loadPushSw();
    await fire(sw.handlers.notificationclick, click('#/pets/p1/vet'));
    await fire(sw.handlers.notificationclick, click('javascript:alert(1)'));
    await fire(sw.handlers.notificationclick, click());
    expect(sw.openWindow.mock.calls).toEqual([[`${SCOPE}#/pets/p1/vet`], [`${SCOPE}#/`], [`${SCOPE}#/`]]);
  });
});
