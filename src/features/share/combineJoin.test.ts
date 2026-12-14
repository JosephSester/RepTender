import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { logPoop } from '../../db/poops';
import { addNote } from '../../db/notes';
import { savePhoto } from '../../db/photos';
import { createVetVisit } from '../../db/vetVisits';
import { completeCareTask, createCareTask } from '../../db/care';
import { pendingSignature } from '../../db/shares';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { completeJoin, findSharedPet } from './joinActions';
import { startSharing } from './shareActions';
import { shareWorkIdle, syncShare } from './syncEngine';

const at = (d: number, h: number) => new Date(2026, 11, d, h, 0).toISOString();
let server: ShareServer;

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob); // fake-indexeddb only keeps real Blobs
  await resetDb();
  server = mockShareServer();
});

afterEach(async () => {
  await shareWorkIdle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const photo = () => savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 1, height: 1 });
type Snapshot = Record<string, unknown[]>;

/** Everything in this phone's database, so one test can be two phones in turn. */
async function snapshot(): Promise<Snapshot> {
  return Object.fromEntries(await Promise.all(db.tables.map(async (t) => [t.name, await t.toArray()])));
}

async function load(snap: Snapshot): Promise<void> {
  await resetDb();
  for (const t of db.tables) {
    await t.clear(); // a fresh database is seeded (food items): the snapshot has its own copy
    const rows = snap[t.name];
    if (rows && rows.length > 0) await t.bulkAdd(rows as never[]);
  }
}

const lastSync = () => server.routeCalls('sync').at(-1)!.body as { changes: { table: string; id: string; row: unknown }[]; notices?: unknown[] };

