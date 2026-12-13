import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetDb } from './db';
import { createPet, deletePet, getPet } from './pets';
import { deletePoop, logPoop } from './poops';
import { deleteShed, logShed } from './sheds';
import { deleteMeasurement, logMeasurement } from './measurements';
import { deleteHabitatReading, logHabitatReading } from './habitat';
import { addNote, deleteNote } from './notes';
import { createVetVisit, deleteVetVisit } from './vetVisits';
import { deleteFeeding, logFeeding } from './feedings';
import { savePhoto } from './photos';
import { nothingToRestore, type EntryTable, type Restore } from './restore';
import { pushBackOverride } from '../domain/feeding';
import type { Pet, Photo } from '../domain/types';

const at = (d: number, h = 18, m = 0) => new Date(2026, 10, d, h, m).toISOString();
let pet: Pet;
const readText = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsText(b);
  });

afterEach(() => vi.restoreAllMocks());

beforeEach(async () => {
  await resetDb();
  pet = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
});

async function roundTrip<T extends { id: string }>(table: EntryTable<T>, row: T, remove: (id: string) => Promise<Restore>) {
  const restore = await remove(row.id);
  expect(await table.get(row.id)).toBeUndefined();
  await restore();
  expect(await table.get(row.id)).toEqual(row);
}

