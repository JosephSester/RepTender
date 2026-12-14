import { isValid, parseISO } from 'date-fns';
import { dateKey } from './dates';
import { rowKey, type Row } from './shareRows';

/**
 * Plan 7 (combine on join): the tables whose rows a combine keeps or skips. Parents come first: care tasks before their
 * completions, feedings before their regurgitations.
 */
export const COMBINE_TABLES = [
  'careTasks', 'careCompletions', 'feedings', 'regurgitations', 'poops', 'sheds', 'measurements', 'habitatReadings', 'notes', 'vetVisits',
] as const;

export type CombineTable = (typeof COMBINE_TABLES)[number];

/** Rows by table. */
export type CombineRows = Record<CombineTable, Row[]>;

export const emptyCombineRows = (): CombineRows => ({
  careTasks: [], careCompletions: [], feedings: [], regurgitations: [], poops: [], sheds: [], measurements: [],
  habitatReadings: [], notes: [], vetVisits: [],
});

export interface CombinePlan {
  /** This phone's rows to keep, already pointing at the shared pet (and at the matching received task or feeding). */
  keep: { table: CombineTable; row: Row }[];
  /** This phone's rows to remove before the received records are written: duplicates, and rows the share has under the same id. */
  drop: { table: CombineTable; id: string }[];
  /** A received vet visit's id → the photos of this phone's visit it replaces (photos are never shared, so none is lost). */
  visitPhotos: Map<string, string[]>;
  /** Photos of removed visits that the share deleted: nothing can show them any more. */
  orphanPhotos: string[];
}

/** The local calendar day of a row: its `date`, or the day of its `at`. */
function dayOf(row: Row): string {
  if (typeof row.date === 'string') return row.date;
  const at = typeof row.at === 'string' ? parseISO(row.at) : undefined;
  return at && isValid(at) ? dateKey(at) : '';
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** What makes two rows of a table the same entry (Plan 7 spec "Skip duplicates"). Care completions use the mapped task. */
function matchKey(table: CombineTable, row: Row): string {
  switch (table) {
    case 'feedings':
      return JSON.stringify([dayOf(row), row.foodItem, row.outcome]);
    case 'poops':
      return JSON.stringify([dayOf(row), row.kind]);
    case 'measurements':
      // Same day and same kind: a weight and a length on one day are two entries.
      return JSON.stringify([dayOf(row), row.weightG !== undefined, row.lengthMm !== undefined]);
    case 'sheds':
    case 'vetVisits':
      return JSON.stringify([dayOf(row)]);
    case 'habitatReadings':
      return JSON.stringify([dayOf(row), row.warmC ?? null, row.coolC ?? null, row.humidityPct ?? null]);
    case 'notes':
      return JSON.stringify([dayOf(row), text(row.text)]);
    case 'careTasks':
      return JSON.stringify([text(row.name).toLowerCase(), Boolean(row.archivedAt)]);
    case 'careCompletions':
      return JSON.stringify([row.taskId, dayOf(row)]);
    case 'regurgitations':
      return JSON.stringify([row.feedingId]);
  }
}

const photoIdsOf = (row: Row): string[] => (Array.isArray(row.photoIds) ? (row.photoIds as string[]) : []);

/**
 * Plan 7 "Combine both": which of this phone's rows of its own pet to keep next to the received (sharer's) rows.
 * A local row is skipped when the share has a row with the same id (the share's version wins, or its delete), or when
 * it duplicates a received row by the spec's rules. Each received row absorbs at most one local row. Kept rows are
 * re-pointed to the shared pet, to the received care task with the same name, and to the received feeding they
 * duplicated. `gone` holds the row keys ("table|id") the share deleted.
 */
export function planCombine(local: CombineRows, received: CombineRows, gone: ReadonlySet<string>, sharedPetId: string): CombinePlan {
  const plan: CombinePlan = { keep: [], drop: [], visitPhotos: new Map(), orphanPhotos: [] };
  const receivedKeys = new Set(COMBINE_TABLES.flatMap((t) => received[t].map((r) => rowKey(t, String(r.id)))));
  /** Local task / feeding id → the id its rows point at afterwards; null when the share deleted it. */
  const parent = { careTasks: new Map<string, string | null>(), feedings: new Map<string, string | null>() };
  const regurgitated = new Set(received.regurgitations.map((r) => String(r.feedingId)));

  const addPhotos = (visitId: string, photoIds: string[]) => {
    if (photoIds.length === 0) return;
    plan.visitPhotos.set(visitId, [...(plan.visitPhotos.get(visitId) ?? []), ...photoIds]);
  };
  const drop = (table: CombineTable, id: string) => plan.drop.push({ table, id });

  for (const table of COMBINE_TABLES) {
    const pool = new Map<string, Row[]>();
    if (table !== 'regurgitations') {
      for (const r of received[table]) {
        const k = matchKey(table, r);
        pool.set(k, [...(pool.get(k) ?? []), r]);
      }
    }
    for (const original of local[table]) {
      const id = String(original.id);
      const key = rowKey(table, id);
      let row: Row = table === 'careCompletions' ? { ...original } : { ...original, petId: sharedPetId };

      // The share has this very row (a rejoin): its version, or its delete, wins.
      if (receivedKeys.has(key) || gone.has(key)) {
        drop(table, id);
        const removed = gone.has(key);
        if (table === 'careTasks' || table === 'feedings') parent[table].set(id, removed ? null : id);
        if (table === 'vetVisits') {
          if (removed) plan.orphanPhotos.push(...photoIdsOf(original));
          else addPhotos(id, photoIdsOf(original));
        }
        continue;
      }

      if (table === 'careCompletions') {
        const task = parent.careTasks.get(String(row.taskId));
        if (task === null) {
          drop(table, id); // its task was deleted in the share
          continue;
        }
        if (task !== undefined) row = { ...row, taskId: task };
      }

      if (table === 'regurgitations') {
        const feeding = parent.feedings.get(String(row.feedingId));
        if (feeding === null) {
          drop(table, id);
          continue;
        }
        if (feeding !== undefined) {
          // Its feeding was a duplicate: follow the received feeding, unless that one already has a regurgitation.
          if (regurgitated.has(feeding)) {
            drop(table, id);
            continue;
          }
          regurgitated.add(feeding);
          row = { ...row, feedingId: feeding };
        }
        plan.keep.push({ table, row });
        continue;
      }

      let candidates = pool.get(matchKey(table, row));
      // An active task never merges into an archived received one; an archived one may merge into either.
      if (table === 'careTasks' && !candidates?.length && row.archivedAt) {
        candidates = pool.get(matchKey(table, { ...row, archivedAt: undefined }));
      }
      const match = candidates?.shift();
      if (match) {
        drop(table, id);
        const target = String(match.id);
        if (table === 'careTasks' || table === 'feedings') parent[table].set(id, target);
        if (table === 'vetVisits') addPhotos(target, photoIdsOf(original));
        continue;
      }
      plan.keep.push({ table, row });
    }
  }
  return plan;
}
