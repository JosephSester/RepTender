import Dexie from 'dexie';
import type { Poop, PoopKind } from '../domain/types';
import { POOP_KINDS } from '../domain/poop';
import { db } from './db';
import { cleanText, newId, nowIso, requireDateTime, ValidationError } from './ids';
import { deleteRow, type Restore } from './restore';

export interface PoopInput {
  petId: string;
  at: string;
  kind: PoopKind;
  notes?: string;
}

export type PoopPatch = Partial<Pick<Poop, 'at' | 'kind' | 'notes'>>;

const checkAt = (at: string): void => requireDateTime(at, 'Pick when it happened');

function checkKind(kind: PoopKind): void {
  if (!POOP_KINDS.some((k) => k.value === kind)) throw new ValidationError('Pick what it looked like');
}

export async function logPoop(input: PoopInput): Promise<Poop> {
  checkAt(input.at);
  checkKind(input.kind);
  return db.transaction('rw', [db.pets, db.poops], async () => {
    if (!(await db.pets.get(input.petId))) throw new Error(`Pet ${input.petId} not found`);
    const ts = nowIso();
    const poop: Poop = {
      id: newId(), petId: input.petId, at: input.at, kind: input.kind, notes: cleanText(input.notes),
      createdAt: ts, updatedAt: ts,
    };
    await db.poops.add(poop);
    return poop;
  });
}

/** Spec Part 1 §1.1: the same checks as logPoop. A note emptied in the patch is removed. */
export async function updatePoop(id: string, patch: PoopPatch): Promise<void> {
  if (patch.at !== undefined) checkAt(patch.at);
  if (patch.kind !== undefined) checkKind(patch.kind);
  const next: Partial<Poop> = { updatedAt: nowIso() };
  if (patch.at !== undefined) next.at = patch.at;
  if (patch.kind !== undefined) next.kind = patch.kind;
  if ('notes' in patch) next.notes = cleanText(patch.notes);
  await db.transaction('rw', db.poops, async () => {
    if (!(await db.poops.get(id))) throw new Error(`Poop ${id} not found`);
    await db.poops.update(id, next);
  });
}

/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deletePoop(id: string): Promise<Restore> {
  return deleteRow(db.poops, id);
}

export const listPoops = (petId: string): Promise<Poop[]> =>
  db.poops.where('[petId+at]').between([petId, Dexie.minKey], [petId, Dexie.maxKey]).toArray();
