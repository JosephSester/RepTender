import { beforeEach, describe, expect, it } from 'vitest';
import { db, resetDb } from './db';
import { createPet, getPet } from './pets';
import { logPoop, updatePoop } from './poops';
import { logShed, markInBlue, updateShed } from './sheds';
import { logMeasurement, updateMeasurement } from './measurements';
import { logHabitatReading, updateHabitatReading } from './habitat';
import { ValidationError } from './ids';

const at = (d: number, h = 8) => new Date(2026, 10, d, h, 0).toISOString();
const OLD = '2000-01-01T00:00:00.000Z';
let petId: string;

beforeEach(async () => {
  await resetDb();
  petId = (await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 })).id;
});

describe('updatePoop', () => {
  it('changes the time, kind and notes, keeps the rest and sets updatedAt', async () => {
    const p = await logPoop({ petId, at: at(6), kind: 'normal', notes: 'Big one' });
    await db.poops.update(p.id, { updatedAt: OLD });
    await updatePoop(p.id, { at: at(5, 20), kind: 'runny', notes: '  mucus  ' });
    const after = (await db.poops.get(p.id))!;
    expect(after).toMatchObject({ id: p.id, petId, at: at(5, 20), kind: 'runny', notes: 'mucus', createdAt: p.createdAt });
    expect(after.updatedAt).not.toBe(OLD);
  });

  it('removes an emptied note and leaves fields that are not in the patch', async () => {
    const p = await logPoop({ petId, at: at(6), kind: 'urate_only', notes: 'Big one' });
    await updatePoop(p.id, { notes: '' });
    const after = (await db.poops.get(p.id))!;
    expect(after).toMatchObject({ at: at(6), kind: 'urate_only' });
    expect(after.notes).toBeUndefined();
  });

  it('checks like logPoop and changes nothing on a bad patch', async () => {
    const p = await logPoop({ petId, at: at(6), kind: 'normal' });
    await expect(updatePoop(p.id, { at: '' })).rejects.toBeInstanceOf(ValidationError);
    // @ts-expect-error not a PoopKind
    await expect(updatePoop(p.id, { kind: 'green' })).rejects.toBeInstanceOf(ValidationError);
    await expect(updatePoop('missing', { kind: 'normal' })).rejects.toThrow('Poop missing not found');
    expect(await db.poops.get(p.id)).toEqual(p);
  });
});

describe('updateShed', () => {
  it('changes the date, quality, "in blue" day and notes; emptied ones are removed', async () => {
    const s = await logShed({ petId, date: '2026-11-08', quality: 'complete', inBlueDate: '2026-11-04', notes: 'easy' });
    await updateShed(s.id, { date: '2026-11-09', quality: 'stuck', inBlueDate: '2026-11-05', notes: ' tail tip ' });
    expect(await db.sheds.get(s.id)).toMatchObject({
      date: '2026-11-09', quality: 'stuck', inBlueDate: '2026-11-05', notes: 'tail tip', createdAt: s.createdAt,
    });
    await updateShed(s.id, { inBlueDate: '', notes: undefined });
    const after = (await db.sheds.get(s.id))!;
    expect(after.inBlueDate).toBeUndefined();
    expect(after.notes).toBeUndefined();
    expect(after.date).toBe('2026-11-09');
  });

  it('keeps "in blue" on or before the shed date, checking the shed as it will be', async () => {
    const s = await logShed({ petId, date: '2026-11-08', quality: 'complete', inBlueDate: '2026-11-04' });
    await expect(updateShed(s.id, { date: '2026-11-02' })).rejects.toThrow('on or before the shed date');
    await expect(updateShed(s.id, { inBlueDate: '2026-11-09' })).rejects.toThrow('on or before the shed date');
    await expect(updateShed(s.id, { date: '' })).rejects.toBeInstanceOf(ValidationError);
    // @ts-expect-error not a ShedQuality
    await expect(updateShed(s.id, { quality: 'shiny' })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateShed('missing', { quality: 'partial' })).rejects.toThrow('Shed missing not found');
    expect(await db.sheds.get(s.id)).toEqual(s);
    await updateShed(s.id, { date: '2026-11-02', inBlueDate: '' }); // fine once the blue day is gone
    expect((await db.sheds.get(s.id))!.date).toBe('2026-11-02');
  });

  it("leaves the pet's in-blue mark alone", async () => {
    const s = await logShed({ petId, date: '2026-10-01', quality: 'complete' });
    await markInBlue(petId, '2026-11-04');
    await updateShed(s.id, { date: '2026-11-06' });
    expect((await getPet(petId))!.inBlueSince).toBe('2026-11-04');
  });
});

describe('updateMeasurement', () => {
  it('changes the date and values; an emptied value is removed', async () => {
    const m = await logMeasurement({ petId, date: '2026-11-01', weightG: 42, lengthMm: 457.2 });
    await updateMeasurement(m.id, { date: '2026-11-02', weightG: 43, lengthMm: undefined });
    const after = (await db.measurements.get(m.id))!;
    expect(after).toMatchObject({ date: '2026-11-02', weightG: 43, createdAt: m.createdAt });
    expect(after.lengthMm).toBeUndefined();
    await updateMeasurement(m.id, { lengthMm: 460 });
    expect(await db.measurements.get(m.id)).toMatchObject({ date: '2026-11-02', weightG: 43, lengthMm: 460 });
  });

  it('keeps at least one value, within the limits', async () => {
    const m = await logMeasurement({ petId, date: '2026-11-01', weightG: 42 });
    await expect(updateMeasurement(m.id, { weightG: undefined })).rejects.toThrow('Enter a weight or a length');
    await expect(updateMeasurement(m.id, { weightG: 0 })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateMeasurement(m.id, { lengthMm: 20_000 })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateMeasurement(m.id, { date: '' })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateMeasurement('missing', { weightG: 1 })).rejects.toThrow('Measurement missing not found');
    expect(await db.measurements.get(m.id)).toEqual(m);
  });
});

describe('updateHabitatReading', () => {
  it('changes the time and values; an emptied value is removed', async () => {
    const r = await logHabitatReading({ petId, at: at(8), warmC: 31, coolC: 23, humidityPct: 52 });
    await updateHabitatReading(r.id, { at: at(7, 21), warmC: 30, humidityPct: undefined });
    const after = (await db.habitatReadings.get(r.id))!;
    expect(after).toMatchObject({ at: at(7, 21), warmC: 30, coolC: 23, createdAt: r.createdAt });
    expect(after.humidityPct).toBeUndefined();
  });

  it('keeps at least one value, each in range', async () => {
    const r = await logHabitatReading({ petId, at: at(8), humidityPct: 52 });
    await expect(updateHabitatReading(r.id, { humidityPct: undefined })).rejects.toThrow('Enter at least one reading');
    await expect(updateHabitatReading(r.id, { humidityPct: 120 })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateHabitatReading(r.id, { warmC: 80 })).rejects.toThrow('Warm side temperature is out of range');
    await expect(updateHabitatReading(r.id, { at: 'soon' })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateHabitatReading('missing', { warmC: 30 })).rejects.toThrow('Habitat reading missing not found');
    expect(await db.habitatReadings.get(r.id)).toEqual(r);
  });
});
