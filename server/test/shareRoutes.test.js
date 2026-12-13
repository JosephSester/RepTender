import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';
import { openShares } from '../src/shares.js';
import { createApp } from '../src/app.js';
import { SHARE_LIMITS } from '../src/shareValidate.js';

const APP = 'https://josephsester.github.io';
const DEVICE_A = 'a'.repeat(32);
const DEVICE_B = 'b'.repeat(32);
const subscription = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } });
const T0 = Date.parse('2026-12-12T18:00:00.000Z');

let dir;
let store;
let shares;
let server;
let base;
let sent;
let sendResult;
let logs;
let clock;

async function start(limits) {
  const handler = createApp({
    store, send: async (sub, payload) => {
      sent.push({ endpoint: sub.endpoint, payload });
      return sendResult;
    },
    publicKey: 'PUBLIC-KEY', allowedOrigins: [APP], now: () => clock, log: (l) => logs.push(l), shares,
    shareLimits: limits ? { ...SHARE_LIMITS, ...limits } : undefined,
  });
  server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'reptender-share-api-'));
  store = await openStore(path.join(dir, 'state.json'));
  shares = await openShares(path.join(dir, 'shares'));
  sent = [];
  sendResult = 'ok';
  logs = [];
  clock = T0;
  await start();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

async function restart(limits) {
  await new Promise((resolve) => server.close(resolve));
  await start(limits);
}

const call = async (pathname, { method = 'GET', body, token, origin = APP } = {}) => {
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: {
      ...(origin ? { Origin: origin } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : undefined };
};

const pet = { id: 'pet-1', name: 'Noodle', species: 'Corn Snake' };
const feeding = (id, extra = {}) => ({ id, petId: 'pet-1', foodItem: 'Pinky mouse', ...extra });

/** Dad shares Noodle, Alex joins. */
async function sharedPet({ alexDevice } = {}) {
  const dad = (await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: 'Corn Snake', pushDeviceId: DEVICE_A } })).json;
  const sync = (who, body) => call(`/api/shares/${dad.shareId}/sync`, { method: 'POST', token: who.token, body });
  await sync(dad, { since: 0, changes: [{ table: 'pets', id: 'pet-1', row: pet }] });
  const { code } = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
  const alex = (await call('/api/join', { method: 'POST', body: { code, name: 'Alex', ...(alexDevice ? { pushDeviceId: alexDevice } : {}) } })).json;
  return { dad, alex, sync, code, shareId: dad.shareId };
}

