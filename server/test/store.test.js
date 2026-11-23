import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';

let dir;
let file;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'reptender-push-'));
  file = path.join(dir, 'data', 'state.json');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const device = (n) => ({ subscription: { endpoint: `https://fcm.googleapis.com/${n}`, keys: { p256dh: 'p', auth: 'a' } }, reminders: [], sent: {}, createdAt: n, updatedAt: n });

it('starts empty, creating the data folder', async () => {
  const store = await openStore(file);
  expect(store.size()).toBe(0);
  expect(store.entries()).toEqual([]);
  expect(await readdir(path.dirname(file))).toEqual([]);
});

it('keeps devices across a restart', async () => {
  const store = await openStore(file);
  store.put('a'.repeat(32), device(1));
  store.put('b'.repeat(32), device(2));
  await store.save();
  expect(store.remove('b'.repeat(32))).toBe(true);
  expect(store.remove('c'.repeat(32))).toBe(false);
  await store.save();

  const again = await openStore(file);
  expect(again.size()).toBe(1);
  expect(again.get('a'.repeat(32))).toEqual(device(1));
  expect(again.get('b'.repeat(32))).toBeUndefined();
  expect(again.get('constructor')).toBeUndefined();
  expect(await readdir(path.dirname(file))).toEqual(['state.json']); // no temp file left behind
});

it('writes overlapping saves in order, so the last state wins', async () => {
  const store = await openStore(file);
  const saves = [];
  for (let i = 0; i < 5; i++) {
    store.put('a'.repeat(32), device(i));
    saves.push(store.save());
  }
  await Promise.all(saves);
  expect(JSON.parse(await readFile(file, 'utf8')).devices['a'.repeat(32)].updatedAt).toBe(4);
});

it('moves an unreadable file aside and starts empty', async () => {
  const store = await openStore(file);
  await store.save();
  await writeFile(file, '{ not json');
  const logs = [];
  const again = await openStore(file, (line) => logs.push(line));
  expect(again.size()).toBe(0);
  expect(logs).toEqual([expect.stringContaining('state file unreadable')]);
  const names = await readdir(path.dirname(file));
  expect(names).toHaveLength(1);
  expect(names[0]).toMatch(/^state\.json\.corrupt-\d+$/);
});
