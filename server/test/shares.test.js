import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openShares, ShareFullError, ShareNotFound } from '../src/shares.js';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const NOW = Date.parse('2026-12-12T18:00:00.000Z');

let root;
let dir;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'reptender-shares-'));
  dir = path.join(root, 'data', 'shares');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const share = (id, invites = {}) => ({
  version: 1, id, petName: 'Noodle', species: 'Corn Snake', createdAt: '2026-12-12T18:00:00.000Z', seq: 0,
  members: { ['m'.repeat(32)]: { name: 'Dad', tokenHash: 'h', role: 'owner', joinedAt: '2026-12-12T18:00:00.000Z' } },
  invites, records: {},
});

it('starts empty, creating the folder', async () => {
  const shares = await openShares(dir);
  expect(shares.count()).toBe(0);
  expect(await readdir(dir)).toEqual([]);
});

it('keeps shares and their invites across a restart, one 0600 file each', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A, { hashA: { expiresAt: NOW + 1000 } }));
  await shares.create(share(B));
  expect(shares.count()).toBe(2);
  expect(shares.has(A)).toBe(true);

  const again = await openShares(dir);
  expect(again.count()).toBe(2);
  expect(again.findInvite('hashA', NOW)).toBe(A);
  expect(again.findInvite('hashA', NOW + 1000)).toBeUndefined(); // expired
  expect(again.findInvite('nope', NOW)).toBeUndefined();
  expect((await readdir(dir)).sort()).toEqual([`${A}.json`, `${B}.json`]);
  if (process.platform !== 'win32') expect((await stat(path.join(dir, `${A}.json`))).mode & 0o777).toBe(0o600);
});

it('update saves changes, keeps the invite index current and returns the value', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A, { old: { expiresAt: NOW + 1000 } }));
  const value = await shares.update(A, (s) => {
    s.seq = 5;
    s.invites = { fresh: { expiresAt: NOW + 2000 } };
    return { value: 'done', save: true };
  });
  expect(value).toBe('done');
  expect(shares.findInvite('old', NOW)).toBeUndefined(); // a new code replaces the old one
  expect(shares.findInvite('fresh', NOW)).toBe(A);
  expect(JSON.parse(await readFile(path.join(dir, `${A}.json`), 'utf8')).seq).toBe(5);

  // Without save, changes stay in the caller's copy only.
  await shares.update(A, (s) => {
    s.seq = 99;
    return { value: undefined };
  });
  expect(await shares.update(A, (s) => ({ value: s.seq }))).toBe(5);
});

it('remove deletes the file and forgets the share and its invites', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A, { code: { expiresAt: NOW + 1000 } }));
  await shares.update(A, () => ({ value: undefined, remove: true }));
  expect(shares.has(A)).toBe(false);
  expect(shares.count()).toBe(0);
  expect(shares.findInvite('code', NOW)).toBeUndefined();
  expect(await readdir(dir)).toEqual([]);
  await expect(shares.update(A, () => ({ value: 1 }))).rejects.toBeInstanceOf(ShareNotFound);
});

it('runs updates of one share one at a time, so none is lost', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A));
  await Promise.all(
    Array.from({ length: 10 }, () =>
      shares.update(A, async (s) => {
        const seq = s.seq;
        await new Promise((r) => setTimeout(r, 2));
        s.seq = seq + 1;
        return { value: undefined, save: true };
      }),
    ),
  );
  expect(await shares.update(A, (s) => ({ value: s.seq }))).toBe(10);
  expect(await readdir(dir)).toEqual([`${A}.json`]); // no temp file left behind
});

it('refuses to save a share over the size limit and keeps the old file', async () => {
  const shares = await openShares(dir, { maxBytes: 2000 });
  await shares.create(share(A));
  await expect(
    shares.update(A, (s) => {
      s.records['notes:n1'] = { seq: 1, row: { id: 'n1', text: 'x'.repeat(3000) }, by: 'm', createdBy: 'm' };
      return { value: undefined, save: true };
    }),
  ).rejects.toBeInstanceOf(ShareFullError);
  expect(await shares.update(A, (s) => ({ value: Object.keys(s.records).length }))).toBe(0);
});

it('moves an unreadable share file aside and ignores leftover temp files', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A));
  await shares.create(share(B));
  await writeFile(path.join(dir, `${B}.json`), '{ not json');
  await writeFile(path.join(dir, `${A}.json.tmp`), 'half');
  const logs = [];
  const again = await openShares(dir, { log: (line) => logs.push(line) });
  expect(again.count()).toBe(1);
  expect(again.has(A)).toBe(true);
  expect(logs).toEqual(['share bbbbbb… unreadable, moved aside']);
  const names = (await readdir(dir)).sort();
  expect(names).toHaveLength(3);
  expect(names[2]).toMatch(/^b{32}\.json\.corrupt-\d+$/);
});

it('a share file that turns unreadable during a request fails with a generic message (no content, no path)', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A));
  await writeFile(path.join(dir, `${A}.json`), '{"petName":"Noodle the Secret Name", broken');
  const err = await shares.update(A, () => ({ value: 1 })).catch((e) => e);
  expect(err).toBeInstanceOf(Error);
  expect(err.message).toBe('share file unreadable');
  expect(await shares.update(B, () => ({ value: 1 })).catch((e) => e)).toBeInstanceOf(ShareNotFound);
});
