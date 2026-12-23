import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { db, resetDb } from '../../db/db';
import { createPet, deletePet, updatePet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { deletePoop, logPoop } from '../../db/poops';
import { addNote, updateNote } from '../../db/notes';
import { createVetVisit } from '../../db/vetVisits';
import { completeCareTask, createCareTask } from '../../db/care';
import { savePhoto } from '../../db/photos';
import { updateSettings } from '../../db/settings';
import { pendingSignature } from '../../db/shares';
import type { Pet } from '../../domain/types';
import { MAX_ROW_BYTES } from '../../domain/shareRows';
import { createShare } from '../../lib/shareApi';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { batches, MAX_BATCH_BYTES, MAX_BATCH_CHANGES, stopOrLeave, syncAllShares, syncShare } from './syncEngine';

const ts = '2026-12-12T18:00:00.000Z';
const DEVICE = '0123456789abcdef0123456789abcdef';

let server: ShareServer;
let noodle: Pet;

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob); // fake-indexeddb only keeps real Blobs
  await resetDb();
  server = mockShareServer();
  noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const photo = () => savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 1, height: 1 });

/** This phone starts sharing Noodle as "Dad" (what Start sharing stores). */
async function shareAsOwner(petId = noodle.id) {
  const created = await createShare({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
  await db.shares.add({
    id: created.shareId, petId, memberId: created.memberId, token: created.token, role: 'owner', myName: 'Dad', lastSeq: 0,
    members: [{ id: created.memberId, name: 'Dad', role: 'owner' }], names: { [created.memberId]: 'Dad' },
  });
  return created;
}

const lastSync = () => server.routeCalls('sync').at(-1)!.body as { since: number; changes: { table: string; id: string; row: unknown }[]; notices?: unknown[]; pushDeviceId?: unknown };

describe('sending', () => {
  it('uploads the pet and its history once, without photos', async () => {
    const pet = await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3, photoId: await photo(), sire: { name: 'Big Red', petId: noodle.id } });
    const meal = await logFeeding({ petId: pet.id, at: ts, foodItem: 'Crickets', quantity: 8, outcome: 'ate' });
    const visit = await createVetVisit({ petId: pet.id, date: '2026-12-01', clinic: 'Exotic Vets', photoIds: [await photo()] });
    const task = await createCareTask({ petId: pet.id, name: 'Mist', intervalDays: 2 });
    await completeCareTask(task.id, ts);
    await logPoop({ petId: noodle.id, at: ts, kind: 'normal' }); // another pet: not shared
    const { shareId } = await shareAsOwner(pet.id);

    expect(await syncShare(shareId)).toBe('synced');
    expect(lastSync().changes.map((c) => c.table)).toEqual(['pets', 'feedings', 'vetVisits', 'careTasks', 'careCompletions']);
    expect(server.row(shareId, 'pets', pet.id)).toMatchObject({ name: 'Ziggy', sire: { name: 'Big Red' } });
    expect(server.row(shareId, 'pets', pet.id)).not.toHaveProperty('photoId');
    expect((server.row(shareId, 'pets', pet.id) as { sire: object }).sire).not.toHaveProperty('petId');
    expect(server.row(shareId, 'vetVisits', visit.id)).not.toHaveProperty('photoIds');
    expect(server.row(shareId, 'feedings', meal.id)).toMatchObject({ foodItem: 'Crickets' });
    expect(await db.syncBase.count()).toBe(5);
    expect(await db.shares.get(shareId)).toMatchObject({ lastSeq: 5, syncedAt: expect.any(String) });
    expect(await pendingSignature()).toBe('');

    expect(await syncShare(shareId)).toBe('synced');
    expect(lastSync()).toMatchObject({ since: 5, changes: [] }); // nothing new to send
  });

  it('sends edits and deletes, and a tombstone for a deleted row', async () => {
    const note = await addNote({ petId: noodle.id, at: ts, text: 'Shed soon' });
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    expect(await pendingSignature()).toBe('');
    await updateNote(note.id, { text: 'Shed done' });
    expect(await pendingSignature()).toMatch(new RegExp(`^${shareId}\\|notes\\|${note.id}\\|`));
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'notes', id: note.id, row: expect.objectContaining({ text: 'Shed done' }) }]);
    await db.notes.delete(note.id);
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'notes', id: note.id, row: null }]);
    expect(server.row(shareId, 'notes', note.id)).toBeNull();
    expect(await db.syncBase.get(`${shareId}|notes|${note.id}`)).toMatchObject({ json: null });
  });

  it('never deletes the shared pet because its row cannot be sent, and still sends other deletes', async () => {
    const note = await addNote({ petId: noodle.id, at: ts, text: 'Shed soon' });
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    await updatePet(noodle.id, { description: 'x'.repeat(MAX_ROW_BYTES) }); // too big for the server
    await db.notes.delete(note.id);
    expect(await pendingSignature()).not.toContain('|pets|');
    expect(await syncShare(shareId)).toBe('synced');
    expect(lastSync().changes).toEqual([{ table: 'notes', id: note.id, row: null }]);
    expect(server.row(shareId, 'pets', noodle.id)).toMatchObject({ name: 'Noodle' });
  });

  it('notifies about new entries only, one each up to 3, with this phone’s device when notifications are on', async () => {
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    expect(lastSync().pushDeviceId).toBeNull();
    expect(lastSync()).not.toHaveProperty('notices'); // the pet itself is no news
    await updateSettings({ pushEnabled: true, pushDeviceId: DEVICE });
    await logFeeding({ petId: noodle.id, at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
    await updatePet(noodle.id, { morph: 'Amel' }); // an edit: no notice
    await syncShare(shareId);
    expect(lastSync()).toMatchObject({ pushDeviceId: DEVICE, notices: [{ title: 'Dad fed Noodle', body: '1 Pinky mouse · Ate it' }] });
    for (let i = 0; i < 4; i++) await logPoop({ petId: noodle.id, at: ts, kind: 'normal' });
    await syncShare(shareId);
    expect(lastSync().notices).toEqual([{ title: 'Dad logged 4 things for Noodle', body: '' }]);
    await syncShare(shareId);
    expect(lastSync()).not.toHaveProperty('notices');
  });

  it('an Undo after a synced delete sends the entry again, without a notification', async () => {
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    const poop = await logPoop({ petId: noodle.id, at: ts, kind: 'normal' });
    await syncShare(shareId);
    expect(lastSync().notices).toEqual([{ title: 'Dad logged a poop for Noodle', body: 'Normal' }]);
    const undo = await deletePoop(poop.id);
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'poops', id: poop.id, row: null }]);
    await undo(); // Plan 5's Undo puts the same row back
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'poops', id: poop.id, row: expect.objectContaining({ kind: 'normal' }) }]);
    expect(lastSync()).not.toHaveProperty('notices'); // a restore, not a new log
    expect(server.row(shareId, 'poops', poop.id)).toMatchObject({ id: poop.id });
  });

  it('never sends rows the server would refuse', async () => {
    await db.notes.add({ id: 'old id from a backup', petId: noodle.id, at: ts, text: 'x', createdAt: ts, updatedAt: ts });
    await db.notes.add({ id: 'huge', petId: noodle.id, at: ts, text: 'x'.repeat(20_000), createdAt: ts, updatedAt: ts });
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    expect(lastSync().changes.map((c) => c.id)).toEqual([noodle.id]);
  });

  it('never sends or announces a row this phone itself would refuse, in any round', async () => {
    await updateSettings({ pushEnabled: true, pushDeviceId: DEVICE });
    await db.feedings.add({ id: 'bad-meal', petId: noodle.id, at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'bogus', createdAt: ts, updatedAt: ts } as never);
    const { shareId } = await shareAsOwner();
    expect(await syncShare(shareId)).toBe('synced');
    expect(await syncShare(shareId)).toBe('synced');
    for (const call of server.routeCalls('sync')) {
      const body = call.body as { changes: { id: string }[]; notices?: unknown[] };
      expect(body.changes.map((c) => c.id)).not.toContain('bad-meal');
      expect(body.notices).toBeUndefined();
    }
    expect(server.notices).toEqual([]);
    expect(await pendingSignature()).toBe('');
  });

  it('splits more than 500 changes over several requests and applies the last answer', async () => {
    await db.poops.bulkAdd(Array.from({ length: MAX_BATCH_CHANGES + 20 }, (_, i) => ({ id: `p${i}`, petId: noodle.id, at: ts, kind: 'normal' as const, createdAt: ts, updatedAt: ts })));
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    const syncs = server.routeCalls('sync').map((c) => (c.body as { changes: unknown[] }).changes.length);
    expect(syncs).toEqual([500, 21]);
    expect(await db.syncBase.count()).toBe(521);
    expect(await db.shares.get(shareId)).toMatchObject({ lastSeq: 521 });
    expect(await pendingSignature()).toBe('');
  });

  it('batches by size too', () => {
    const big = (id: string) => ({ table: 'notes', id, row: { id, text: 'x'.repeat(10_000) } });
    const parts = batches(Array.from({ length: 300 }, (_, i) => big(`n${i}`)));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.flat()).toHaveLength(300);
    expect(batches([])).toEqual([[]]);
  });

  it('keeps a request small enough for a slow uplink (512 KB)', () => {
    expect(MAX_BATCH_BYTES).toBe(512 * 1024);
    const big = (id: string) => ({ table: 'notes', id, row: { id, text: 'x'.repeat(10_000) } });
    const parts = batches(Array.from({ length: 60 }, (_, i) => big(`n${i}`))); // about 600 KB
    expect(parts).toHaveLength(2);
    for (const part of parts) expect(new TextEncoder().encode(JSON.stringify(part)).length).toBeLessThanOrEqual(MAX_BATCH_BYTES);
  });
});