/** Dad's phone: Noodle with a meal, a poop, a note and a Mist task done once; shared, with an invite code. */
async function dadPhone() {
  const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7, morph: 'Amel' });
  await logFeeding({ petId: noodle.id, at: at(1, 18), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await logPoop({ petId: noodle.id, at: at(2, 8), kind: 'normal' });
  await addNote({ petId: noodle.id, at: at(3, 9), text: 'Dad: shed soon' });
  const mist = await createCareTask({ petId: noodle.id, name: 'Mist', intervalDays: 2 });
  await completeCareTask(mist.id, at(3, 20));
  const invite = await startSharing(noodle.id, 'Dad');
  return { noodle, code: invite.code };
}

/** Alex's phone: their own "Noodle" profile with its photo, a vet visit with a photo, and their own history. */
async function alexPhone() {
  const petPhoto = await photo();
  const noods = await createPet({ name: 'Noods', species: 'Corn Snake', feedingIntervalDays: 10, photoId: petPhoto });
  const dupMeal = await logFeeding({ petId: noods.id, at: at(1, 20), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  const ownPoop = await logPoop({ petId: noods.id, at: at(2, 9), kind: 'runny' });
  const ownNote = await addNote({ petId: noods.id, at: at(4, 9), text: 'Alex: ate well' });
  const visitPhoto = await photo();
  const visit = await createVetVisit({ petId: noods.id, date: '2026-12-05', clinic: 'Exotic Vets', photoIds: [visitPhoto] });
  const mist = await createCareTask({ petId: noods.id, name: 'mist', intervalDays: 3 });
  await completeCareTask(mist.id, at(3, 7)); // same task and day as Dad's: kept once
  const ownDone = await completeCareTask(mist.id, at(4, 7));
  return { noods, petPhoto, dupMeal, ownPoop, ownNote, visit, visitPhoto, mist, ownDone };
}

describe('Combine both', () => {
  it('keeps both histories without duplicates, uses the sharer’s details and this phone’s photos', async () => {
    const dad = await dadPhone();
    await resetDb(); // Alex's phone
    const alex = await alexPhone();
    const pending = await findSharedPet(dad.code, 'Alex');
    expect(await completeJoin(pending, alex.noods.id, 'combine')).toBe(dad.noodle.id);

    expect(await db.pets.get(alex.noods.id)).toBeUndefined();
    expect(await db.pets.get(dad.noodle.id)).toMatchObject({ name: 'Noodle', morph: 'Amel', feedingIntervalDays: 7, photoId: alex.petPhoto });
    expect(await db.feedings.count()).toBe(1); // Alex's same-day pinky was a duplicate
    expect(await db.feedings.get(alex.dupMeal.id)).toBeUndefined();
    expect((await db.poops.toArray()).map((p) => p.kind).sort()).toEqual(['normal', 'runny']);
    expect((await db.notes.toArray()).map((n) => n.text).sort()).toEqual(['Alex: ate well', 'Dad: shed soon']);
    expect(await db.vetVisits.get(alex.visit.id)).toMatchObject({ petId: dad.noodle.id, photoIds: [alex.visitPhoto] });
    expect(await db.photos.count()).toBe(2);
    const tasks = await db.careTasks.toArray();
    expect(tasks.map((t) => t.name)).toEqual(['Mist']); // Alex's "mist" is Dad's task
    expect((await db.careCompletions.toArray()).map((c) => [c.taskId, c.at]).sort()).toEqual([
      [tasks[0]!.id, at(3, 20)],
      [tasks[0]!.id, at(4, 7)],
    ]);
    // Every kept row waits to be sent, with a tombstone base: never a "new" entry.
    for (const [table, id] of [['poops', alex.ownPoop.id], ['notes', alex.ownNote.id], ['vetVisits', alex.visit.id], ['careCompletions', alex.ownDone.id]]) {
      expect(await db.syncBase.get(`${pending.shareId}|${table}|${id}`)).toMatchObject({ json: null });
    }
  });

  it('the next round sends the kept rows with no notification, and the sharer’s phone ends up with both histories', async () => {
    const dad = await dadPhone();
    const dadSnapshot = await snapshot();
    await resetDb(); // Alex's phone
    const alex = await alexPhone();
    const ts = at(4, 10);
    await db.notes.add({ id: 'odd id', petId: alex.noods.id, at: ts, text: 'from an old backup', createdAt: ts, updatedAt: ts });
    const pending = await findSharedPet(dad.code, 'Alex');
    await completeJoin(pending, alex.noods.id, 'combine');
    expect(await pendingSignature()).not.toBe('');

    expect(await syncShare(pending.shareId)).toBe('synced');
    expect(lastSync().changes.map((c) => `${c.table}:${c.id}`).sort()).toEqual(
      [`careCompletions:${alex.ownDone.id}`, `notes:${alex.ownNote.id}`, `poops:${alex.ownPoop.id}`, `vetVisits:${alex.visit.id}`].sort(),
    );
    expect(lastSync()).not.toHaveProperty('notices');
    expect(server.notices.filter((n) => n.from === pending.memberId)).toEqual([]);
    expect(server.row(pending.shareId, 'vetVisits', alex.visit.id)).not.toHaveProperty('photoIds');
    expect(await pendingSignature()).toBe('');
    expect(await db.notes.get('odd id')).toMatchObject({ petId: dad.noodle.id }); // the server would refuse its id: stays here

    // Dad's phone catches up: both histories, Alex's entries marked as Alex's.
    await load(dadSnapshot);
    expect(await syncShare(pending.shareId)).toBe('synced');
    expect((await db.poops.toArray()).map((p) => p.kind).sort()).toEqual(['normal', 'runny']);
    expect((await db.notes.toArray()).map((n) => n.text).sort()).toEqual(['Alex: ate well', 'Dad: shed soon']);
    expect(await db.vetVisits.get(alex.visit.id)).toMatchObject({ clinic: 'Exotic Vets', photoIds: [] });
    expect(await db.careCompletions.count()).toBe(2);
    expect(await db.feedings.count()).toBe(1);
    expect(await db.pets.get(dad.noodle.id)).toMatchObject({ name: 'Noodle', feedingIntervalDays: 7 });
    for (const [table, id] of [['poops', alex.ownPoop.id], ['notes', alex.ownNote.id]]) {
      expect(await db.syncBase.get(`${pending.shareId}|${table}|${id}`)).toMatchObject({ createdBy: pending.memberId });
    }
  });

  it('Use the sharer’s only still replaces', async () => {
    const dad = await dadPhone();
    await resetDb(); // Alex's phone
    const alex = await alexPhone();
    const pending = await findSharedPet(dad.code, 'Alex');
    await completeJoin(pending, alex.noods.id, 'replace');
    expect((await db.notes.toArray()).map((n) => n.text)).toEqual(['Dad: shed soon']);
    expect(await db.vetVisits.count()).toBe(0);
    expect(await db.photos.count()).toBe(1); // the pet photo only
  });
});
