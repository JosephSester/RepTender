import type { InsertType, Table } from 'dexie';
import { db } from './db';

/** A Dexie table keyed by a string `id` (what `EntityTable<T, 'id'>` is for our row types). */
export type EntryTable<T extends { id: string }> = Table<T, string, InsertType<T, 'id'>>;

/** Puts back exactly what a delete removed (spec Part 1 §1.2). Does nothing when the pet is gone by then. */
export type Restore = () => Promise<void>;

/** What deleting a missing row returns. The Undo toast skips it, so a double-tapped Delete keeps the first Undo. */
export const nothingToRestore: Restore = async () => {};

/** Deletes one row of a per-pet table and returns its restore (the same row, put back). */
export async function deleteRow<T extends { id: string; petId: string }>(table: EntryTable<T>, id: string): Promise<Restore> {
  const row = await db.transaction('rw', table, async () => {
    const found = await table.get(id);
    if (found) await table.delete(id);
    return found;
  });
  if (!row) return nothingToRestore;
  return () =>
    db.transaction('rw', [db.pets, table], async () => {
      if (!(await db.pets.get(row.petId))) return;
      await table.put(row);
    });
}
