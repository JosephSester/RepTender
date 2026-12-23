import type { Share, ShareMember, SyncBase } from '../domain/types';
import {
  byteLength, canonicalJson, isShareableId, isSharedTable, MAX_ROW_BYTES, rowKey, sharedJson, withLocalFields, type Row, type SharedTable,
} from '../domain/shareRows';
import { validRow } from './backupSchema';
import { db } from './db';
import { nowIso } from './ids';

/** A shared row as it is on this phone: `json` is its shared form (spec §2.2) as canonical JSON. */
export interface LocalRow {
  table: SharedTable;
  id: string;
  row: Row;
  json: string;
}

/** A change to send: the row's shared form, or null for a deleted row. */
export interface Change {
  table: SharedTable;
  id: string;
  row: Row | null;
}

/** A record from the server (same shape as RemoteRecord in src/lib/shareApi.ts). */
export interface IncomingRecord {
  table: string;
  id: string;
  row: Row | null;
  createdBy: string;
}

/** The tables a share's rows live in, plus photos (a removed vet visit takes its photos) and the share bookkeeping. */
export const shareTables = () => [
  db.pets, db.feedings, db.regurgitations, db.sheds, db.poops, db.measurements, db.habitatReadings, db.notes, db.vetVisits,
  db.careTasks, db.careCompletions, db.photos, db.shares, db.syncBase,
];

/** The tables with a petId column (all shared tables except pets and careCompletions). */
const PET_TABLES = ['feedings', 'regurgitations', 'sheds', 'poops', 'measurements', 'habitatReadings', 'notes', 'vetVisits', 'careTasks'] as const;

export const baseKey = (shareId: string, key: string): string => `${shareId}|${key}`;

const isActive = (s: Share) => !s.stoppedAt;

/** This phone's shares that are still on (not stopped by another phone). */
export async function listShares(): Promise<Share[]> {
  return (await db.shares.toArray()).filter(isActive);
}

/** The pet's share while it is shared. */
export async function activeShareFor(petId: string): Promise<Share | undefined> {
  return (await db.shares.where('petId').equals(petId).toArray()).find(isActive);
}

/** A share of the pet that another phone stopped, whose note the profile still shows. */
export async function stoppedShareFor(petId: string): Promise<Share | undefined> {
  return (await db.shares.where('petId').equals(petId).toArray()).find((s) => !isActive(s));
}

/** The pet's rows on this phone in their shared form, parents before children (the order they are sent in). */
export async function readSharedRows(petId: string): Promise<Map<string, LocalRow>> {
  const out = new Map<string, LocalRow>();
  const add = (table: SharedTable, rows: Row[]) => {
    for (const row of rows) {
      if (!isShareableId(row.id)) continue; // an id the server would refuse (odd old backup): stays on this phone
      if (!validRow(table, row)) continue; // this phone's own check would refuse the server's echo of it: it would be re-sent and re-announced every round
      const json = sharedJson(table, row);
      if (byteLength(json) > MAX_ROW_BYTES) continue; // too big for the server: stays on this phone
      out.set(rowKey(table, row.id), { table, id: row.id, row, json });
    }
  };
  const pet = await db.pets.get(petId);
  if (pet) add('pets', [pet as unknown as Row]);
  for (const table of PET_TABLES) add(table, (await db.table(table).where('petId').equals(petId).toArray()) as Row[]);
  const taskIds = (await db.careTasks.where('petId').equals(petId).primaryKeys()) as string[];
  if (taskIds.length > 0) add('careCompletions', (await db.careCompletions.where('taskId').anyOf(taskIds).toArray()) as unknown as Row[]);
  return out;
}

/** The share's sync base by row key ("<table>|<id>"). */
export async function readBases(shareId: string): Promise<Map<string, SyncBase>> {
  const prefix = `${shareId}|`;
  const rows = await db.syncBase.where('shareId').equals(shareId).toArray();
  return new Map(rows.map((b) => [b.key.slice(prefix.length), b]));
}

/**
 * What changed on this phone since the last agreed state (spec §2.4 step 2): new and changed rows, then deleted ones.
 * Never a delete of the pet: a shared pet is only removed by leaving or stopping, so a pet row that can't be shared
 * (invalid, or too big) is simply not sent.
 */
export function localChanges(local: Map<string, LocalRow>, bases: Map<string, SyncBase>): Change[] {
  const out: Change[] = [];
  for (const [key, r] of local) {
    if (bases.get(key)?.json !== r.json) out.push({ table: r.table, id: r.id, row: JSON.parse(r.json) as Row });
  }
  for (const [key, base] of bases) {
    if (base.json === null || local.has(key)) continue;
    const at = key.indexOf('|');
    const table = key.slice(0, at);
    if (isSharedTable(table) && table !== 'pets') out.push({ table, id: key.slice(at + 1), row: null });
  }
  return out;
}

/** FNV-1a: a short fingerprint of a row's JSON. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * A text that changes whenever a shared row changes on this phone and isn't sent yet ('' when nothing is waiting),
 * or null when this phone shares nothing. ShareSync watches it with useLiveQuery.
 */
