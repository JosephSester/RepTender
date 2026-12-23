import { db } from './db';
import { validRow } from './backupSchema';
import { applyRecords, baseKey, type IncomingRecord } from './shares';
import { COMBINE_TABLES, emptyCombineRows, planCombine, type CombineRows, type CombineTable } from '../domain/combine';
import { isShareableId, rowKey, withLocalFields, type Row } from '../domain/shareRows';
import type { Share, ShareMember } from '../domain/types';

const isCombineTable = (t: string): t is CombineTable => (COMBINE_TABLES as readonly string[]).includes(t);

/** This phone's rows of its own pet: everything with its petId, its care tasks' completions ("All pets" tasks never). */
async function readLocalRows(petId: string): Promise<CombineRows> {
  const rows = emptyCombineRows();
  for (const table of COMBINE_TABLES) {
    if (table !== 'careCompletions') rows[table] = (await db.table(table).where('petId').equals(petId).toArray()) as Row[];
  }
  const taskIds = rows.careTasks.map((t) => String(t.id));
  if (taskIds.length > 0) rows.careCompletions = (await db.careCompletions.where('taskId').anyOf(taskIds).toArray()) as unknown as Row[];
  return rows;
}

/** The received rows that applyRecords will write (same checks), and the keys the share deleted. */
function receivedRows(records: IncomingRecord[], petId: string): { rows: CombineRows; gone: Set<string> } {
  const rows = emptyCombineRows();
  const gone = new Set<string>();
  const taskIds = new Set<string>();
  const rank = (table: string) => (table === 'careTasks' ? 0 : 1);
  for (const rec of [...records].sort((x, y) => rank(x.table) - rank(y.table))) {
    if (!isCombineTable(rec.table) || !isShareableId(rec.id)) continue;
    const table = rec.table;
    if (rec.row === null) {
      gone.add(rowKey(table, rec.id));
      continue;
    }
    const row = validRow(table, withLocalFields(table, rec.row, undefined));
    if (!row || row.id !== rec.id) continue;
    if (table === 'careCompletions' ? !taskIds.has(String(row.taskId)) : row.petId !== petId) continue;
    if (table === 'careTasks') taskIds.add(rec.id);
    rows[table].push(row);
  }
  return { rows, gone };
}

/**
 * Plan 7 "Combine both" (spec "What a combine does"): runs inside the join's transaction over shareTables(), after the
 * share row was added. Keeps this phone's entries of `localPetId` next to the received ones (duplicates skipped),
 * writes the received records, and gives every kept row a tombstone base so the next round sends it without a
 * notification. The caller puts this phone's photos (and genes the share lacks) on the shared pet.
 */
export async function combineIntoShare(
  share: Share,
  pulled: { records: IncomingRecord[]; seq: number; members: ShareMember[] },
  localPetId: string,
): Promise<void> {
  const local = await readLocalRows(localPetId);
  const { rows, gone } = receivedRows(pulled.records, share.petId);
  const plan = planCombine(local, rows, gone, share.petId);
  for (const { table, id } of plan.drop) await db.table(table).delete(id);
  await db.photos.bulkDelete(plan.orphanPhotos);
  for (const { table, row } of plan.keep) await db.table(table).put(row);
  if (localPetId !== share.petId) await db.pets.delete(localPetId);
  await applyRecords(share.id, pulled.records, null, { lastSeq: pulled.seq, members: pulled.members });
  for (const [visitId, photoIds] of plan.visitPhotos) {
    const visit = await db.vetVisits.get(visitId);
    if (visit?.petId === share.petId) await db.vetVisits.update(visitId, { photoIds: [...new Set([...visit.photoIds, ...photoIds])] });
    else await db.photos.bulkDelete(photoIds); // the received visit didn't make it in: these would be orphans
  }
  // json null = "the share has nothing agreed for this row yet": the next round sends it, and never as a new entry.
  await db.syncBase.bulkPut(
    plan.keep.map(({ table, row }) => ({ key: baseKey(share.id, rowKey(table, String(row.id))), shareId: share.id, json: null })),
  );
}