describe('deleting an entry returns a restore (spec Part 1 §1.2)', () => {
  it('puts back a poop, shed, measurement, habitat reading and note exactly as they were', async () => {
    const petId = pet.id;
    await roundTrip(db.poops, await logPoop({ petId, at: at(6, 8), kind: 'runny', notes: 'a bit runny' }), deletePoop);
    await roundTrip(
      db.sheds,
      await logShed({ petId, date: '2026-11-04', quality: 'partial', inBlueDate: '2026-10-28', notes: 'tail tip' }),
      deleteShed,
    );
    await roundTrip(db.measurements, await logMeasurement({ petId, date: '2026-11-01', weightG: 42, lengthMm: 457.2 }), deleteMeasurement);
    await roundTrip(db.habitatReadings, await logHabitatReading({ petId, at: at(8, 8, 15), warmC: 31, humidityPct: 52 }), deleteHabitatReading);
    await roundTrip(db.notes, await addNote({ petId, at: at(7, 9), text: 'Hid all day' }), deleteNote);
  });

  it('a restore does nothing once the pet is deleted', async () => {
    const poop = await logPoop({ petId: pet.id, at: at(6, 8), kind: 'normal' });
    const restore = await deletePoop(poop.id);
    await deletePet(pet.id);
    await restore();
    expect(await db.poops.count()).toBe(0);
  });

  it('deleting an entry that is already gone returns nothingToRestore', async () => {
    expect(await deletePoop('missing')).toBe(nothingToRestore);
    expect(await deleteNote('missing')).toBe(nothingToRestore);
    expect(await deleteFeeding('missing')).toBe(nothingToRestore);
    expect(await deleteVetVisit('missing')).toBe(nothingToRestore);
  });

  it('restoring a feeding brings back its regurgitation and the push-back it set', async () => {
    const meal = await logFeeding({
      petId: pet.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
      regurgitated: { foundAt: at(4, 7, 30), pushBackDays: 10 },
    });
    const override = pushBackOverride(new Date(at(4, 7, 30)), pet, 10);
    const [regurgitation] = await db.regurgitations.toArray();
    expect((await getPet(pet.id))!.nextFeedingOverride).toBe(override);

    const restore = await deleteFeeding(meal.id);
    expect(await db.feedings.count()).toBe(0);
    expect(await db.regurgitations.count()).toBe(0);
    expect((await getPet(pet.id))!.nextFeedingOverride).toBeUndefined();

    await restore();
    expect(await db.feedings.get(meal.id)).toEqual(meal);
    expect(await db.regurgitations.toArray()).toEqual([regurgitation]);
    expect((await getPet(pet.id))!.nextFeedingOverride).toBe(override);
  });

  it('restoring a feeding leaves an override the delete did not clear alone', async () => {
    const older = await logFeeding({
      petId: pet.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
      regurgitated: { foundAt: at(4, 7, 30), pushBackDays: 10 },
    });
    await logFeeding({
      petId: pet.id, at: at(8), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
      regurgitated: { foundAt: at(9, 7, 30), pushBackDays: 14 },
    });
    const latest = pushBackOverride(new Date(at(9, 7, 30)), pet, 14);
    const restore = await deleteFeeding(older.id);
    expect((await getPet(pet.id))!.nextFeedingOverride).toBe(latest);
    await restore();
    expect((await getPet(pet.id))!.nextFeedingOverride).toBe(latest);
    expect(await db.feedings.count()).toBe(2);
    expect(await db.regurgitations.count()).toBe(2);
  });

  it('restoring a feeding does not overwrite a newer push-back', async () => {
    const meal = await logFeeding({
      petId: pet.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
      regurgitated: { foundAt: at(4, 7, 30), pushBackDays: 10 },
    });
    const restore = await deleteFeeding(meal.id);
    const newer = pushBackOverride(new Date(at(9, 7, 30)), pet, 14);
    await db.pets.update(pet.id, { nextFeedingOverride: newer });
    await restore();
    expect(await db.feedings.get(meal.id)).toEqual(meal);
    expect((await getPet(pet.id))!.nextFeedingOverride).toBe(newer);
  });

  it('a feeding restore does nothing once the pet is deleted', async () => {
    const meal = await logFeeding({
      petId: pet.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
      regurgitated: { foundAt: at(4), pushBackDays: null },
    });
    const restore = await deleteFeeding(meal.id);
    await deletePet(pet.id);
    await restore();
    expect(await db.feedings.count()).toBe(0);
    expect(await db.regurgitations.count()).toBe(0);
  });

  it('restoring a vet visit brings back its photos', async () => {
    const photoId = await savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 4, height: 3 });
    const photo = await db.photos.get(photoId);
    const visit = await createVetVisit({ petId: pet.id, date: '2026-06-14', reason: 'Wellness exam', photoIds: [photoId] });
    const restore = await deleteVetVisit(visit.id);
    expect(await db.vetVisits.count()).toBe(0);
    expect(await db.photos.count()).toBe(0);
    await restore();
    expect(await db.vetVisits.get(visit.id)).toEqual(visit);
    expect(await db.photos.get(photoId)).toEqual(photo);
  });

  it('restores vet photos from in-memory copies of their blobs', async () => {
    // fake-indexeddb turns stored Blobs into plain objects, so hand back real ones from the read.
    const photoId = await savePhoto({ blob: new Blob(['x']), thumbBlob: new Blob(['y']), width: 4, height: 3 });
    const stored = (await db.photos.get(photoId))!;
    const full = new Blob(['full-size'], { type: 'image/jpeg' });
    const thumb = new Blob(['thumb'], { type: 'image/jpeg' });
    const visit = await createVetVisit({ petId: pet.id, date: '2026-06-14', photoIds: [photoId] });
    vi.spyOn(db.photos, 'bulkGet').mockResolvedValueOnce([{ ...stored, blob: full, thumbBlob: thumb }]);
    const restore = await deleteVetVisit(visit.id);
    const put = vi.spyOn(db.photos, 'bulkPut');
    await restore();
    const [rows] = put.mock.calls[0] as [Photo[]];
    expect(rows[0].blob).not.toBe(full);
    expect(rows[0].thumbBlob).not.toBe(thumb);
    expect(await readText(rows[0].blob)).toBe('full-size');
    expect(await readText(rows[0].thumbBlob)).toBe('thumb');
    expect(rows[0].blob.type).toBe('image/jpeg');
    expect(rows[0].blob.size).toBe(full.size);
  });
});