describe('receiving', () => {
  async function withAlex() {
    const owner = await shareAsOwner();
    await syncShare(owner.shareId);
    const alex = server.addMember(owner.shareId, 'Alex');
    return { ...owner, alex };
  }

  it('writes a new entry from another phone and remembers who logged it', async () => {
    const { shareId, alex } = await withAlex();
    const poop = { id: 'alex-poop', petId: noodle.id, at: ts, kind: 'runny', notes: null, createdAt: ts, updatedAt: ts };
    server.remoteSync(shareId, alex.memberId, [{ table: 'poops', id: poop.id, row: poop }]);
    expect(await syncShare(shareId)).toBe('synced');
    expect(await db.poops.get(poop.id)).toEqual({ id: 'alex-poop', petId: noodle.id, at: ts, kind: 'runny', createdAt: ts, updatedAt: ts });
    expect(await db.syncBase.get(`${shareId}|poops|alex-poop`)).toMatchObject({ createdBy: alex.memberId });
    expect((await db.shares.get(shareId))!.names).toEqual({ [(await db.shares.get(shareId))!.memberId]: 'Dad', [alex.memberId]: 'Alex' });
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([]); // what came in is not sent back
  });

  it('keeps this phone’s pet photo and vet photos, and removes photos of a visit deleted elsewhere', async () => {
    const mine = await photo();
    await updatePet(noodle.id, { photoId: mine });
    const visitPhoto = await photo();
    const visit = await createVetVisit({ petId: noodle.id, date: '2026-12-01', photoIds: [visitPhoto] });
    const { shareId, alex } = await withAlex();
    const remotePet = { ...(server.row(shareId, 'pets', noodle.id) as object), name: 'Noodle the Great', photoId: 'their-photo' };
    server.remoteSync(shareId, alex.memberId, [
      { table: 'pets', id: noodle.id, row: remotePet },
      { table: 'vetVisits', id: visit.id, row: { ...(server.row(shareId, 'vetVisits', visit.id) as object), clinic: 'New Vets' } },
    ]);
    await syncShare(shareId);
    expect(await db.pets.get(noodle.id)).toMatchObject({ name: 'Noodle the Great', photoId: mine });
    expect(await db.vetVisits.get(visit.id)).toMatchObject({ clinic: 'New Vets', photoIds: [visitPhoto] });
    server.remoteSync(shareId, alex.memberId, [{ table: 'vetVisits', id: visit.id, row: null }]);
    await syncShare(shareId);
    expect(await db.vetVisits.get(visit.id)).toBeUndefined();
    expect(await db.photos.get(visitPhoto)).toBeUndefined();
    expect(await db.photos.get(mine)).toBeDefined();
  });

  it('skips invalid rows, rows of other pets and a delete of the pet itself', async () => {
    const ziggy = await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    const ziggyPoop = await logPoop({ petId: ziggy.id, at: ts, kind: 'normal' });
    const { shareId, alex } = await withAlex();
    server.remoteSync(shareId, alex.memberId, [
      { table: 'poops', id: 'bad', row: { id: 'bad', petId: noodle.id, at: 'yesterday', kind: 'normal', createdAt: ts, updatedAt: ts } },
      { table: 'poops', id: 'other-pet', row: { id: 'other-pet', petId: ziggy.id, at: ts, kind: 'normal', createdAt: ts, updatedAt: ts } },
      { table: 'poops', id: ziggyPoop.id, row: null },
      { table: 'pets', id: ziggy.id, row: { ...ziggy, name: 'Hacked' } },
      { table: 'pets', id: noodle.id, row: null },
    ]);
    expect(await syncShare(shareId)).toBe('synced');
    expect(await db.poops.get('bad')).toBeUndefined();
    expect(await db.poops.get('other-pet')).toBeUndefined();
    expect(await db.poops.get(ziggyPoop.id)).toBeDefined();
    expect((await db.pets.get(ziggy.id))!.name).toBe('Ziggy');
    expect(await db.pets.get(noodle.id)).toBeDefined();
  });

  it('accepts care completions only for this pet’s tasks', async () => {
    const own = await createCareTask({ petId: noodle.id, name: 'Mist', intervalDays: 2 });
    const all = await createCareTask({ name: 'Fresh water', intervalDays: 1 });
    const { shareId, alex } = await withAlex();
    const done = (id: string, taskId: string) => ({ table: 'careCompletions', id, row: { id, taskId, at: ts, createdAt: ts, updatedAt: ts } });
    server.remoteSync(shareId, alex.memberId, [done('c1', own.id), done('c2', all.id)]);
    await syncShare(shareId);
    expect(await db.careCompletions.get('c1')).toBeDefined();
    expect(await db.careCompletions.get('c2')).toBeUndefined();
  });

  it('does not overwrite a row that changed on this phone during the round; it is sent next round', async () => {
    const note = await addNote({ petId: noodle.id, at: ts, text: 'mine' });
    const { shareId, alex } = await withAlex();
    server.remoteSync(shareId, alex.memberId, [{ table: 'notes', id: note.id, row: { ...(server.row(shareId, 'notes', note.id) as object), text: 'theirs' } }]);
    server.hooks.beforeSyncAnswer = async () => {
      server.hooks.beforeSyncAnswer = undefined;
      await updateNote(note.id, { text: 'mine, edited meanwhile' });
    };
    await syncShare(shareId);
    expect((await db.notes.get(note.id))!.text).toBe('mine, edited meanwhile');
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'notes', id: note.id, row: expect.objectContaining({ text: 'mine, edited meanwhile' }) }]);
    expect(server.row(shareId, 'notes', note.id)).toMatchObject({ text: 'mine, edited meanwhile' });
  });

  it('keeps a care completion whose task was edited after it', async () => {
    const { shareId, alex } = await withAlex();
    const task = { id: 'task1', petId: noodle.id, name: 'Mist', intervalDays: 2, createdAt: ts, updatedAt: ts };
    server.remoteSync(shareId, alex.memberId, [{ table: 'careTasks', id: 'task1', row: task }]);
    server.remoteSync(shareId, alex.memberId, [{ table: 'careCompletions', id: 'c1', row: { id: 'c1', taskId: 'task1', at: ts, createdAt: ts, updatedAt: ts } }]);
    server.remoteSync(shareId, alex.memberId, [{ table: 'careTasks', id: 'task1', row: { ...task, name: 'Mist well' } }]);
    await syncShare(shareId);
    expect(await db.careTasks.get('task1')).toMatchObject({ name: 'Mist well' });
    expect(await db.careCompletions.get('c1')).toBeDefined();
  });

  it('follows more: true until it has everything', async () => {
    server = mockShareServer({ pageSize: 2 });
    const { shareId, alex } = await withAlex();
    server.remoteSync(shareId, alex.memberId, ['a', 'b', 'c'].map((id) => ({ table: 'notes', id, row: { id, petId: noodle.id, at: ts, text: id, createdAt: ts, updatedAt: ts } })));
    await syncShare(shareId);
    expect(await db.notes.count()).toBe(3);
    expect(await db.shares.get(shareId)).toMatchObject({ lastSeq: 4 });
  });
});