export async function pendingSignature(): Promise<string | null> {
  const shares = await listShares();
  if (shares.length === 0) return null;
  const parts: string[] = [];
  for (const share of shares) {
    const changes = localChanges(await readSharedRows(share.petId), await readBases(share.id));
    for (const c of changes) parts.push(`${share.id}|${c.table}|${c.id}|${c.row === null ? '-' : fingerprint(canonicalJson(c.row))}`);
  }
  return parts.sort().join('\n');
}

/** True when this local row clearly belongs to another pet (an id clash): it is never touched. */
async function ownedElsewhere(table: SharedTable, row: Row, petId: string): Promise<boolean> {
  if (table === 'pets') return row.id !== petId;
  if (table === 'careCompletions') {
    const task = await db.careTasks.get(String(row.taskId));
    return task !== undefined && task.petId !== petId;
  }
  return row.petId !== petId;
}

/** True when a row from another phone belongs to the shared pet (spec §2.4 step 5). */
async function belongsTo(table: SharedTable, row: Row, petId: string): Promise<boolean> {
  if (table === 'pets') return row.id === petId;
  if (table === 'careCompletions') return (await db.careTasks.get(String(row.taskId)))?.petId === petId;
  return row.petId === petId;
}

/**
 * Applies records from the server in one transaction (spec §2.4 step 5). With a `snapshot` (row key → shared JSON as
 * read at the start of the round), a row that changed on this phone since then is skipped: it is sent next round.
 * Invalid rows, rows of other pets and deletes of the pet itself are skipped. Returns false when the share is gone;
 * `keptGenes` says this phone's pet now has genes the share doesn't (keepLocalGenes), which should be sent at once.
 */
export async function applyRecords(
  shareId: string,
  records: IncomingRecord[],
  snapshot: Map<string, string> | null,
  after: { lastSeq: number; members: ShareMember[] },
): Promise<false | { keptGenes: boolean }> {
  return db.transaction('rw', shareTables(), async () => {
    const share = await db.shares.get(shareId);
    if (!share || !isActive(share)) return false;
    let keptGenes = false;
    // Parents first (the pet, then care tasks): a completion is accepted only once its task is here, and the server
    // answers by seq, so an edited task can come after its completions. Array sort is stable.
    const rank = (table: string) => (table === 'pets' ? 0 : table === 'careTasks' ? 1 : 2);
    for (const rec of [...records].sort((x, y) => rank(x.table) - rank(y.table))) {
      if (!isSharedTable(rec.table) || !isShareableId(rec.id)) continue;
      const table = rec.table;
      const key = rowKey(table, rec.id);
      const store = db.table(table);
      const local = (await store.get(rec.id)) as Row | undefined;
      if (snapshot && (local ? sharedJson(table, local) : undefined) !== snapshot.get(key)) continue;
      if (local && (await ownedElsewhere(table, local, share.petId))) continue;
      const base = { key: baseKey(shareId, key), shareId, createdBy: rec.createdBy };
      if (rec.row === null) {
        if (table === 'pets') continue; // a shared pet is only removed by leaving or stopping
        if (local) {
          // A vet visit deleted elsewhere takes this phone's photos of it along (photos are never shared, and kept ones
          // would be orphans). If the other phone then taps Undo, the visit comes back here without them: accepted.
          if (table === 'vetVisits' && Array.isArray(local.photoIds)) await db.photos.bulkDelete(local.photoIds as string[]);
          await store.delete(rec.id);
        }
        await db.syncBase.put({ ...base, json: null });
        continue;
      }
      const row = validRow(table, withLocalFields(table, rec.row, local));
      if (!row || row.id !== rec.id || !(await belongsTo(table, row, share.petId))) continue;
      await store.put(row);
      // The base is what the share has. When this phone kept genes the sender didn't know (keepLocalGenes), the row differs from it and is sent.
      // (Valid whenever `row` is: without this phone's fields it only has fewer optional ones.)
      const agreed = sharedJson(table, validRow(table, withLocalFields(table, rec.row, undefined))!);
      if (table === 'pets' && sharedJson(table, row) !== agreed) keptGenes = true;
      await db.syncBase.put({ ...base, json: agreed });
    }
    const names = { ...share.names };
    for (const m of after.members) names[m.id] = m.name;
    await db.shares.update(shareId, { lastSeq: after.lastSeq, members: after.members, names, syncedAt: nowIso(), error: undefined });
    return { keptGenes };
  });
}

/** Forgets a share on this phone (its base too). The pet stays as a normal pet. */
export async function removeShareLocal(shareId: string): Promise<void> {
  await db.transaction('rw', [db.shares, db.syncBase], async () => {
    await db.syncBase.where('shareId').equals(shareId).delete();
    await db.shares.delete(shareId);
  });
}

/** Another phone stopped sharing (the server answered 404): keep the row for the profile's note, drop the base. */
export async function markStopped(shareId: string, stoppedBy: string | undefined): Promise<void> {
  await db.transaction('rw', [db.shares, db.syncBase], async () => {
    await db.syncBase.where('shareId').equals(shareId).delete();
    if (await db.shares.get(shareId)) await db.shares.update(shareId, { stoppedAt: nowIso(), stoppedBy, error: undefined });
  });
}

/** Keeps why the last sync failed (written only when it changes). */
export async function recordSyncError(shareId: string, message: string): Promise<void> {
  await db.transaction('rw', db.shares, async () => {
    const share = await db.shares.get(shareId);
    if (share && isActive(share) && share.error !== message) await db.shares.update(shareId, { error: message });
  });
}