describe('create, invite and join', () => {
  it('creates a share with the caller as owner and returns a 43-character token once', async () => {
    const res = await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: 'Corn Snake' } });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ shareId: expect.stringMatching(/^[0-9a-f]{32}$/), memberId: expect.stringMatching(/^[0-9a-f]{32}$/), token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    const file = await readFile(path.join(dir, 'shares', `${res.json.shareId}.json`), 'utf8');
    expect(file).not.toContain(res.json.token); // only its SHA-256 is stored
    const info = await call(`/api/shares/${res.json.shareId}`, { token: res.json.token });
    expect(info.json).toEqual({ shareId: res.json.shareId, petName: 'Noodle', species: 'Corn Snake', seq: 0, members: [{ id: res.json.memberId, name: 'Dad', role: 'owner' }] });
  });

  it('makes an 8-symbol code valid 24 hours, for one phone', async () => {
    const { dad, alex, code, shareId } = await sharedPet();
    expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
    expect(alex).toEqual({
      shareId, memberId: expect.stringMatching(/^[0-9a-f]{32}$/), token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      petName: 'Noodle', species: 'Corn Snake', ownerName: 'Dad',
    });
    expect((await call('/api/join', { method: 'POST', body: { code, name: 'Sam' } })).status).toBe(404); // single use
    const info = await call(`/api/shares/${shareId}`, { token: dad.token });
    expect(info.json.members.map((m) => [m.name, m.role])).toEqual([['Dad', 'owner'], ['Alex', 'member']]);
    const file = await readFile(path.join(dir, 'shares', `${shareId}.json`), 'utf8');
    expect(file).not.toContain(code.replace('-', ''));
  });

  it('reads the code case-insensitively without spaces or dashes', async () => {
    const dad = (await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: '' } })).json;
    const { code } = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
    const typed = ` ${code.toLowerCase().replace('-', ' ')} `;
    expect((await call('/api/join', { method: 'POST', body: { code: typed, name: 'Alex' } })).status).toBe(200);
  });

  it('expires a code after 24 hours, and a new code replaces the old one', async () => {
    const dad = (await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: '' } })).json;
    const first = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
    expect(first.expiresAt).toBe(new Date(T0 + 24 * 60 * 60 * 1000).toISOString());
    const second = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
    expect((await call('/api/join', { method: 'POST', body: { code: first.code, name: 'Alex' } })).status).toBe(404);
    clock = T0 + 24 * 60 * 60 * 1000;
    expect((await call('/api/join', { method: 'POST', body: { code: second.code, name: 'Alex' } })).status).toBe(404);
  });

  it('lets a member make a code too, up to 8 members', async () => {
    const { alex, shareId } = await sharedPet();
    for (let i = 3; i <= 8; i++) {
      const { code } = (await call(`/api/shares/${shareId}/invite`, { method: 'POST', token: alex.token })).json;
      expect((await call('/api/join', { method: 'POST', body: { code, name: `Kid ${i}` } })).status).toBe(200);
    }
    const { code } = (await call(`/api/shares/${shareId}/invite`, { method: 'POST', token: alex.token })).json;
    const ninth = await call('/api/join', { method: 'POST', body: { code, name: 'Kid 9' } });
    expect(ninth.status).toBe(409);
    expect(ninth.json).toEqual({ error: 'this pet is shared with too many phones' });
  });

  it('allows at most 20 failed join attempts per 10 minutes across the service', async () => {
    const dad = (await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: '' } })).json;
    const { code } = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
    for (let i = 0; i < 20; i++) expect((await call('/api/join', { method: 'POST', body: { code: 'ZZZZ-ZZZZ', name: 'Eve' } })).status).toBe(404);
    const refused = await call('/api/join', { method: 'POST', body: { code, name: 'Alex' } }); // even the right code
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('600');
    clock = T0 + 10 * 60 * 1000;
    expect((await call('/api/join', { method: 'POST', body: { code, name: 'Alex' } })).status).toBe(200);
  });

  it('caps the number of shares', async () => {
    await restart({ maxShares: 2 });
    for (let i = 0; i < 2; i++) expect((await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: `Pet ${i}`, species: '' } })).status).toBe(200);
    expect((await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'One more', species: '' } })).status).toBe(503);
  });
});

