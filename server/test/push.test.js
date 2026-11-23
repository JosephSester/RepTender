import { expect, it } from 'vitest';
import { createSender, TTL_SECONDS } from '../src/push.js';

const keys = { publicKey: 'PUBLIC', privateKey: 'PRIVATE', subject: 'https://josephsester.github.io/RepTender/' };
const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'p', auth: 'a' } };

/** A stand-in for the web-push module: records calls, fails with `status` when given one. */
function fakeWebPush(outcomes = []) {
  const calls = { vapid: [], sent: [] };
  return {
    calls,
    setVapidDetails: (...args) => calls.vapid.push(args),
    sendNotification: async (sub, body, options) => {
      calls.sent.push({ sub, body, options });
      const next = outcomes.shift();
      if (next instanceof Error) throw next;
      if (typeof next === 'number') throw Object.assign(new Error(`Received unexpected response code ${sub.endpoint}`), { statusCode: next });
      return { statusCode: 201 };
    },
  };
}

it('sets the VAPID details once and sends the payload as JSON with a TTL', async () => {
  const lib = fakeWebPush();
  const send = createSender(lib, keys);
  expect(lib.calls.vapid).toEqual([[keys.subject, 'PUBLIC', 'PRIVATE']]);
  expect(await send(subscription, { title: 'Feed Noodle', tag: 'r1' })).toBe('ok');
  expect(lib.calls.sent).toEqual([
    { sub: subscription, body: '{"title":"Feed Noodle","tag":"r1"}', options: { TTL: TTL_SECONDS, urgency: 'high', timeout: 10_000 } },
  ]);
});

it('sorts failures into gone, retry and failed', async () => {
  const lib = fakeWebPush([404, 410, 429, 500, 503, new Error('socket hang up'), 400, 403, 413]);
  const send = createSender(lib, keys);
  const results = [];
  for (let i = 0; i < 9; i++) results.push(await send(subscription, {}));
  expect(results).toEqual(['gone', 'gone', 'retry', 'retry', 'retry', 'retry', 'failed', 'failed', 'failed']);
});