describe('stopping and failures', () => {
  it('a 404 means the share was stopped: the pet stays, the share is marked for the note', async () => {
    const created = server.createRemoteShare('Dad', 'Noodle');
    const alex = server.addMember(created.shareId, 'Alex');
    await db.shares.add({
      id: created.shareId, petId: noodle.id, memberId: alex.memberId, token: alex.token, role: 'member', myName: 'Alex', lastSeq: 0,
      members: [{ id: created.memberId, name: 'Dad', role: 'owner' }, { id: alex.memberId, name: 'Alex', role: 'member' }], names: {},
    });
    await syncShare(created.shareId);
    expect(await db.syncBase.count()).toBe(1);
    server.shares.delete(created.shareId); // Dad stopped sharing
    expect(await syncShare(created.shareId)).toBe('stopped');
    expect(await db.shares.get(created.shareId)).toMatchObject({ stoppedAt: expect.any(String), stoppedBy: 'Dad' });
    expect(await db.syncBase.count()).toBe(0);
    expect(await db.pets.get(noodle.id)).toBeDefined();
    expect(await pendingSignature()).toBeNull(); // nothing is shared any more
    expect(await syncShare(created.shareId)).toBe('gone');
  });

  it('a 404 that is not the server\'s "share not found" is a normal failure: nothing is marked stopped, the next round works', async () => {
    const { shareId } = await shareAsOwner();
    server.fail.sync = 404; // e.g. a proxy misroute or an older server: {"error":"forced"}
    expect(await syncShare(shareId)).toBe('failed');
    expect(await db.shares.get(shareId)).toMatchObject({ error: expect.any(String) });
    expect((await db.shares.get(shareId))!.stoppedAt).toBeUndefined();
    expect(await db.syncBase.count()).toBe(0);
    server.fail.sync = undefined;
    expect(await syncShare(shareId)).toBe('synced');
    expect((await db.shares.get(shareId))!.error).toBeUndefined();
  });

  it('leaving does not count a foreign 404 as done, but the server\'s "share not found" is', async () => {
    const { shareId } = await shareAsOwner();
    const share = (await db.shares.get(shareId))!;
    server.fail.stop = 404;
    await expect(stopOrLeave(share)).rejects.toMatchObject({ status: 404 });
    expect(await db.shares.get(shareId)).toBeDefined();
    server.fail.stop = undefined;
    server.shares.delete(shareId); // already gone: the server says "share not found"
    await stopOrLeave(share);
    expect(await db.shares.get(shareId)).toBeUndefined();
  });

  it('leaves the share when the pet is gone from this phone, never sending the deletes', async () => {
    await logPoop({ petId: noodle.id, at: ts, kind: 'normal' });
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    await deletePet(noodle.id);
    expect(await syncShare(shareId)).toBe('left');
    expect(server.routeCalls('stop')).toHaveLength(1); // the owner leaving stops the share
    expect(server.shares.has(shareId)).toBe(false);
    expect(await db.shares.count()).toBe(0);
  });

  it('keeps everything when offline, records why, and catches up later', async () => {
    const { shareId } = await shareAsOwner();
    server.fail.sync = 0;
    expect(await syncShare(shareId)).toBe('failed');
    expect(await db.shares.get(shareId)).toMatchObject({ lastSeq: 0, error: expect.stringContaining("Couldn't reach") });
    server.fail.sync = undefined;
    expect(await syncShare(shareId)).toBe('synced');
    expect((await db.shares.get(shareId))!.error).toBeUndefined();
  });

  it('runs one round at a time, and joins waiting calls', async () => {
    const { shareId } = await shareAsOwner();
    let running = 0;
    let most = 0;
    server.hooks.beforeSyncAnswer = async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
    };
    await Promise.all([syncAllShares(), syncAllShares(), syncAllShares(), syncShare(shareId)]);
    expect(most).toBe(1);
    expect(server.routeCalls('sync').length).toBeLessThanOrEqual(3);
  });
});