describe('sync', () => {
  it('returns every newer record oldest first, with who made and who last changed it', async () => {
    const { dad, alex, sync } = await sharedPet();
    const first = await sync(alex, { since: 0, changes: [{ table: 'feedings', id: 'f1', row: feeding('f1') }] });
    expect(first.status).toBe(200);
    expect(first.json).toEqual({
      seq: 2,
      more: false,
      members: [{ id: dad.memberId, name: 'Dad', role: 'owner' }, { id: alex.memberId, name: 'Alex', role: 'member' }],
      changes: [
        { table: 'pets', id: 'pet-1', row: pet, by: dad.memberId, createdBy: dad.memberId, seq: 1 },
        { table: 'feedings', id: 'f1', row: feeding('f1'), by: alex.memberId, createdBy: alex.memberId, seq: 2 },
      ],
    });
    // Dad edits Alex's feeding, then deletes it: createdBy stays Alex, and a tombstone tells the others.
    const edit = await sync(dad, { since: 1, changes: [{ table: 'feedings', id: 'f1', row: feeding('f1', { quantity: 2 }) }] });
    expect(edit.json.changes).toEqual([{ table: 'feedings', id: 'f1', row: feeding('f1', { quantity: 2 }), by: dad.memberId, createdBy: alex.memberId, seq: 3 }]);
    await sync(dad, { since: 3, changes: [{ table: 'feedings', id: 'f1', row: null }] });
    const pulled = await sync(alex, { since: 2, changes: [] });
    expect(pulled.json).toMatchObject({ seq: 4, changes: [{ table: 'feedings', id: 'f1', row: null, by: dad.memberId, createdBy: alex.memberId, seq: 4 }] });
    // Deleting something the server never had stores nothing.
    expect((await sync(alex, { since: 4, changes: [{ table: 'poops', id: 'nope', row: null }] })).json).toMatchObject({ seq: 4, changes: [] });
  });

  it('pages long answers with more: true', async () => {
    await restart({ pageSize: 2 });
    const { alex, sync } = await sharedPet();
    await sync(alex, { since: 0, changes: ['a', 'b', 'c'].map((id) => ({ table: 'notes', id, row: { id, petId: 'pet-1', text: id } })) });
    const page1 = await sync(alex, { since: 0, changes: [] });
    expect(page1.json).toMatchObject({ seq: 2, more: true });
    expect(page1.json.changes.map((c) => c.id)).toEqual(['pet-1', 'a']);
    const page2 = await sync(alex, { since: 2, changes: [] });
    expect(page2.json).toMatchObject({ seq: 4, more: false });
    expect(page2.json.changes.map((c) => c.id)).toEqual(['b', 'c']);
  });

  it('sends everything again when the phone is ahead of the server', async () => {
    const { alex, sync } = await sharedPet();
    const res = await sync(alex, { since: 99, changes: [] });
    expect(res.json).toMatchObject({ seq: 1, changes: [{ id: 'pet-1' }] });
  });

  it('enforces the record and size limits without saving part of a request', async () => {
    await restart({ maxRecords: 3 });
    const { alex, sync } = await sharedPet();
    const notes = (ids) => ids.map((id) => ({ table: 'notes', id, row: { id, petId: 'pet-1', text: id } }));
    expect((await sync(alex, { since: 0, changes: notes(['a', 'b']) })).status).toBe(200);
    const full = await sync(alex, { since: 0, changes: notes(['a', 'c', 'd']) });
    expect(full.status).toBe(413);
    expect(full.json).toEqual({ error: 'this shared pet has too many records' });
    expect((await sync(alex, { since: 0, changes: [] })).json.seq).toBe(3); // nothing of the refused request was kept
    const huge = await call('/api/shares/' + 'f'.repeat(32) + '/sync', { method: 'POST', token: alex.token, body: { since: 0, changes: [], pad: 'x'.repeat(SHARE_LIMITS.maxBodyBytes) } });
    expect(huge.status).toBe(413);
  });

  it('accepts bodies over the device limit (128 KB) up to 2 MB', async () => {
    const { alex, sync } = await sharedPet();
    const changes = Array.from({ length: 20 }, (_, i) => ({ table: 'notes', id: `n${i}`, row: { id: `n${i}`, petId: 'pet-1', text: 'x'.repeat(15_000) } }));
    expect((await sync(alex, { since: 0, changes })).status).toBe(200);
  });

  it('notifies every other member with a known device, not the sender, one tag per notice', async () => {
    await store.put(DEVICE_A, { subscription: subscription('dad'), reminders: [], sent: {}, createdAt: T0, updatedAt: T0 });
    await store.put(DEVICE_B, { subscription: subscription('alex'), reminders: [], sent: {}, createdAt: T0, updatedAt: T0 });
    const { alex, sync, shareId } = await sharedPet({ alexDevice: DEVICE_B });
    const notices = [{ title: 'Alex fed Noodle', body: '1 Pinky mouse · Ate it' }, { title: 'Alex logged a poop for Noodle', body: 'Normal' }];
    await sync(alex, { since: 0, changes: [{ table: 'feedings', id: 'f1', row: feeding('f1') }], notices });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent).toEqual([
      { endpoint: subscription('dad').endpoint, payload: { title: 'Alex fed Noodle', body: '1 Pinky mouse · Ate it', url: '#/pets/pet-1', tag: `share-${shareId.slice(0, 8)}-2-0` } },
      { endpoint: subscription('dad').endpoint, payload: { title: 'Alex logged a poop for Noodle', body: 'Normal', url: '#/pets/pet-1', tag: `share-${shareId.slice(0, 8)}-2-1` } },
    ]);
    expect(logs).toEqual([]);
  });

  it('updates the device link, and forgets a device whose subscription is gone', async () => {
    await store.put(DEVICE_A, { subscription: subscription('dad'), reminders: [], sent: {}, createdAt: T0, updatedAt: T0 });
    const { dad, alex, sync } = await sharedPet();
    await sync(dad, { since: 0, changes: [], pushDeviceId: null }); // Dad turned notifications off
    await sync(alex, { since: 0, changes: [], notices: [{ title: 'Alex fed Noodle' }] });
    expect(sent).toEqual([]);
    await sync(dad, { since: 0, changes: [], pushDeviceId: DEVICE_A });
    sendResult = 'gone';
    await sync(alex, { since: 0, changes: [], notices: [{ title: 'Alex fed Noodle' }, { title: 'Alex fed Noodle again' }] });
    await vi.waitFor(() => expect(store.get(DEVICE_A)).toBeUndefined());
    await store.save(); // saves run in order: this one ends after the service's own
    expect(sent).toHaveLength(1); // the second notice isn't tried on a dead subscription
  });
});

