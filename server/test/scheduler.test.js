import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';
import { createScheduler, DEVICE_IDLE_MS, SENT_KEEP_MS, STALE_MS, upsertDevice } from '../src/scheduler.js';

const MIN = 60_000;
const T0 = Date.parse('2026-11-22T18:00:00.000Z');
const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const sub = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'p', auth: 'a' } });
const reminder = (id, atMs) => ({ id, at: new Date(atMs).toISOString(), title: `Title ${id}`, body: `Body ${id}`, url: '#/pets/p1' });

let dir;
let store;
let clock;
let calls;
let results;

/** A stubbed web-push sender: records each call and answers from `results` (default 'ok'). */
const send = async (subscription, payload) => {
  calls.push({ endpoint: subscription.endpoint, payload });
  return results.shift() ?? 'ok';
};

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'reptender-push-'));
  store = await openStore(path.join(dir, 'state.json'));
  clock = T0;
  calls = [];
  results = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const scheduler = () => createScheduler({ store, send, now: () => clock });

describe('tick', () => {
  it('sends each reminder once, when its time comes', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0 + MIN), reminder('r2', T0 + 10 * MIN)], tz: 'UTC' }, clock);
    const s = scheduler();
    expect(await s.tick()).toEqual({ sent: 0, skipped: false });
    clock = T0 + MIN;
    expect(await s.tick()).toEqual({ sent: 1, skipped: false });
    expect(calls).toEqual([{ endpoint: sub('a').endpoint, payload: { title: 'Title r1', body: 'Body r1', url: '#/pets/p1', tag: 'r1' } }]);
    clock = T0 + 2 * MIN;
    await s.tick();
    expect(calls).toHaveLength(1);
    clock = T0 + 11 * MIN;
    await s.tick();
    expect(calls.map((c) => c.payload.tag)).toEqual(['r1', 'r2']);
  });

  it('does not resend after the phone re-sends the same list, even across a restart', async () => {
    const list = [reminder('r1', T0)];
    upsertDevice(store, A, { subscription: sub('a'), reminders: list }, clock);
    await scheduler().tick();
    clock += MIN;
    store = await openStore(path.join(dir, 'state.json')); // restart: only what was saved is left
    upsertDevice(store, A, { subscription: sub('a2'), reminders: list }, clock);
    await scheduler().tick();
    expect(calls).toHaveLength(1);
  });

  it('skips reminders that are too old and forgets old sent marks', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('old', T0 - STALE_MS - MIN), reminder('recent', T0 - STALE_MS + MIN)] }, clock);
    await scheduler().tick();
    expect(calls.map((c) => c.payload.tag)).toEqual(['recent']);
    expect(Object.keys(store.get(A).sent).sort()).toEqual(['old', 'recent']);
    clock = T0 + SENT_KEEP_MS + MIN;
    store.get(A).updatedAt = clock; // still syncing
    store.get(A).reminders = [];
    await scheduler().tick();
    expect(store.get(A).sent).toEqual({});
  });

  it('removes a device whose subscription is gone (404/410) and keeps the others', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0), reminder('r2', T0)] }, clock);
    upsertDevice(store, B, { subscription: sub('b'), reminders: [reminder('r1', T0)] }, clock);
    results = ['gone', 'ok'];
    const logs = [];
    await createScheduler({ store, send, now: () => clock, log: (l) => logs.push(l) }).tick();
    expect(store.get(A)).toBeUndefined();
    expect(Object.keys(store.get(B).sent)).toEqual(['r1']);
    expect(calls.map((c) => c.endpoint)).toEqual([sub('a').endpoint, sub('b').endpoint]);
    expect(logs).toEqual(['device aaaaaa… unsubscribed, removed']);
    expect(logs.join(' ')).not.toContain('fcm.googleapis.com'); // never log subscription details
    const reopened = await openStore(path.join(dir, 'state.json'));
    expect(reopened.get(A)).toBeUndefined();
  });

  it('keeps a device whose subscription was replaced while the send was failing', async () => {
    upsertDevice(store, A, { subscription: sub('old'), reminders: [reminder('r1', T0)] }, clock);
    const replacing = async () => {
      upsertDevice(store, A, { subscription: sub('new'), reminders: [reminder('r1', T0)] }, clock);
      return 'gone';
    };
    await createScheduler({ store, send: replacing, now: () => clock }).tick();
    expect(store.get(A).subscription).toEqual(sub('new'));
  });

  it('retries a temporary failure next tick, and gives up on a refused message', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0), reminder('r2', T0)] }, clock);
    results = ['retry', 'failed'];
    const s = scheduler();
    expect((await s.tick()).sent).toBe(0);
    expect(Object.keys(store.get(A).sent)).toEqual(['r2']);
    clock += MIN;
    expect((await s.tick()).sent).toBe(1);
    expect(calls.map((c) => c.payload.tag)).toEqual(['r1', 'r2', 'r1']);
  });

  it('forgets a phone that stopped syncing', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [] }, clock);
    clock = T0 + DEVICE_IDLE_MS + MIN;
    await scheduler().tick();
    expect(store.size()).toBe(0);
  });

  it('never runs two ticks at once', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0)] }, clock);
    let release;
    const slow = () => new Promise((resolve) => { release = () => resolve('ok'); });
    const s = createScheduler({ store, send: slow, now: () => clock });
    const first = s.tick();
    expect(await s.tick()).toEqual({ sent: 0, skipped: true });
    await vi.waitFor(() => expect(release).toBeDefined());
    release();
    expect(await first).toEqual({ sent: 1, skipped: false });
  });
});

describe('upsertDevice', () => {
  it('replaces the list and subscription but keeps sent marks and createdAt', () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0)], tz: 'UTC' }, T0);
    store.get(A).sent.r1 = T0;
    upsertDevice(store, A, { subscription: sub('a2'), reminders: [], tz: 'Europe/Berlin' }, T0 + MIN);
    expect(store.get(A)).toEqual({ subscription: sub('a2'), reminders: [], tz: 'Europe/Berlin', sent: { r1: T0 }, createdAt: T0, updatedAt: T0 + MIN });
  });
});