describe('genes and an older app (Plan 8)', () => {
  const genes = [{ name: 'Hypo', level: 'visual' as const }];

  /** Noodle with genes, shared and sent; `olderPhone` then saves the pet the way an app without genes does. */
  async function sharedWithOlderPhone() {
    await updatePet(noodle.id, { genes, dam: { name: 'June', genes } });
    const { shareId } = await shareAsOwner();
    const alex = server.addMember(shareId, 'Alex', 'member', DEVICE);
    await syncShare(shareId);
    const olderPhone = (patch: object) => {
      const { genes: _genes, ...old } = server.row(shareId, 'pets', noodle.id) as Record<string, unknown>;
      server.remoteSync(shareId, alex.memberId, [{ table: 'pets', id: noodle.id, row: { ...old, ...patch } }]);
    };
    return { shareId, olderPhone };
  }

  const syncs = () => server.routeCalls('sync').length;

  it('sends kept genes back in the same sync, so a later edit on the older phone isn’t overwritten', async () => {
    const { shareId, olderPhone } = await sharedWithOlderPhone();
    olderPhone({});
    const before = syncs();
    expect(await syncShare(shareId)).toBe('synced');
    expect(syncs() - before).toBe(2); // one extra request
    expect(server.row(shareId, 'pets', noodle.id)).toMatchObject({ genes });
    expect(lastSync().changes).toEqual([{ table: 'pets', id: noodle.id, row: expect.objectContaining({ genes }) }]);
    expect(lastSync()).not.toHaveProperty('notices');
    expect(await pendingSignature()).toBe('');

    olderPhone({ name: 'Noods' });
    expect(await syncShare(shareId)).toBe('synced');
    expect(await db.pets.get(noodle.id)).toMatchObject({ name: 'Noods', genes, dam: { name: 'June', genes } });
    expect(server.row(shareId, 'pets', noodle.id)).toMatchObject({ name: 'Noods', genes });
    expect(await pendingSignature()).toBe('');

    const quiet = syncs();
    expect(await syncShare(shareId)).toBe('synced');
    expect(syncs() - quiet).toBe(1);
    expect(lastSync().changes).toEqual([]);
  });

  it.each([
    ['a dam without a genes key', { dam: { name: 'June' } }, { name: 'June', genes }],
    ['no dam at all', { dam: undefined }, { genes }],
  ])('keeps the dam’s genes and sends them back when the older phone’s row has %s', async (_case, patch, kept) => {
    const { shareId, olderPhone } = await sharedWithOlderPhone();
    olderPhone(patch);
    const before = syncs();
    expect(await syncShare(shareId)).toBe('synced');
    expect(syncs() - before).toBe(2);
    expect((await db.pets.get(noodle.id))!.dam).toEqual(kept);
    expect(lastSync().changes).toEqual([{ table: 'pets', id: noodle.id, row: expect.objectContaining({ dam: kept }) }]);
    expect(server.row(shareId, 'pets', noodle.id)).toMatchObject({ dam: kept });
    expect(await pendingSignature()).toBe('');
  });

  it('leaves the pet waiting when the extra request fails, with the first part applied', async () => {
    const { shareId, olderPhone } = await sharedWithOlderPhone();
    olderPhone({ name: 'Noods' });
    server.hooks.beforeSyncAnswer = async () => {
      server.hooks.beforeSyncAnswer = undefined;
      server.fail.sync = 0; // the next request has no network
    };
    expect(await syncShare(shareId)).toBe('synced');
    expect(await db.pets.get(noodle.id)).toMatchObject({ name: 'Noods', genes });
    expect(await db.shares.get(shareId)).toMatchObject({ lastSeq: server.shares.get(shareId)!.seq, error: expect.any(String) });
    expect(await pendingSignature()).not.toBe('');

    server.fail.sync = undefined;
    expect(await syncShare(shareId)).toBe('synced');
    expect(server.row(shareId, 'pets', noodle.id)).toMatchObject({ name: 'Noods', genes });
    expect(await pendingSignature()).toBe('');
  });

  it('the extra request leaves a new entry for the next sync, which notifies', async () => {
    const { shareId, olderPhone } = await sharedWithOlderPhone();
    olderPhone({});
    server.hooks.beforeSyncAnswer = async () => {
      server.hooks.beforeSyncAnswer = undefined;
      await logPoop({ petId: noodle.id, at: ts, kind: 'normal' });
    };
    await syncShare(shareId);
    expect(lastSync().changes.map((c) => c.table)).toEqual(['pets']);
    await syncShare(shareId);
    expect(lastSync().changes.map((c) => c.table)).toEqual(['poops']);
    expect(lastSync().notices).toHaveLength(1);
  });
});

describe('reading a share again from the start (Plan 8 upgrade)', () => {
  it('keeps and sends an unsent edit and an unsent delete, without notices', async () => {
    const edited = await addNote({ petId: noodle.id, at: ts, text: 'Shed soon' });
    const doomed = await addNote({ petId: noodle.id, at: ts, text: 'Oops' });
    const { shareId } = await shareAsOwner();
    server.addMember(shareId, 'Alex', 'member', DEVICE);
    await syncShare(shareId);
    await updateNote(edited.id, { text: 'Shed done' });
    await db.notes.delete(doomed.id);
    await db.shares.update(shareId, { lastSeq: 0 });

    expect(await syncShare(shareId)).toBe('synced');
    expect(lastSync().since).toBe(0);
    expect(lastSync().changes).toEqual([
      { table: 'notes', id: edited.id, row: expect.objectContaining({ text: 'Shed done' }) },
      { table: 'notes', id: doomed.id, row: null },
    ]);
    expect(lastSync()).not.toHaveProperty('notices');
    expect((await db.notes.toArray()).map((n) => n.text)).toEqual(['Shed done']);
    expect(await pendingSignature()).toBe('');
  });
});
