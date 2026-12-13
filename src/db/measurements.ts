import Dexie from 'dexie';
import type { Measurement } from '../domain/types';
import { db } from './db';
import { newId, nowIso, requireDateKey, ValidationError } from './ids';
import { deleteRow, type Restore } from './restore';

export interface MeasurementInput {
  petId: string;
  date: string;
  weightG?: number;
  lengthMm?: number;
}

/** Spec §11 "sensible limits": up to 200 kg (a big tortoise) and 10 m (a big python). */
const MAX_WEIGHT_G = 200_000;
const MAX_LENGTH_MM = 10_000;

function validate(m: MeasurementInput): void {
  requireDateKey(m.date);
  if (m.weightG === undefined && m.lengthMm === undefined) throw new ValidationError('Enter a weight or a length');
  if (m.weightG !== undefined && !(Number.isFinite(m.weightG) && m.weightG > 0 && m.weightG <= MAX_WEIGHT_G)) {
    throw new ValidationError('Weight must be more than 0 and less than 200 kg');
  }
  if (m.lengthMm !== undefined && !(Number.isFinite(m.lengthMm) && m.lengthMm > 0 && m.lengthMm <= MAX_LENGTH_MM)) {
    throw new ValidationError('Length must be more than 0 and less than 10 m');
  }
}

export async function logMeasurement(input: MeasurementInput): Promise<Measurement> {
  validate(input);
  return db.transaction('rw', [db.pets, db.measurements], async () => {
    if (!(await db.pets.get(input.petId))) throw new Error(`Pet ${input.petId} not found`);
    const ts = nowIso();
    const m: Measurement = {
      id: newId(), petId: input.petId, date: input.date, weightG: input.weightG, lengthMm: input.lengthMm,
      createdAt: ts, updatedAt: ts,
    };
    await db.measurements.add(m);
    return m;
  });
}

export type MeasurementPatch = Partial<Pick<Measurement, 'date' | 'weightG' | 'lengthMm'>>;

/**
 * Spec Part 1 §1.1: the same checks as logMeasurement, on the entry as it will be (at least one of
 * weight and length remains). A value set to undefined in the patch is removed.
 */
export async function updateMeasurement(id: string, patch: MeasurementPatch): Promise<void> {
  await db.transaction('rw', db.measurements, async () => {
    const m = await db.measurements.get(id);
    if (!m) throw new Error(`Measurement ${id} not found`);
    const next = {
      date: patch.date ?? m.date,
      weightG: 'weightG' in patch ? patch.weightG : m.weightG,
      lengthMm: 'lengthMm' in patch ? patch.lengthMm : m.lengthMm,
    };
    validate({ petId: m.petId, ...next });
    await db.measurements.update(id, { ...next, updatedAt: nowIso() });
  });
}

/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteMeasurement(id: string): Promise<Restore> {
  return deleteRow(db.measurements, id);
}

export const listMeasurements = (petId: string): Promise<Measurement[]> =>
  db.measurements.where('[petId+date]').between([petId, Dexie.minKey], [petId, Dexie.maxKey]).toArray();
