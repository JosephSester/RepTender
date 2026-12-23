import { beforeEach, describe, expect, it } from 'vitest';
import { db, resetDb } from './db';
import { createPet } from './pets';
import { logFeeding } from './feedings';
import { createBackup, parseBackup, restoreBackup } from './backup';
import { validRow } from './backupSchema';
import { applyRecords, pendingSignature } from './shares';

const SHARE_ID = 's'.repeat(32);
const TOKEN = 'SECRET-TOKEN-abcdefghijklmnopqrstuvwxyz0123';

beforeEach(async () => {
  await resetDb();
});

async function seedShared() {
  const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
  const meal = await logFeeding({ petId: noodle.id, at: '2026-12-01T18:00:00.000Z', foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await db.shares.add({
    id: SHARE_ID, petId: noodle.id, memberId: 'm'.repeat(32), token: TOKEN, role: 'owner', myName: 'Dad', lastSeq: 2,
    members: [{ id: 'm'.repeat(32), name: 'Dad', role: 'owner' }], names: { ['m'.repeat(32)]: 'Dad' },
  });
  await db.syncBase.add({ key: `${SHARE_ID}|feedings|${meal.id}`, shareId: SHARE_ID, json: '{"id":"x"}', createdBy: 'm'.repeat(32) });
  return noodle;
}

describe('share tables and backups', () => {
  it('a backup never holds the share tables or a token', async () => {
    await seedShared();
    const backup = await createBackup(new Date(2026, 11, 12));
    expect(Object.keys(backup.tables)).not.toContain('shares');
    expect(Object.keys(backup.tables)).not.toContain('syncBase');
    expect(JSON.stringify(backup)).not.toContain(TOKEN);
    expect(backup.tables.feedings).toHaveLength(1);
  });

  it('restoring a backup clears both share tables (this phone stops sharing)', async () => {
    await seedShared();
    const parsed = parseBackup(JSON.stringify(await createBackup(new Date(2026, 11, 12))));
    await restoreBackup(parsed);
    expect(await db.shares.count()).toBe(0);
    expect(await db.syncBase.count()).toBe(0);
    expect(await db.pets.count()).toBe(1);
    expect(await db.feedings.count()).toBe(1);
  });
});

describe('validRow', () => {
  const ts = '2026-12-01T18:00:00.000Z';

  it('checks a row like a backup row and drops null and unknown fields', () => {
    expect(validRow('poops', { id: 'p1', petId: 'pet', at: ts, kind: 'runny', notes: null, extra: 'x', createdAt: ts, updatedAt: ts })).toEqual({
      id: 'p1', petId: 'pet', at: ts, kind: 'runny', createdAt: ts, updatedAt: ts,
    });
    expect(validRow('poops', { id: 'p1', petId: 'pet', at: ts, kind: 'green', createdAt: ts, updatedAt: ts })).toBeUndefined();
    expect(validRow('poops', { id: 'p1', petId: 'pet', at: 'yesterday', kind: 'normal', createdAt: ts, updatedAt: ts })).toBeUndefined();
    expect(validRow('poops', 'nope')).toBeUndefined();
  });

  it('keeps the "at least one value" rule and nested objects', () => {
    expect(validRow('measurements', { id: 'm1', petId: 'pet', date: '2026-12-01', createdAt: ts, updatedAt: ts })).toBeUndefined();
    expect(validRow('measurements', { id: 'm1', petId: 'pet', date: '2026-12-01', weightG: 42, createdAt: ts, updatedAt: ts })).toMatchObject({ weightG: 42 });
    const pet = {
      id: 'pet', name: 'Noodle', species: 'Corn Snake', sex: 'female', birthDateApprox: false, origin: 'unknown', feedingIntervalDays: 5,
      usualQuantity: 1, habitatTargets: { warmMinC: 30, coolMinC: null }, sire: { name: 'Big Red', petId: null }, createdAt: ts, updatedAt: ts,
    };
    expect(validRow('pets', pet)).toEqual({ ...pet, habitatTargets: { warmMinC: 30 }, sire: { name: 'Big Red' } });
    expect(validRow('vetVisits', { id: 'v1', petId: 'pet', date: '2026-12-01', photoIds: [], createdAt: ts, updatedAt: ts })).toBeDefined();
    expect(validRow('vetVisits', { id: 'v1', petId: 'pet', date: '2026-12-01', createdAt: ts, updatedAt: ts })).toBeUndefined();
  });
});

describe('a received pet row without genes (an older app)', () => {
  it('keeps this phone’s genes and leaves the pet waiting to be sent', async () => {
    const genes = [{ name: 'Hypo', level: 'visual' as const }];
    const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5, genes, sire: { genes } });
    await db.shares.add({
      id: SHARE_ID, petId: noodle.id, memberId: 'm'.repeat(32), token: TOKEN, role: 'owner', myName: 'Dad', lastSeq: 0, members: [], names: {},
    });
    const { genes: _genes, sire: _sire, ...old } = noodle;
    const row = { ...old, name: 'Noods' };
    await applyRecords(SHARE_ID, [{ table: 'pets', id: noodle.id, row, createdBy: 'a'.repeat(32) }], null, { lastSeq: 1, members: [] });
    expect(await db.pets.get(noodle.id)).toMatchObject({ name: 'Noods', genes, sire: { genes } });
    expect(await pendingSignature()).not.toBe('');
  });
});
