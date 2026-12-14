import { describe, expect, it } from 'vitest';
import { emptyCombineRows, planCombine, type CombineRows } from './combine';
import type { Row } from './shareRows';

const SHARED = 'dads-noodle';
const MINE = 'my-noodle';
const at = (d: number, h: number) => new Date(2026, 11, d, h, 0).toISOString();

function rows(part: Partial<CombineRows>): CombineRows {
  return { ...emptyCombineRows(), ...part };
}

const kept = (plan: ReturnType<typeof planCombine>) => plan.keep.map(({ table, row }) => `${table}:${String(row.id)}`);
const dropped = (plan: ReturnType<typeof planCombine>) => plan.drop.map(({ table, id }) => `${table}:${id}`);

describe('planCombine', () => {
  it('skips same-day duplicates by the spec rules and keeps everything else, re-pointed to the shared pet', () => {
    const local = rows({
      feedings: [
        { id: 'f1', petId: MINE, at: at(1, 19), foodItem: 'Pinky mouse', outcome: 'ate' }, // same day, food, outcome
        { id: 'f2', petId: MINE, at: at(1, 20), foodItem: 'Pinky mouse', outcome: 'refused' }, // other outcome
      ],
      poops: [{ id: 'p1', petId: MINE, at: at(2, 8), kind: 'normal' }, { id: 'p2', petId: MINE, at: at(2, 9), kind: 'runny' }],
      sheds: [{ id: 's1', petId: MINE, date: '2026-12-03' }],
      measurements: [{ id: 'm1', petId: MINE, date: '2026-12-04', weightG: 300 }],
      vetVisits: [{ id: 'v1', petId: MINE, date: '2026-12-05', photoIds: ['ph1'] }],
      habitatReadings: [
        { id: 'h1', petId: MINE, at: at(6, 20), warmC: 31, humidityPct: 55 },
        { id: 'h2', petId: MINE, at: at(6, 21), warmC: 30, humidityPct: 55 },
      ],
      notes: [{ id: 'n1', petId: MINE, at: at(7, 9), text: ' Ate well ' }, { id: 'n2', petId: MINE, at: at(8, 9), text: 'Ate well' }],
    });
    const received = rows({
      feedings: [{ id: 'F1', petId: SHARED, at: at(1, 18), foodItem: 'Pinky mouse', outcome: 'ate' }],
      poops: [{ id: 'P1', petId: SHARED, at: at(2, 7), kind: 'normal' }],
      sheds: [{ id: 'S1', petId: SHARED, date: '2026-12-03' }],
      measurements: [{ id: 'M1', petId: SHARED, date: '2026-12-04', weightG: 310 }],
      vetVisits: [{ id: 'V1', petId: SHARED, date: '2026-12-05', photoIds: [] }],
      habitatReadings: [{ id: 'H1', petId: SHARED, at: at(6, 8), warmC: 31, humidityPct: 55 }],
      notes: [{ id: 'N1', petId: SHARED, at: at(7, 18), text: 'Ate well' }],
    });
    const plan = planCombine(local, received, new Set(), SHARED);
    expect(dropped(plan)).toEqual(['feedings:f1', 'poops:p1', 'sheds:s1', 'measurements:m1', 'habitatReadings:h1', 'notes:n1', 'vetVisits:v1']);
    expect(kept(plan)).toEqual(['feedings:f2', 'poops:p2', 'habitatReadings:h2', 'notes:n2']);
    expect(plan.keep.every(({ row }) => row.petId === SHARED)).toBe(true);
    expect(plan.visitPhotos).toEqual(new Map([['V1', ['ph1']]])); // the duplicate visit's photos go to the received one
    expect(plan.orphanPhotos).toEqual([]);
  });

  it('treats a measurement as a duplicate only on the same day and of the same kind', () => {
    const local = rows({
      measurements: [
        { id: 'm1', petId: MINE, date: '2026-12-04', weightG: 300 }, // Dad has a length that day: a different entry
        { id: 'm2', petId: MINE, date: '2026-12-06', weightG: 320 }, // Dad has a weight that day
        { id: 'm3', petId: MINE, date: '2026-12-06', weightG: 330 }, // the weight was already absorbed: kept
      ],
    });
    const received = rows({
      measurements: [
        { id: 'M1', petId: SHARED, date: '2026-12-04', lengthMm: 900 },
        { id: 'M2', petId: SHARED, date: '2026-12-06', weightG: 310 },
      ],
    });
    const plan = planCombine(local, received, new Set(), SHARED);
    expect(dropped(plan)).toEqual(['measurements:m2']);
    expect(kept(plan)).toEqual(['measurements:m1', 'measurements:m3']);
  });

  it('never merges an active care task into an archived received task of the same name', () => {
    const local = rows({
      careTasks: [{ id: 't1', petId: MINE, name: 'Mist' }, { id: 't2', petId: MINE, name: 'Clean', archivedAt: at(3, 9) }],
      careCompletions: [{ id: 'c1', petId: MINE, taskId: 't1', at: at(4, 7) }],
    });
    const received = rows({
      careTasks: [
        { id: 'T1', petId: SHARED, name: 'Mist', archivedAt: at(2, 9) },
        { id: 'T2', petId: SHARED, name: 'Clean', archivedAt: at(2, 9) },
      ],
    });
    const plan = planCombine(local, received, new Set(), SHARED);
    expect(dropped(plan)).toEqual(['careTasks:t2']); // archived meets archived: the same task
    expect(kept(plan)).toEqual(['careTasks:t1', 'careCompletions:c1']);
    expect(plan.keep.find((k) => k.table === 'careCompletions')!.row.taskId).toBe('t1');
  });

  it('lets each received row absorb one local row only', () => {
    const local = rows({ poops: [{ id: 'p1', petId: MINE, at: at(2, 8), kind: 'normal' }, { id: 'p2', petId: MINE, at: at(2, 9), kind: 'normal' }] });
    const received = rows({ poops: [{ id: 'P1', petId: SHARED, at: at(2, 7), kind: 'normal' }] });
    const plan = planCombine(local, received, new Set(), SHARED);
    expect(dropped(plan)).toEqual(['poops:p1']);
    expect(kept(plan)).toEqual(['poops:p2']);
  });

  it('matches care tasks by name and moves their completions; same task and day is a duplicate', () => {
    const local = rows({
      careTasks: [{ id: 't1', petId: MINE, name: ' mist ' }, { id: 't2', petId: MINE, name: 'Spot clean' }],
      careCompletions: [
        { id: 'c1', taskId: 't1', at: at(3, 9) }, // same task (Mist) and day as C1
        { id: 'c2', taskId: 't1', at: at(4, 9) },
        { id: 'c3', taskId: 't2', at: at(3, 9) },
      ],
    });
    const received = rows({
      careTasks: [{ id: 'T1', petId: SHARED, name: 'Mist' }],
      careCompletions: [{ id: 'C1', taskId: 'T1', at: at(3, 20) }],
    });
    const plan = planCombine(local, received, new Set(), SHARED);
    expect(dropped(plan)).toEqual(['careTasks:t1', 'careCompletions:c1']);
    expect(plan.keep.map(({ table, row }) => [table, row.id, row.taskId ?? row.petId])).toEqual([
      ['careTasks', 't2', SHARED],
      ['careCompletions', 'c2', 'T1'],
      ['careCompletions', 'c3', 't2'],
    ]);
  });

  it('moves a regurgitation to the matching received feeding, unless that one already has one', () => {
    const local = rows({
      feedings: [
        { id: 'f1', petId: MINE, at: at(1, 19), foodItem: 'Pinky mouse', outcome: 'ate' },
        { id: 'f2', petId: MINE, at: at(2, 19), foodItem: 'Fuzzy', outcome: 'ate' },
        { id: 'f3', petId: MINE, at: at(5, 19), foodItem: 'Rat', outcome: 'ate' },
      ],
      regurgitations: [
        { id: 'r1', petId: MINE, feedingId: 'f1', at: at(2, 7) },
        { id: 'r2', petId: MINE, feedingId: 'f2', at: at(3, 7) },
        { id: 'r3', petId: MINE, feedingId: 'f3', at: at(6, 7) },
      ],
    });
    const received = rows({
      feedings: [
        { id: 'F1', petId: SHARED, at: at(1, 18), foodItem: 'Pinky mouse', outcome: 'ate' },
        { id: 'F2', petId: SHARED, at: at(2, 18), foodItem: 'Fuzzy', outcome: 'ate' },
      ],
      regurgitations: [{ id: 'R2', petId: SHARED, feedingId: 'F2', at: at(3, 8) }],
    });
    const plan = planCombine(local, received, new Set(), SHARED);
    expect(dropped(plan)).toEqual(['feedings:f1', 'feedings:f2', 'regurgitations:r2']);
    expect(plan.keep.map(({ row }) => [row.id, row.feedingId ?? null])).toEqual([
      ['f3', null],
      ['r1', 'F1'],
      ['r3', 'f3'],
    ]);
  });

  it('lets the share win for a row it has under the same id (a rejoin), and drops rows the share deleted', () => {
    const local = rows({
      notes: [{ id: 'n1', petId: SHARED, at: at(7, 9), text: 'old text' }],
      vetVisits: [
        { id: 'v1', petId: SHARED, date: '2026-12-05', photoIds: ['ph1'] },
        { id: 'v2', petId: SHARED, date: '2026-12-06', photoIds: ['ph2'] },
      ],
      feedings: [{ id: 'f9', petId: SHARED, at: at(9, 18), foodItem: 'Rat', outcome: 'ate' }],
      regurgitations: [{ id: 'r9', petId: SHARED, feedingId: 'f9', at: at(10, 7) }],
    });
    const received = rows({
      notes: [{ id: 'n1', petId: SHARED, at: at(7, 9), text: 'new text' }],
      vetVisits: [{ id: 'v1', petId: SHARED, date: '2026-12-05', photoIds: [] }],
    });
    const plan = planCombine(local, received, new Set(['vetVisits|v2', 'feedings|f9']), SHARED);
    expect(dropped(plan)).toEqual(['feedings:f9', 'regurgitations:r9', 'notes:n1', 'vetVisits:v1', 'vetVisits:v2']);
    expect(plan.keep).toEqual([]);
    expect(plan.visitPhotos).toEqual(new Map([['v1', ['ph1']]]));
    expect(plan.orphanPhotos).toEqual(['ph2']);
  });

  it('keeps everything when nothing was received', () => {
    const local = rows({ notes: [{ id: 'n1', petId: MINE, at: at(7, 9), text: 'x' } as Row] });
    expect(kept(planCombine(local, emptyCombineRows(), new Set(), SHARED))).toEqual(['notes:n1']);
  });
});
