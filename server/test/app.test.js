import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';
import { createApp, MAX_DEVICES, TEST_NOTIFICATION } from '../src/app.js';
import { LIMITS } from '../src/validate.js';

const APP = 'https://josephsester.github.io';
const ID = '0123456789abcdef0123456789abcdef';
const NOW = Date.parse('2026-11-22T18:00:00.000Z');
const subscription = { endpoint: 'https://web.push.apple.com/QAbc', expirationTime: null, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } };
const reminder = { id: 'feed:p1:2026-11-23T00:00:00.000Z', at: '2026-11-23T00:00:00.000Z', title: 'Feed Noodle · 1 Pinky mouse', body: 'Tap to log the feeding.', url: '#/pets/p1' };

let dir;
let store;
let server;
let base;
let sent;
let sendResult;
let logs;
let duringSend;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'reptender-push-'));
  store = await openStore(path.join(dir, 'state.json'));
  sent = [];
  sendResult = 'ok';
  logs = [];
  duringSend = undefined;
  const send = async (sub, payload) => {
    sent.push({ sub, payload });
    await duringSend?.();
    return sendResult;
  };
  const handler = createApp({ store, send, publicKey: 'PUBLIC-KEY', allowedOrigins: [APP, 'http://localhost:5173'], now: () => NOW, log: (l) => logs.push(l) });
  server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

const call = (pathname, { method = 'GET', body, origin = APP, type = 'application/json' } = {}) =>
  fetch(`${base}${pathname}`, {
    method,
    headers: { ...(origin ? { Origin: origin } : {}), ...(body !== undefined ? { 'Content-Type': type } : {}) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

const put = (body, id = ID) => call(`/api/devices/${id}`, { method: 'PUT', body });

describe('CORS', () => {
  it('answers the preflight for the app and for local dev', async () => {
    for (const origin of [APP, 'http://localhost:5173']) {
      const res = await call(`/api/devices/${ID}`, { method: 'OPTIONS', origin });
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
      expect(res.headers.get('access-control-allow-methods')).toBe('GET, PUT, POST, DELETE');
      expect(res.headers.get('access-control-allow-headers')).toBe('Content-Type, Authorization');
    }
  });

  it('refuses other sites, but allows calls without an Origin (curl)', async () => {
    const evil = await call('/api/vapid-public-key', { origin: 'https://evil.example' });
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
    await put({ subscription, reminders: [] });
    expect((await call(`/api/devices/${ID}`, { method: 'DELETE', origin: 'https://evil.example' })).status).toBe(403);
    expect(store.get(ID)).toBeDefined();
    const curl = await call('/api/vapid-public-key', { origin: null });
    expect(curl.status).toBe(200);
  });
});

it('GET /api/vapid-public-key and /api/health', async () => {
  const res = await call('/api/vapid-public-key');
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ publicKey: 'PUBLIC-KEY' });
  expect(await (await call('/api/health')).json()).toEqual({ ok: true });
});

describe('PUT /api/devices/:id', () => {
  it('stores the subscription and reminders, and saves them to disk', async () => {
    const res = await put({ subscription, reminders: [reminder], tz: 'America/New_York' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, reminders: 1 });
    const device = (await openStore(path.join(dir, 'state.json'))).get(ID);
    expect(device).toEqual({
      subscription: { endpoint: subscription.endpoint, keys: subscription.keys },
      reminders: [reminder], tz: 'America/New_York', sent: {}, createdAt: NOW, updatedAt: NOW,
    });
  });

  it('rejects bad ids, bad bodies and the wrong content type', async () => {
    expect((await put({ subscription, reminders: [] }, 'not-a-device')).status).toBe(400);
    expect((await put({ subscription, reminders: [] }, 'A'.repeat(32))).status).toBe(400);
    const bad = await put({ subscription: { ...subscription, endpoint: 'https://evil.example/x' }, reminders: [] });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'subscription.endpoint is not a known push service' });
    expect((await put('{ nope')).status).toBe(400);
    expect((await call(`/api/devices/${ID}`, { method: 'PUT', body: '{}', type: 'text/plain' })).status).toBe(415);
    expect(store.size()).toBe(0);
  });

  it('refuses a body over the size limit', async () => {
    const res = await put({ subscription, reminders: [], padding: 'x'.repeat(LIMITS.maxBodyBytes) });
    expect(res.status).toBe(413);
    expect(store.size()).toBe(0);
  });

  it('caps the number of devices', async () => {
    for (let i = 0; i < MAX_DEVICES; i++) expect((await put({ subscription, reminders: [] }, i.toString(16).padStart(32, '0'))).status).toBe(200);
    expect((await put({ subscription, reminders: [] }, 'f'.repeat(32))).status).toBe(503);
    expect((await put({ subscription, reminders: [reminder] }, '0'.repeat(32))).status).toBe(200); // a known phone can still update
  });
});

it('DELETE /api/devices/:id forgets the device (and is fine when it is unknown)', async () => {
  await put({ subscription, reminders: [reminder] });
  expect((await call(`/api/devices/${ID}`, { method: 'DELETE' })).status).toBe(204);
  expect(store.get(ID)).toBeUndefined();
  expect((await openStore(path.join(dir, 'state.json'))).get(ID)).toBeUndefined();
  expect((await call(`/api/devices/${ID}`, { method: 'DELETE' })).status).toBe(204);
});

describe('POST /api/devices/:id/test', () => {
  it('sends the test notification to the stored subscription', async () => {
    await put({ subscription, reminders: [] });
    const res = await call(`/api/devices/${ID}/test`, { method: 'POST' });
    expect(res.status).toBe(200);
    expect(sent).toEqual([{ sub: { endpoint: subscription.endpoint, keys: subscription.keys }, payload: TEST_NOTIFICATION }]);
  });

  it('404 for an unknown device, 410 (and forgets it) when the subscription is gone, 502 when refused', async () => {
    expect((await call(`/api/devices/${ID}/test`, { method: 'POST' })).status).toBe(404);
    await put({ subscription, reminders: [] });
    sendResult = 'failed';
    expect((await call(`/api/devices/${ID}/test`, { method: 'POST' })).status).toBe(502);
    sendResult = 'gone';
    expect((await call(`/api/devices/${ID}/test`, { method: 'POST' })).status).toBe(410);
    expect(store.get(ID)).toBeUndefined();
  });
});

it('404 for other paths and 405 for other methods', async () => {
  expect((await call('/')).status).toBe(404);
  expect((await call('/api/devices')).status).toBe(404);
  const wrong = await call(`/api/devices/${ID}`);
  expect(wrong.status).toBe(405);
  expect(wrong.headers.get('allow')).toBe('PUT, DELETE');
  const wrongTest = await call(`/api/devices/${ID}/test`);
  expect(wrongTest.status).toBe(405);
  expect(wrongTest.headers.get('allow')).toBe('POST');
  expect(logs).toEqual([]);
});

it('400 for a malformed request target, without logging an error', async () => {
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, method: 'GET', path: 'http://[' }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end();
  });
  expect(status).toBe(400);
  expect(logs).toEqual([]);
});

it('keeps a device that was re-subscribed while its test send failed with 410', async () => {
  await put({ subscription, reminders: [] });
  const other = { ...subscription, endpoint: 'https://web.push.apple.com/Other' };
  sendResult = 'gone';
  duringSend = () => put({ subscription: other, reminders: [] });
  expect((await call(`/api/devices/${ID}/test`, { method: 'POST' })).status).toBe(410);
  expect(store.get(ID)?.subscription.endpoint).toBe(other.endpoint);
});
