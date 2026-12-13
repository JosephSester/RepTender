import Dexie from 'dexie';
import type { Shed, ShedQuality } from '../domain/types';
import { SHED_QUALITIES } from '../domain/sheds';
import { db } from './db';
import { cleanText, newId, nowIso, requireDateKey, ValidationError } from './ids';
import { deleteRow, type Restore } from './restore';

export interface ShedInput {
  petId: string;
  date: string;
  quality: ShedQuality;
  inBlueDate?: string;
  notes?: string;
}

export type ShedPatch = Partial<Pick<Shed, 'date' | 'quality' | 'inBlueDate' | 'notes'>>;

const checkDate = (date: string): void => requireDateKey(date, 'Pick the shed date');

/** The "in blue" day is optional, and on or before the shed date. */
function checkInBlue(inBlueDate: string | undefined, date: string): void {
  if (inBlueDate === undefined) return;
  requireDateKey(inBlueDate, 'Pick the “in blue” date');
  if (inBlueDate > date) throw new ValidationError('“In blue” must be on or before the shed date');
}

function checkQuality(quality: ShedQuality): void {
  if (!SHED_QUALITIES.some((q) => q.value === quality)) throw new ValidationError('Pick how the shed went');
}

export async function logShed(input: ShedInput): Promise<Shed> {
  checkDate(input.date);
  const inBlueDate = cleanText(input.inBlueDate);
  checkInBlue(inBlueDate, input.date);
  checkQuality(input.quality);
  return db.transaction('rw', [db.pets, db.sheds], async () => {
    const pet = await db.pets.get(input.petId);
    if (!pet) throw new Error(`Pet ${input.petId} not found`);
    const ts = nowIso();
    const shed: Shed = {
      id: newId(), petId: pet.id, date: input.date, inBlueDate, quality: input.quality,
      notes: cleanText(input.notes), createdAt: ts, updatedAt: ts,
    };
    await db.sheds.add(shed);
    // The shed the pet was "in blue" for has happened. A backfilled older shed leaves the mark alone.
    if (pet.inBlueSince && input.date >= pet.inBlueSince) {
      await db.pets.update(pet.id, { inBlueSince: undefined, updatedAt: ts });
    }
    return shed;
  });
}

/** Spec §5.7 Mark "in blue": remembered on the pet until the next shed is logged. */
export async function markInBlue(petId: string, date: string): Promise<void> {
  requireDateKey(date);
  const changed = await db.pets.update(petId, { inBlueSince: date, updatedAt: nowIso() });
  if (!changed) throw new Error(`Pet ${petId} not found`);
}

export async function clearInBlue(petId: string): Promise<void> {
  const changed = await db.pets.update(petId, { inBlueSince: undefined, updatedAt: nowIso() });
  if (!changed) throw new Error(`Pet ${petId} not found`);
}

/**
 * Spec Part 1 §1.1: the same checks as logShed, on the shed as it will be. An "in blue" day or note
 * emptied in the patch is removed. The pet's "in blue" mark is left alone (only logging a shed clears it).
 */
export async function updateShed(id: string, patch: ShedPatch): Promise<void> {
  if (patch.date !== undefined) checkDate(patch.date);
  if (patch.quality !== undefined) checkQuality(patch.quality);
  await db.transaction('rw', db.sheds, async () => {
    const shed = await db.sheds.get(id);
    if (!shed) throw new Error(`Shed ${id} not found`);
    const next: Partial<Shed> = { updatedAt: nowIso() };
    if (patch.date !== undefined) next.date = patch.date;
    if (patch.quality !== undefined) next.quality = patch.quality;
    if ('inBlueDate' in patch) next.inBlueDate = cleanText(patch.inBlueDate);
    if ('notes' in patch) next.notes = cleanText(patch.notes);
    checkInBlue('inBlueDate' in next ? next.inBlueDate : shed.inBlueDate, next.date ?? shed.date);
    await db.sheds.update(id, next);
  });
}

/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteShed(id: string): Promise<Restore> {
  return deleteRow(db.sheds, id);
}

export const listSheds = (petId: string): Promise<Shed[]> =>
  db.sheds.where('[petId+date]').between([petId, Dexie.minKey], [petId, Dexie.maxKey]).toArray();