describe('leave and stop', () => {
  it('a member leaves; the others keep sharing', async () => {
    const { dad, alex, sync, shareId } = await sharedPet();
    expect((await call(`/api/shares/${shareId}/members/me`, { method: 'DELETE', token: alex.token })).status).toBe(204);
    expect((await sync(alex, { since: 0, changes: [] })).status).toBe(404);
    expect((await call(`/api/shares/${shareId}`, { token: dad.token })).json.members.map((m) => m.name)).toEqual(['Dad']);
  });

  it('only the owner can stop sharing; afterwards every token gets 404', async () => {
    const { dad, alex, sync, shareId } = await sharedPet();
    const refused = await call(`/api/shares/${shareId}`, { method: 'DELETE', token: alex.token });
    expect(refused.status).toBe(403);
    expect((await call(`/api/shares/${shareId}`, { method: 'DELETE', token: dad.token })).status).toBe(204);
    expect(await readdir(path.join(dir, 'shares'))).toEqual([]);
    expect((await sync(alex, { since: 0, changes: [] })).status).toBe(404);
    expect((await sync(dad, { since: 0, changes: [] })).status).toBe(404);
  });

  it('the owner leaving stops sharing for everyone', async () => {
    const { dad, alex, sync, shareId } = await sharedPet();
    expect((await call(`/api/shares/${shareId}/members/me`, { method: 'DELETE', token: dad.token })).status).toBe(204);
    expect((await sync(alex, { since: 0, changes: [] })).status).toBe(404);
  });
});

describe('requests', () => {
  it('allows the Authorization header in the preflight', async () => {
    const res = await call(`/api/shares/${'a'.repeat(32)}/sync`, { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-headers')).toBe('Content-Type, Authorization');
  });

  it('401 without a token, 404 with a wrong one, 400 for a bad id, 405 for other methods', async () => {
    const { shareId } = await sharedPet();
    expect((await call(`/api/shares/${shareId}`)).status).toBe(401);
    expect((await call(`/api/shares/${shareId}`, { token: 'x'.repeat(43) })).status).toBe(404);
    expect((await call(`/api/shares/${'c'.repeat(32)}`, { token: 'x'.repeat(43) })).status).toBe(404);
    expect((await call('/api/shares/NOT-AN-ID', { token: 'x'.repeat(43) })).status).toBe(400);
    const wrong = await call(`/api/shares/${shareId}/sync`, { token: 'x'.repeat(43) });
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get('allow')).toBe('POST');
    expect((await call('/api/shares')).status).toBe(405);
    expect((await call('/api/join')).status).toBe(405);
    expect((await call('/api/shares', { method: 'POST', body: { name: '', petName: 'Noodle' } })).json).toEqual({ error: 'name must be 1 to 30 characters' });
    expect(logs).toEqual([]);
  });

  it('keeps shares across a restart of the service', async () => {
    const { alex, sync } = await sharedPet();
    shares = await openShares(path.join(dir, 'shares'));
    await restart();
    expect((await sync(alex, { since: 0, changes: [] })).json.changes.map((c) => c.id)).toEqual(['pet-1']);
  });

  it('answers 503 "busy" beyond 4 share requests in flight, without touching device routes', async () => {
    const { shareId, dad } = await sharedPet();
    const port = new URL(base).port;
    // Four sync requests whose bodies never finish: each holds a slot while the server waits for the rest.
    const open = Array.from({ length: 4 }, () => {
      const req = http.request({
        host: '127.0.0.1', port, method: 'POST', path: `/api/shares/${shareId}/sync`,
        headers: { 'Content-Type': 'application/json', 'Content-Length': '1000', Authorization: `Bearer ${dad.token}` },
      });
      req.on('error', () => {});
      req.write('{');
      return req;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const busy = await call('/api/shares', { method: 'POST', body: { name: 'Sam', petName: 'Noodle', species: '' } });
    expect(busy.status).toBe(503);
    expect(busy.json).toEqual({ error: 'busy, try again' });
    expect((await call(`/api/shares/${shareId}`, { token: dad.token })).status).toBe(503);
    expect((await call('/api/join', { method: 'POST', body: { code: 'ABCD-EFGH', name: 'Sam' } })).status).toBe(503);
    expect((await call('/api/health')).status).toBe(200);
    expect((await call(`/api/devices/${DEVICE_A}`, { method: 'DELETE' })).status).toBe(204);
    for (const req of open) req.destroy();
    await vi.waitFor(async () => expect((await call(`/api/shares/${shareId}`, { token: dad.token })).status).toBe(200));
  });
});
