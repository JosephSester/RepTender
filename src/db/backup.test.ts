import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { db, resetDb } from './db';
import { createPet, getPet } from './pets';
import { savePhoto, getPhoto } from './photos';
import { logFeeding } from './feedings';
import { logShed } from './sheds';
import { logMeasurement } from './measurements';
import { completeCareTask, createCareTask } from './care';
import { createVetVisit } from './vetVisits';
import { getSettings } from './settings';
import {
  BACKUP_SCHEMA_VERSION, backupFileName, buildBackup, createBackup, createBackupFile, markBackedUp, parseBackup, readAllTables,
  restoreBackup, summarizeBackup, summaryText, type BackupJson,
} from './backup';
import { BackupError, DEVICE_ONLY_TABLES, TABLE_NAMES } from './backupSchema';
import { loadSampleData } from '../dev/sampleData';

const now = new Date(2026, 10, 8, 9, 0);
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob); // fake-indexeddb only keeps real Blobs
  await resetDb();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const photo = (bytes = JPEG) =>
  savePhoto({ blob: new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), thumbBlob: new Blob([new Uint8Array([9, 9])], { type: 'image/jpeg' }), width: 4, height: 3 });

/** One record in most tables, two photos. */
async function seed() {
  const photoId = await photo();
  const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5, photoId });
  const meal = await logFeeding({ petId: noodle.id, at: new Date(2026, 10, 3, 18, 0).toISOString(), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await logShed({ petId: noodle.id, date: '2026-11-01', quality: 'complete' });
  await logMeasurement({ petId: noodle.id, date: '2026-11-01', weightG: 42 });
  const task = await createCareTask({ petId: noodle.id, name: 'Mist', intervalDays: 2 });
  await completeCareTask(task.id, new Date(2026, 10, 7, 9, 0).toISOString());
  await createVetVisit({ petId: noodle.id, date: '2026-06-14', photoIds: [await photo([1, 2, 3])] });
  return { noodle, meal, photoId };
}

const clone = (b: BackupJson): BackupJson => JSON.parse(JSON.stringify(b));

describe('export (spec §9)', () => {
  it('writes every table, with photos as base64 data URLs', async () => {
    const { photoId } = await seed();
    const backup = await createBackup(now);
    expect(backup).toMatchObject({ app: 'RepTender', schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: now.toISOString() });
    expect(Object.keys(backup.tables).sort()).toEqual([...TABLE_NAMES].sort());
    const stored = backup.tables.photos.find((p) => p.id === photoId)!;
    expect(stored.blob).toBe('data:image/jpeg;base64,/9j/4AECAw==');
    expect(stored).toMatchObject({ width: 4, height: 3 });
    expect(backup.tables.feedings).toHaveLength(1);
    expect(backup.tables.settings).toEqual([expect.objectContaining({ id: 'settings', theme: 'auto' })]);
    expect(backupFileName(now)).toBe('reptender-backup-2026-11-08.json');
  });

  it('makes a JSON file and records the backup date', async () => {
    await seed();
    const { file, skippedPhotos } = await createBackupFile(now);
    expect(skippedPhotos).toBe(0);
    expect(file.name).toBe('reptender-backup-2026-11-08.json');
    expect(file.type).toBe('application/json');
    expect(JSON.parse(await file.text())).toMatchObject({ app: 'RepTender', schemaVersion: BACKUP_SCHEMA_VERSION });
    expect((await getSettings()).lastBackupAt).toBeUndefined(); // only after the file was handed over
    await markBackedUp(now);
    expect((await getSettings()).lastBackupAt).toBe(now.toISOString());
  });

  it('leaves out orphan rows and dangling links, so its own import never fails', async () => {
    const { noodle } = await seed();
    const ts = now.toISOString();
    await db.feedings.add({ id: 'orphan', petId: 'gone', at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate', createdAt: ts, updatedAt: ts });
    await db.careCompletions.add({ id: 'orphan-done', taskId: 'gone', at: ts, createdAt: ts, updatedAt: ts });
    await db.pets.update(noodle.id, { photoId: 'missing-photo', sire: { name: 'Apollo', petId: 'deleted-pet' } });
    const backup = await createBackup(now);
    expect(backup.tables.feedings.map((f) => f.id)).not.toContain('orphan');
    expect(backup.tables.careCompletions.map((c) => c.id)).not.toContain('orphan-done');
    const pet = backup.tables.pets.find((p) => p.id === noodle.id)!;
    expect(pet.photoId).toBeUndefined();
    expect(pet.sire).toEqual({ name: 'Apollo' });
    expect(() => parseBackup(JSON.stringify(backup))).not.toThrow();
  });
});

describe('export with unreadable photos', () => {
  /** Makes reads of any stored blob of exactly this size fail, like a WebKit Blob that went missing. */
  function breakBlobsOfSize(size: number) {
    const read = NodeBlob.prototype.arrayBuffer;
    return vi.spyOn(NodeBlob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) {
      return this.size === size ? Promise.reject(new DOMException('gone', 'NotReadableError')) : read.call(this);
    });
  }

  it('skips an unreadable photo, drops the links to it, and still exports a file that imports', async () => {
    const { noodle, photoId } = await seed(); // pet photo is 7 bytes, the vet photo 3 bytes
    const vet = (await db.vetVisits.toArray())[0]!;
    breakBlobsOfSize(JPEG.length);
    const { backup, skippedPhotos } = await buildBackup(now);

    expect(skippedPhotos).toBe(1);
    expect(backup.tables.photos.map((p) => p.id)).toEqual(vet.photoIds);
    expect(backup.tables.pets.find((p) => p.id === noodle.id)!.photoId).toBeUndefined();
    expect(backup.tables.feedings).toHaveLength(1); // everything else is still in
    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.tables.photos).toHaveLength(1);

    // The database itself is untouched.
    expect((await getPet(noodle.id))!.photoId).toBe(photoId);
    expect(await getPhoto(photoId)).toBeDefined();
  });

  it('also drops the vet visit link when a vet photo is unreadable', async () => {
    const { noodle, photoId } = await seed();
    breakBlobsOfSize(3);
    const { backup, skippedPhotos } = await buildBackup(now);
    expect(skippedPhotos).toBe(1);
    expect(backup.tables.photos.map((p) => p.id)).toEqual([photoId]);
    expect(backup.tables.vetVisits[0]!.photoIds).toEqual([]);
    expect(backup.tables.pets.find((p) => p.id === noodle.id)!.photoId).toBe(photoId);
    expect(() => parseBackup(JSON.stringify(backup))).not.toThrow();
    expect((await db.vetVisits.toArray())[0]!.photoIds).toHaveLength(1); // not changed in the database
  });

  it('skips a photo row with no blob at all, and reports the count from createBackupFile', async () => {
    const { photoId } = await seed();
    await db.photos.update(photoId, { blob: undefined as unknown as Blob });
    const { file, skippedPhotos } = await createBackupFile(now);
    expect(skippedPhotos).toBe(1);
    const text = await file.text();
    expect(() => parseBackup(text)).not.toThrow();
  });

  it('labels a photo stored with a non-importable type as a JPEG', async () => {
    const photoId = await savePhoto({
      blob: new Blob([new Uint8Array([1, 2])], { type: 'image/svg+xml' }),
      thumbBlob: new Blob([new Uint8Array([3])], { type: '' }),
      width: 1, height: 1,
    });
    const { backup, skippedPhotos } = await buildBackup(now);
    expect(skippedPhotos).toBe(0);
    const stored = backup.tables.photos.find((p) => p.id === photoId)!;
    expect(stored.blob.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(stored.thumbBlob.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(() => parseBackup(JSON.stringify(backup))).not.toThrow();
  });
});

describe('import (spec §9)', () => {
  it('round-trips the whole database, photos included, replacing what was there', async () => {
    await loadSampleData(now);
    const { photoId } = await seed();
    const before = await readAllTables();
    const text = JSON.stringify(await createBackup(now));

    await resetDb();
    await createPet({ name: 'Intruder', species: 'Gecko', feedingIntervalDays: 3 });
    const parsed = parseBackup(text);
    const summary = summarizeBackup(parsed);
    expect(summary).toEqual({
      pets: 5,
      photos: 2,
      entries: before.feedings.length + before.regurgitations.length + before.sheds.length + before.poops.length +
        before.measurements.length + before.habitatReadings.length + before.careCompletions.length +
        before.vetVisits.length + before.notes.length,
    });
    await restoreBackup(parsed);

    const after = await readAllTables();
    for (const name of TABLE_NAMES) {
      if (name === 'photos' || name === 'settings') continue;
      expect(after[name], name).toEqual(before[name]);
    }
    expect((await db.pets.toArray()).map((p) => p.name)).not.toContain('Intruder');
    const restored = (await getPhoto(photoId))!;
    expect(restored).toMatchObject({ width: 4, height: 3 });
    expect(restored.blob.type).toBe('image/jpeg');
    expect([...new Uint8Array(await restored.blob.arrayBuffer())]).toEqual(JPEG);
    expect((await getSettings()).lastBackupAt).toBe(now.toISOString());
  }, 20000);

  it('migrates a schema 1 backup (Plan 1 tables only)', async () => {
    const ts = '2026-11-01T12:00:00.000Z';
    const v1 = {
      app: 'RepTender', schemaVersion: 1, exportedAt: ts,
      tables: {
        pets: [{
          id: 'p1', name: 'Noodle', species: 'Corn Snake', sex: 'female', origin: 'captive_bred', birthDateApprox: false,
          feedingIntervalDays: 5, usualQuantity: 1, usualFeedTime: '18:00', createdAt: ts, updatedAt: ts,
        }],
        feedings: [{ id: 'f1', petId: 'p1', at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate', createdAt: ts, updatedAt: ts }],
        regurgitations: [{ id: 'r1', petId: 'p1', feedingId: 'f1', at: ts, pushBackDays: 10, notes: null, createdAt: ts, updatedAt: ts }],
        photos: [],
        foodItems: [{ id: 'fi1', name: 'Pinky mouse', isCustom: false, createdAt: ts, updatedAt: ts }],
        settings: [{ id: 'settings', theme: 'dark', tempUnit: 'C', weightUnit: 'g', lengthUnit: 'cm' }],
      },
    };
    const parsed = parseBackup(JSON.stringify(v1));
    expect(summaryText(summarizeBackup(parsed))).toBe('1 pet, 2 entries, 0 photos');
    await restoreBackup(parsed);
    expect(await getPet('p1')).toMatchObject({ name: 'Noodle', habitatTargets: {} });
    expect((await db.regurgitations.get('r1'))!.notes).toBeUndefined();
    expect(await db.sheds.count()).toBe(0);
    expect(await getSettings()).toMatchObject({ theme: 'dark', tempUnit: 'C', lastBackupAt: ts });
  });

  it('words the summary', () => {
    expect(summaryText({ pets: 4, entries: 120, photos: 6 })).toBe('4 pets, 120 entries, 6 photos');
    expect(summaryText({ pets: 1, entries: 1, photos: 1 })).toBe('1 pet, 1 entry, 1 photo');
  });

  it('keeps the current data when writing the backup fails part-way', async () => {
    await seed();
    const parsed = parseBackup(JSON.stringify(await createBackup(now)));
    await resetDb();
    await createPet({ name: 'Keeper', species: 'Gecko', feedingIntervalDays: 3 });
    // Slip a duplicate key past validation: bulkAdd fails after pets and feedings were already written.
    parsed.tables.vetVisits.push({ ...parsed.tables.vetVisits[0]! });
    await expect(restoreBackup(parsed)).rejects.toThrow();
    expect((await db.pets.toArray()).map((p) => p.name)).toEqual(['Keeper']);
    expect(await db.feedings.count()).toBe(0);
  });
});

describe('invalid backups are rejected with a clear message (spec §9)', () => {
  let good: BackupJson;
  beforeEach(async () => {
    await seed();
    good = await createBackup(now);
  });

  const cases: [string, (b: BackupJson) => unknown, string][] = [
    ['another app', (b) => ({ ...b, app: 'SnakeKeeper' }), "isn't a RepTender backup"],
    ['a newer schema', (b) => ({ ...b, schemaVersion: BACKUP_SCHEMA_VERSION + 1 }), 'newer version of RepTender'],
    ['an unknown schema', (b) => ({ ...b, schemaVersion: 0 }), 'unknown schema version'],
    ['a bad export date', (b) => ({ ...b, exportedAt: 'soon' }), 'no valid export date'],
    ['a missing table', (b) => ({ ...b, tables: { ...b.tables, feedings: undefined } }), 'missing the feedings table'],
    ['a wrong type', (b) => { (b.tables.feedings[0] as unknown as Record<string, unknown>).quantity = '2'; return b; }, 'Row 1 of feedings: "quantity" is missing or not valid.'],
    ['a bad date-time', (b) => { b.tables.feedings[0]!.at = 'yesterday'; return b; }, 'Row 1 of feedings: "at" is missing or not valid.'],
    ['a bad day', (b) => { b.tables.sheds[0]!.date = '2026-02-30'; return b; }, 'Row 1 of sheds: "date" is missing or not valid.'],
    ['an unknown outcome', (b) => { (b.tables.feedings[0] as unknown as Record<string, unknown>).outcome = 'maybe'; return b; }, '"outcome" is missing or not valid.'],
    ['a dangling reference', (b) => { b.tables.feedings[0]!.petId = 'nope'; return b; }, 'Row 1 of feedings: "petId" points to a record that isn\'t in the backup.'],
    ['a dangling photo', (b) => { b.tables.vetVisits[0]!.photoIds = ['nope']; return b; }, 'Row 1 of vetVisits: "photoIds" points to a record'],
    ['bad photo data', (b) => { b.tables.photos[0]!.blob = 'data:image/jpeg;base64,@@@'; return b; }, '"blob" is missing or not valid.'],
    ['a duplicate id', (b) => { b.tables.pets.push({ ...b.tables.pets[0]! }); return b; }, 'Row 2 of pets: "id" is used twice.'],
    ['an empty measurement', (b) => { delete b.tables.measurements[0]!.weightG; return b; }, 'Row 1 of measurements needs at least one of weightG, lengthMm.'],
    ['not a list', (b) => ({ ...b, tables: { ...b.tables, notes: {} } }), 'missing the notes table'],
  ];

  it.each(cases)('rejects %s', async (_name, mutate, message) => {
    const text = JSON.stringify(mutate(clone(good)));
    expect(() => parseBackup(text)).toThrow(BackupError);
    expect(() => parseBackup(text)).toThrow(message);
    expect(await db.pets.count()).toBe(1); // nothing was touched
  });

  it('rejects files that are not JSON or not an object', () => {
    expect(() => parseBackup('{oops')).toThrow("That file isn't a RepTender backup (it isn't valid JSON).");
    expect(() => parseBackup('[1, 2]')).toThrow("That file isn't a RepTender backup.");
    expect(() => parseBackup('null')).toThrow("That file isn't a RepTender backup.");
  });
});

describe('hardening', () => {
  it('knows every Dexie table, so a new table cannot be skipped by export and wiped by restore', () => {
    expect(db.tables.map((t) => t.name).sort()).toEqual([...TABLE_NAMES, ...DEVICE_ONLY_TABLES].sort());
  });

  it('reads null inside nested objects as "not set" and stores no nulls', async () => {
    await seed();
    const b = clone(await createBackup(now));
    const pet = b.tables.pets[0]! as unknown as Record<string, unknown>;
    pet.habitatTargets = { warmMinC: 26, warmMaxC: null };
    pet.sire = { name: 'Apollo', morph: null };
    const parsed = parseBackup(JSON.stringify(b));
    await restoreBackup(parsed);
    const restored = (await db.pets.toArray())[0]!;
    expect(restored.habitatTargets).toEqual({ warmMinC: 26 });
    expect('warmMaxC' in restored.habitatTargets).toBe(false);
    expect(restored.sire).toEqual({ name: 'Apollo' });
    expect('morph' in restored.sire!).toBe(false);
  });

  it('gives a schema 1 pet habitatTargets {} when it is missing or null', async () => {
    const ts = '2026-11-01T12:00:00.000Z';
    const pet = (id: string, extra: object) => ({
      id, name: id, species: 'Corn Snake', sex: 'female', origin: 'captive_bred', birthDateApprox: false,
      feedingIntervalDays: 5, usualQuantity: 1, createdAt: ts, updatedAt: ts, ...extra,
    });
    const v1 = {
      app: 'RepTender', schemaVersion: 1, exportedAt: ts,
      tables: {
        pets: [pet('missing', {}), pet('nulled', { habitatTargets: null })],
        feedings: [], regurgitations: [], photos: [], foodItems: [],
        settings: [{ id: 'settings', theme: 'dark', tempUnit: 'C', weightUnit: 'g', lengthUnit: 'cm' }],
      },
    };
    const parsed = parseBackup(JSON.stringify(v1));
    expect(parsed.tables.pets.map((p) => p.habitatTargets)).toEqual([{}, {}]);
  });

  it('rejects a photo whose data URL is not an image', async () => {
    await seed();
    const b = clone(await createBackup(now));
    b.tables.photos[0]!.blob = 'data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=';
    const text = JSON.stringify(b);
    expect(() => parseBackup(text)).toThrow(BackupError);
    expect(() => parseBackup(text)).toThrow('"blob" is missing or not valid.');
  });

  it('exports a photo stored without an image type as an image, so its own import accepts it', async () => {
    const id = await savePhoto({ blob: new Blob([new Uint8Array([1, 2])]), thumbBlob: new Blob([new Uint8Array([3])]), width: 1, height: 1 });
    const backup = await createBackup(now);
    expect(backup.tables.photos.find((p) => p.id === id)!.blob.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(() => parseBackup(JSON.stringify(backup))).not.toThrow();
  });
});

describe('genes and parents’ photos (Plan 8)', () => {
  const hypo = [{ name: 'Hypo', level: 'visual' as const }];
  const lav = [{ name: 'Lavender', level: 'het' as const, percent: 66 }];

  async function seedGenes() {
    const sirePhoto = await photo([4, 5]);
    const damPhoto = await photo([6]);
    const noodle = await createPet({
      name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5, genes: hypo,
      sire: { name: 'Big Red', genes: lav, photoId: sirePhoto },
      dam: { name: 'June', morph: 'Anery', genes: [], photoId: damPhoto },
    });
    return { noodle, sirePhoto, damPhoto };
  }

  it('round-trips pet genes, parent genes and parent photos', async () => {
    const { noodle, sirePhoto } = await seedGenes();
    const text = JSON.stringify(await createBackup(now));
    await resetDb();
    await restoreBackup(parseBackup(text));
    expect(await getPet(noodle.id)).toEqual(noodle);
    expect([...new Uint8Array(await (await getPhoto(sirePhoto))!.blob.arrayBuffer())]).toEqual([4, 5]);
  });

  it('a missing parent photo or parent pet is dropped from the export, keeping the parent’s details', async () => {
    const { noodle, damPhoto } = await seedGenes();
    await db.photos.delete(damPhoto);
    await db.pets.update(noodle.id, { dam: { name: 'June', morph: 'Anery', genes: lav, photoId: damPhoto, petId: 'deleted-pet' } });
    const backup = await createBackup(now);
    const pet = JSON.parse(JSON.stringify(backup)).tables.pets[0];
    expect(pet.dam).toEqual({ name: 'June', morph: 'Anery', genes: lav });
    expect(() => parseBackup(JSON.stringify(backup))).not.toThrow();
  });

  it.each([
    ['a parent photo that isn’t in the file', { sire: { photoId: 'nope' } }, '"sire" points to a record'],
    ['a dam photo that isn’t in the file', { dam: { photoId: 'nope' } }, '"dam" points to a record'],
    ['an unknown level', { genes: [{ name: 'Hypo', level: 'super' }] }, '"genes" is missing or not valid.'],
    ['percent 0', { genes: [{ name: 'Hypo', level: 'het', percent: 0 }] }, '"genes" is missing or not valid.'],
    ['percent 100', { genes: [{ name: 'Hypo', level: 'het', percent: 100 }] }, '"genes" is missing or not valid.'],
    ['percent 12.5', { genes: [{ name: 'Hypo', level: 'het', percent: 12.5 }] }, '"genes" is missing or not valid.'],
    ['a blank gene name', { genes: [{ name: '  ', level: 'visual' }] }, '"genes" is missing or not valid.'],
    ['a bad parent gene', { sire: { genes: [{ name: 'Hypo', level: 'super' }] } }, '"sire" is missing or not valid.'],
  ])('import refuses %s', async (_name, patch, message) => {
    await seedGenes();
    const b = clone(await createBackup(now));
    Object.assign(b.tables.pets[0]!, patch);
    expect(() => parseBackup(JSON.stringify(b))).toThrow(message);
  });

  it('removes a null percent inside gene lists', async () => {
    await seedGenes();
    const b = clone(await createBackup(now));
    const withNull = [{ name: 'Hypo', level: 'het', percent: null }];
    Object.assign(b.tables.pets[0]!, { genes: withNull, sire: { genes: withNull } });
    const pet = parseBackup(JSON.stringify(b)).tables.pets[0]!;
    expect(pet.genes).toStrictEqual([{ name: 'Hypo', level: 'het' }]);
    expect(pet.sire!.genes).toStrictEqual([{ name: 'Hypo', level: 'het' }]);
  });

  it('a version 2 backup without genes imports', async () => {
    await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5, sire: { name: 'Big Red' } });
    const backup = await createBackup(now);
    expect(backup.schemaVersion).toBe(2);
    const pet = parseBackup(JSON.stringify(backup)).tables.pets[0]!;
    expect('genes' in pet).toBe(false);
    expect(pet.sire).toEqual({ name: 'Big Red' });
  });
});
