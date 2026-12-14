# RepTender Plan 7: "Combine both" on Join Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Joining a shared pet "in place of" your own pet can keep both phones' entries ("Combine with {sharer}'s", the new default) instead of replacing yours ("Use {sharer}'s only", as today). Same-day duplicates are kept once, the sharer's pet details win, this phone's pet photo and vet photos stay, and the next sync round sends the kept entries to the other phones without a "logged N things" notification.

**Architecture:** A pure module `src/domain/combine.ts` decides, from this phone's rows of its pet and the received rows, which local rows to keep (re-pointed to the shared pet and to the matching received care task or feeding), which to drop, and which vet photos move to which received visit. `src/db/combine.ts` reads the rows, runs that plan inside the join's existing Dexie transaction (inside `exclusive()`), writes the received records with the existing `applyRecords`, and gives each kept row a `syncBase` tombstone (`json: null`), so the Plan 6 sync engine sends it next round and never counts it as "new" (Plan 6 decision 11). `completeJoin` gets a third argument, `mode: 'combine' | 'replace'` (default `'replace'`, today's behaviour). The Join screen adds the second radio group. No server change.

**Tech Stack:** React 19 + TypeScript + Vite + Dexie 4 (`useLiveQuery`) + date-fns + Vitest 5 / Testing Library / fake-indexeddb. No new dependency.

**Spec (binding, owner-approved):** `docs/superpowers/specs/2026-12-14-reptender-combine-on-join-design.md`. Background: Plan 6 (`docs/superpowers/plans/2026-12-12-reptender-plan-6-shared-pets.md`) and its spec, Part 2.

**Validation (plan author, before hand-off):** Based on main `4474a83`. The author built every task in a clone of `4474a83` under %TEMP%, generated this document from those commits, then applied this document's text, step by step, to a second fresh clone of `4474a83` with a script. Every "replace" block matched exactly once; none needs to be applied by meaning. Every "fails first" step failed as stated: Task 1 with 2 failing files (a missing module, then 2 failing assertions with 1 test already passing), Task 2 with 6 of 17 failing. Every "see them pass" step passed. `npm run typecheck` was clean after every task, and `npm test` was green after every task with exactly the totals stated: app tests went from 598 (98 files) to 609 (100); server tests stayed at 74 (8 files). `npm run build` was clean. The result was byte-identical to the author's tree. The final `npm test` then ran 3 times in a row, all green. **Flaky tests on main, unrelated to Plan 7** (they fail now and then under full-suite load, and pass on a rerun): `src/features/push/PushSync.test.tsx` › "sends the full list when notifications are turned on again after the phone settings dropped them" (also failed 1 of 5 runs of plain `4474a83`), and once `src/features/habitat/HabitatScreen.test.tsx` › "Delete this entry" in the edit sheet deletes the reading, with Undo. If one fails, run `npm test` again before looking at Plan 7. **Not covered:** real phones (checklist 50–52). The server is unchanged, so no server run was needed. The temp clones were deleted afterwards.

## Global Constraints

- **No new dependency**, no server change, no Dexie schema change (the phones hold real data; schema stays at version 3).
- **"Use {sharer}'s only" behaves exactly as today** (`completeJoin(pending, petId)` and `completeJoin(pending, petId, 'replace')` run the unchanged Plan 6 code, including keeping the vet photos of visits that come back). "No, add it as a new pet" is unchanged.
- **One transaction:** a combine runs inside `completeJoin`'s existing `exclusive()` + `db.transaction('rw', shareTables(), …)`; nothing is written if any step throws.
- **Photos are never shared:** pet `photoId` and vet `photoIds` stay local-only fields; `sharedForm` already strips them, so nothing here changes what is sent.
- **Copy:** every user-visible text is final (spec "Join screen copy (final)"); use it exactly.
- **Tests first:** every task writes its tests, sees them fail, then implements. Before **every** commit run `npm test` (app + server) **and** `npm run typecheck`; both must pass. Tests wait for async work (`findBy…`, `shareWorkIdle()`) and restore what they stub.
- **Line endings:** `.gitattributes` is `* text=auto eol=lf`; write files with LF.
- **Commits:** one per task, exactly the message given, ending with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Personal project: commits as JoeDoe0321, repo JosephSester/RepTender. Implementers never push and never do server work.
- **Base:** every "replace" block matches main `4474a83` (Plan 6 merged, with its final fix wave) exactly. Checklist items 50–52 follow Plan 6's 38–49.

## File Structure

```
src/domain/combine.ts                   pure: COMBINE_TABLES, planCombine (duplicate rules, re-pointing, vet photos)  (Task 1)
src/db/combine.ts                       combineIntoShare: read local rows, drop/keep, applyRecords, tombstones          (Task 1)
src/features/share/joinActions.ts       completeJoin(pending, replacePetId?, mode: JoinMode = 'replace')              (Task 1)
src/domain/combine.test.ts              the duplicate rules                                                          (Task 1)
src/features/share/combineJoin.test.ts  combine end to end; next round sends kept rows, no notices; two phones       (Task 1)
src/features/share/JoinScreen.tsx       "What about {mine}'s records on this phone?" choice                         (Task 2)
src/features/share/share.css            .choice-note                                                                 (Task 2)
src/features/share/JoinScreen.test.tsx  the choice, its copy, combine from the screen; replace tests pick "Use … only" (Task 2)
docs/iphone-checklist.md                items 50–52                                                                  (Task 3)
```

## Decisions this plan makes where the spec is silent

1. **Same id = same row.** A local row whose id the share also has (a rejoin, or a row this phone sent before it left) is not "this phone's entry": the share's version wins and the local copy is dropped. A local row whose id the share **deleted** is dropped too (it was deleted while this phone was away), and a dropped vet visit's photos are deleted with it. A same-id vet visit that comes back keeps this phone's photos, as "Use {sharer}'s only" already does.
2. **One for one.** Each received row absorbs at most one local duplicate: two local poops of the same kind on a day when the sharer logged one keep one of them. Local rows are never matched against each other.
3. **Order.** Local rows are matched in table order (care tasks, completions, feedings, regurgitations, poops, sheds, measurements, habitat readings, notes, vet visits) and in Dexie's index order within a table; the first unmatched received row of the same key is used.
4. **Day** is `date` when the row has one (sheds, measurements, vet visits), otherwise this phone's local calendar day of `at` (`dateKey(parseISO(at))`). Habitat readings compare `warmC`, `coolC` and `humidityPct` with a missing value equal only to a missing value.
5. **Care completions** of a matched task move to the received task (then same task + same day = duplicate); completions of an unmatched (kept) task keep their task; completions whose task the share deleted are dropped. **Regurgitations** follow their feeding: re-pointed to the matched received feeding unless it already has one (then dropped); a regurgitation of a kept feeding is kept as is.
6. **Several duplicate vet visits on one date** each give their photos to a different received visit (rule 2); if the received visit does not make it in (invalid), the photos are deleted rather than orphaned.
7. **Default:** "Combine with {sharer}'s" is selected whenever the second group appears, for a rejoin of the same pet too. The choice is remembered while the screen is open (switching pets keeps it). Only the chosen option's explanation is shown under it (`role="note"`); **Export backup** shows under "Use {sharer}'s only" only.
8. **Rows that would never sync** (odd ids, failing `validRow`, over 16 KB) are kept under the shared pet like any other kept row and get a tombstone base too; the sync engine never reads them, and a tombstone with no row sends nothing, so they just stay on this phone (spec step 5).
9. **The old local pet row** is deleted when its id differs from the shared pet's; its photo is put on the shared pet (as replace does). The old "stopped" share rows of both pet ids are removed, as replace does.
10. **Checklist item 46** was written before this choice existed; item 52 and the 50–52 intro say to pick "Use Dad's only" there. Item 46 itself is not edited (append only).


---

### Task 1: Combine logic: duplicate rules and the join transaction

Spec "What a combine does", steps 1–5. The duplicate rules are pure and tested on their own; `combineIntoShare` runs them in the join's transaction. Order inside the transaction: drop the duplicates and the rows the share has under the same id, put the kept rows (re-pointed), delete the old local pet row, write the received records with `applyRecords` (so the received rows land exactly as a normal join writes them), give the received vet visits the dropped visits' photos, and write a tombstone base for every kept row.

The end-to-end tests play both phones in one test: Dad's phone is built and shared, its database is copied (`snapshot`), Alex's phone starts from an empty database, joins with **Combine**, and syncs; then Dad's copy is loaded back and syncs too.

**Files:**
- Create: `src/domain/combine.ts`
- Create: `src/db/combine.ts`
- Modify: `src/features/share/joinActions.ts`
- Test (create): `src/domain/combine.test.ts`
- Test (create): `src/features/share/combineJoin.test.ts`

**Interfaces:**
- Consumes: `applyRecords`, `baseKey`, `shareTables`, `IncomingRecord` (`src/db/shares.ts`); `validRow` (`src/db/backupSchema.ts`); `isShareableId`, `rowKey`, `withLocalFields`, `Row` (`src/domain/shareRows.ts`); `dateKey` (`src/domain/dates.ts`); `PendingJoin.pulled` (`{ records, seq, members }`).
- Produces (`src/domain/combine.ts`): `COMBINE_TABLES`, `CombineTable`, `CombineRows` (rows by table), `emptyCombineRows()`, `CombinePlan { keep: {table,row}[]; drop: {table,id}[]; visitPhotos: Map<receivedVisitId, photoIds[]>; orphanPhotos: string[] }`, `planCombine(local, received, gone: Set<"table|id">, sharedPetId) → CombinePlan`.
- Produces (`src/db/combine.ts`): `combineIntoShare(share, pulled, localPetId) → Promise<void>` (call inside a transaction over `shareTables()` after the share row is added; it calls `applyRecords`).
- Produces (`src/features/share/joinActions.ts`): `type JoinMode = 'combine' | 'replace'`; `completeJoin(pending, replacePetId?, mode: JoinMode = 'replace')`.

- [ ] **Step 1: Write the failing tests**

Two new test files: the pure rules, and the join end to end against the fake share server (`mockShareServer`).

**Create `src/domain/combine.test.ts`:**

```ts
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
```

**Create `src/features/share/combineJoin.test.ts`:**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { logPoop } from '../../db/poops';
import { addNote } from '../../db/notes';
import { savePhoto } from '../../db/photos';
import { createVetVisit } from '../../db/vetVisits';
import { completeCareTask, createCareTask } from '../../db/care';
import { pendingSignature } from '../../db/shares';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { completeJoin, findSharedPet } from './joinActions';
import { startSharing } from './shareActions';
import { shareWorkIdle, syncShare } from './syncEngine';

const at = (d: number, h: number) => new Date(2026, 11, d, h, 0).toISOString();
let server: ShareServer;

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob); // fake-indexeddb only keeps real Blobs
  await resetDb();
  server = mockShareServer();
});

afterEach(async () => {
  await shareWorkIdle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const photo = () => savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 1, height: 1 });
type Snapshot = Record<string, unknown[]>;

/** Everything in this phone's database, so one test can be two phones in turn. */
async function snapshot(): Promise<Snapshot> {
  return Object.fromEntries(await Promise.all(db.tables.map(async (t) => [t.name, await t.toArray()])));
}

async function load(snap: Snapshot): Promise<void> {
  await resetDb();
  for (const t of db.tables) {
    await t.clear(); // a fresh database is seeded (food items): the snapshot has its own copy
    const rows = snap[t.name];
    if (rows && rows.length > 0) await t.bulkAdd(rows as never[]);
  }
}

const lastSync = () => server.routeCalls('sync').at(-1)!.body as { changes: { table: string; id: string; row: unknown }[]; notices?: unknown[] };

/** Dad's phone: Noodle with a meal, a poop, a note and a Mist task done once; shared, with an invite code. */
async function dadPhone() {
  const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7, morph: 'Amel' });
  await logFeeding({ petId: noodle.id, at: at(1, 18), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await logPoop({ petId: noodle.id, at: at(2, 8), kind: 'normal' });
  await addNote({ petId: noodle.id, at: at(3, 9), text: 'Dad: shed soon' });
  const mist = await createCareTask({ petId: noodle.id, name: 'Mist', intervalDays: 2 });
  await completeCareTask(mist.id, at(3, 20));
  const invite = await startSharing(noodle.id, 'Dad');
  return { noodle, code: invite.code };
}

/** Alex's phone: their own "Noodle" profile with its photo, a vet visit with a photo, and their own history. */
async function alexPhone() {
  const petPhoto = await photo();
  const noods = await createPet({ name: 'Noods', species: 'Corn Snake', feedingIntervalDays: 10, photoId: petPhoto });
  const dupMeal = await logFeeding({ petId: noods.id, at: at(1, 20), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  const ownPoop = await logPoop({ petId: noods.id, at: at(2, 9), kind: 'runny' });
  const ownNote = await addNote({ petId: noods.id, at: at(4, 9), text: 'Alex: ate well' });
  const visitPhoto = await photo();
  const visit = await createVetVisit({ petId: noods.id, date: '2026-12-05', clinic: 'Exotic Vets', photoIds: [visitPhoto] });
  const mist = await createCareTask({ petId: noods.id, name: 'mist', intervalDays: 3 });
  await completeCareTask(mist.id, at(3, 7)); // same task and day as Dad's: kept once
  const ownDone = await completeCareTask(mist.id, at(4, 7));
  return { noods, petPhoto, dupMeal, ownPoop, ownNote, visit, visitPhoto, mist, ownDone };
}

describe('Combine both', () => {
  it('keeps both histories without duplicates, uses the sharer’s details and this phone’s photos', async () => {
    const dad = await dadPhone();
    await resetDb(); // Alex's phone
    const alex = await alexPhone();
    const pending = await findSharedPet(dad.code, 'Alex');
    expect(await completeJoin(pending, alex.noods.id, 'combine')).toBe(dad.noodle.id);

    expect(await db.pets.get(alex.noods.id)).toBeUndefined();
    expect(await db.pets.get(dad.noodle.id)).toMatchObject({ name: 'Noodle', morph: 'Amel', feedingIntervalDays: 7, photoId: alex.petPhoto });
    expect(await db.feedings.count()).toBe(1); // Alex's same-day pinky was a duplicate
    expect(await db.feedings.get(alex.dupMeal.id)).toBeUndefined();
    expect((await db.poops.toArray()).map((p) => p.kind).sort()).toEqual(['normal', 'runny']);
    expect((await db.notes.toArray()).map((n) => n.text).sort()).toEqual(['Alex: ate well', 'Dad: shed soon']);
    expect(await db.vetVisits.get(alex.visit.id)).toMatchObject({ petId: dad.noodle.id, photoIds: [alex.visitPhoto] });
    expect(await db.photos.count()).toBe(2);
    const tasks = await db.careTasks.toArray();
    expect(tasks.map((t) => t.name)).toEqual(['Mist']); // Alex's "mist" is Dad's task
    expect((await db.careCompletions.toArray()).map((c) => [c.taskId, c.at]).sort()).toEqual([
      [tasks[0]!.id, at(3, 20)],
      [tasks[0]!.id, at(4, 7)],
    ]);
    // Every kept row waits to be sent, with a tombstone base: never a "new" entry.
    for (const [table, id] of [['poops', alex.ownPoop.id], ['notes', alex.ownNote.id], ['vetVisits', alex.visit.id], ['careCompletions', alex.ownDone.id]]) {
      expect(await db.syncBase.get(`${pending.shareId}|${table}|${id}`)).toMatchObject({ json: null });
    }
  });

  it('the next round sends the kept rows with no notification, and the sharer’s phone ends up with both histories', async () => {
    const dad = await dadPhone();
    const dadSnapshot = await snapshot();
    await resetDb(); // Alex's phone
    const alex = await alexPhone();
    const ts = at(4, 10);
    await db.notes.add({ id: 'odd id', petId: alex.noods.id, at: ts, text: 'from an old backup', createdAt: ts, updatedAt: ts });
    const pending = await findSharedPet(dad.code, 'Alex');
    await completeJoin(pending, alex.noods.id, 'combine');
    expect(await pendingSignature()).not.toBe('');

    expect(await syncShare(pending.shareId)).toBe('synced');
    expect(lastSync().changes.map((c) => `${c.table}:${c.id}`).sort()).toEqual(
      [`careCompletions:${alex.ownDone.id}`, `notes:${alex.ownNote.id}`, `poops:${alex.ownPoop.id}`, `vetVisits:${alex.visit.id}`].sort(),
    );
    expect(lastSync()).not.toHaveProperty('notices');
    expect(server.notices.filter((n) => n.from === pending.memberId)).toEqual([]);
    expect(server.row(pending.shareId, 'vetVisits', alex.visit.id)).not.toHaveProperty('photoIds');
    expect(await pendingSignature()).toBe('');
    expect(await db.notes.get('odd id')).toMatchObject({ petId: dad.noodle.id }); // the server would refuse its id: stays here

    // Dad's phone catches up: both histories, Alex's entries marked as Alex's.
    await load(dadSnapshot);
    expect(await syncShare(pending.shareId)).toBe('synced');
    expect((await db.poops.toArray()).map((p) => p.kind).sort()).toEqual(['normal', 'runny']);
    expect((await db.notes.toArray()).map((n) => n.text).sort()).toEqual(['Alex: ate well', 'Dad: shed soon']);
    expect(await db.vetVisits.get(alex.visit.id)).toMatchObject({ clinic: 'Exotic Vets', photoIds: [] });
    expect(await db.careCompletions.count()).toBe(2);
    expect(await db.feedings.count()).toBe(1);
    expect(await db.pets.get(dad.noodle.id)).toMatchObject({ name: 'Noodle', feedingIntervalDays: 7 });
    for (const [table, id] of [['poops', alex.ownPoop.id], ['notes', alex.ownNote.id]]) {
      expect(await db.syncBase.get(`${pending.shareId}|${table}|${id}`)).toMatchObject({ createdBy: pending.memberId });
    }
  });

  it('Use the sharer’s only still replaces', async () => {
    const dad = await dadPhone();
    await resetDb(); // Alex's phone
    const alex = await alexPhone();
    const pending = await findSharedPet(dad.code, 'Alex');
    await completeJoin(pending, alex.noods.id, 'replace');
    expect((await db.notes.toArray()).map((n) => n.text)).toEqual(['Dad: shed soon']);
    expect(await db.vetVisits.count()).toBe(0);
    expect(await db.photos.count()).toBe(1); // the pet photo only
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/domain/combine.test.ts src/features/share/combineJoin.test.ts`
Expected: FAIL. `combine.test.ts` cannot import `./combine`. In `combineJoin.test.ts` the two combine tests fail on their first assertions (the third argument is still ignored, so the join replaces); "Use the sharer’s only still replaces" already passes.

- [ ] **Step 3: Implement**



**Create `src/domain/combine.ts`:**

```ts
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
    case 'sheds':
    case 'measurements':
    case 'vetVisits':
      return JSON.stringify([dayOf(row)]);
    case 'habitatReadings':
      return JSON.stringify([dayOf(row), row.warmC ?? null, row.coolC ?? null, row.humidityPct ?? null]);
    case 'notes':
      return JSON.stringify([dayOf(row), text(row.text)]);
    case 'careTasks':
      return JSON.stringify([text(row.name).toLowerCase()]);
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

      const candidates = pool.get(matchKey(table, row));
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
```

**Create `src/db/combine.ts`:**

```ts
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
 * notification. The caller puts this phone's pet photo on the shared pet.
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
```

**In `src/features/share/joinActions.ts`, replace:**

```ts
import { activeShareFor, applyRecords, shareTables } from '../../db/shares';
import { validRow } from '../../db/backupSchema';
```

**with:**

```ts
import { activeShareFor, applyRecords, shareTables } from '../../db/shares';
import { combineIntoShare } from '../../db/combine';
import { validRow } from '../../db/backupSchema';
```

**In `src/features/share/joinActions.ts`, replace:**

```ts

/**
 * Join (spec §2.4): writes the shared pet with the owner's ids and its history. With `replacePetId`, that local pet's
 * records are deleted first (the owner's data wins) and its photo becomes the shared pet's photo. Returns the pet id.
 */
export function completeJoin(pending: PendingJoin, replacePetId?: string): Promise<string> {
  return exclusive(async () => {
```

**with:**

```ts

/** What happens to the records of the pet a join goes in place of (Plan 7): kept next to the sharer's, or replaced. */
export type JoinMode = 'combine' | 'replace';

/**
 * Join (spec §2.4): writes the shared pet with the owner's ids and its history. With `replacePetId`, that local pet's
 * photo becomes the shared pet's photo, and its records are either deleted first (`replace`: the owner's data wins)
 * or kept next to the owner's (`combine`, Plan 7: duplicates skipped, the owner's pet details win). Returns the pet id.
 */
export function completeJoin(pending: PendingJoin, replacePetId?: string, mode: JoinMode = 'replace'): Promise<string> {
  return exclusive(async () => {
```

**In `src/features/share/joinActions.ts`, replace:**

```ts
        throw new ShareError(`This phone already has a copy of ${pending.petName}. Choose it under "Is this one of your pets?".`);
      }
```

**with:**

```ts
        throw new ShareError(`This phone already has a copy of ${pending.petName}. Choose it under "Is this one of your pets?".`);
      }
      if (replacePetId && mode === 'combine') {
        const photoId = (await db.pets.get(replacePetId))?.photoId;
        await db.shares.where('petId').anyOf([replacePetId, pending.petId]).delete(); // old "stopped" notes
        await db.shares.add(share);
        await combineIntoShare(share, pending.pulled, replacePetId);
        if (photoId && (await db.pets.get(pending.petId))) await db.pets.update(pending.petId, { photoId });
        return;
      }
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/domain/combine.test.ts src/features/share/combineJoin.test.ts`
Expected: PASS (2 files, 9 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 607 tests (100 files), server 74 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/db/combine.ts src/domain/combine.test.ts src/domain/combine.ts src/features/share/combineJoin.test.ts src/features/share/joinActions.ts
git commit -m "feat(share): combine both histories when joining in place of a pet" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 2: Join screen: combine or use the sharer’s records

Spec "Join screen copy (final)". After "Yes, it's my {mine}" a second radio group appears with **Combine with {sharer}'s** selected; the chosen option's explanation shows under it. "Use {sharer}'s only" shows today's replace text and **Export backup**. The existing replace tests now pick "Use Dad's only" first, and the radio checks of the first group look only inside "Is this one of your pets?".

**Files:**
- Modify: `src/features/share/JoinScreen.tsx`
- Modify: `src/features/share/share.css`
- Test (modify): `src/features/share/JoinScreen.test.tsx`

**Interfaces:**
- Consumes: Task 1's `completeJoin(pending, replacePetId?, mode)` and `JoinMode`.
- Produces: the Join screen's second radio group `What about {mine}'s records on this phone?` with `Combine with {sharer}'s` (default) and `Use {sharer}'s only`; the chosen option's text in a `role="note"` element.

- [ ] **Step 1: Write the failing tests**

Two new tests (the combine choice end to end, and "No, add it as a new pet" showing neither option); four existing tests are adjusted.

**In `src/features/share/JoinScreen.test.tsx`, replace:**

```tsx
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
```

**with:**

```tsx
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
```

**In `src/features/share/JoinScreen.test.tsx`, replace:**

```tsx
  return { ...created, petId, code: server.makeCode(created.shareId) };
}
```

**with:**

```tsx
  return { ...created, petId, code: server.makeCode(created.shareId) };
}

/** The labels of the radios in the "Is this one of your pets?" group. */
async function petChoices() {
  const radios = within(await screen.findByRole('radiogroup', { name: 'Is this one of your pets?' })).getAllByRole('radio');
  return { radios, labels: radios.map((r) => r.closest('label')!.textContent) };
}
```

**In `src/features/share/JoinScreen.test.tsx`, replace:**

```tsx
describe('joining in place of a pet already on this phone', () => {
  it('replaces that pet’s records with Dad’s, keeps its photo, and warns first', async () => {
```

**with:**

```tsx
describe('joining in place of a pet already on this phone', () => {
  it('offers Combine with Dad’s first, and Join keeps both histories and this phone’s photo', async () => {
    const dad = dadSharedNoodle();
    const photoId = await savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 1, height: 1 });
    const mine = await createPet({ name: 'Noods', species: 'Corn Snake', feedingIntervalDays: 10, photoId });
    await logFeeding({ petId: mine.id, at: ts, foodItem: 'Rat', quantity: 1, outcome: 'ate' });
    await logFeeding({ petId: mine.id, at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' }); // same day as Dad's
    await addNote({ petId: mine.id, at: ts, text: 'mine' });
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('radio', { name: "Yes, it's my Noods" }));
    expect(screen.getByText("What about Noods's records on this phone?")).toBeInTheDocument();
    const group = screen.getByRole('radiogroup', { name: "What about Noods's records on this phone?" });
    expect(within(group).getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(["Combine with Dad's", "Use Dad's only"]);
    expect(screen.getByRole('radio', { name: "Combine with Dad's" })).toBeChecked();
    expect(screen.getByRole('note')).toHaveTextContent(
      "Your entries and Dad's are kept together. Dad's pet details are used (name, feeding schedule, habitat targets). Your pet photo stays. Entries you both logged on the same day are kept once.",
    );
    expect(screen.queryByRole('button', { name: 'Export backup' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('heading', { name: 'Noodle' })).toBeInTheDocument();
    expect(await db.pets.get(mine.id)).toBeUndefined();
    expect(await db.pets.get(dad.petId)).toMatchObject({ name: 'Noodle', feedingIntervalDays: 7, photoId });
    expect((await db.notes.toArray()).map((n) => [n.text, n.petId])).toEqual([['mine', dad.petId]]);
    expect((await db.feedings.toArray()).map((f) => f.foodItem).sort()).toEqual(['Pinky mouse', 'Rat']);
  });

  it('replaces that pet’s records with Dad’s, keeps its photo, and warns first', async () => {
```

**In `src/features/share/JoinScreen.test.tsx`, replace:**

```tsx
    await user.click(await screen.findByRole('radio', { name: "Yes, it's my Noods" }));
    expect(screen.getByRole('note')).toHaveTextContent("Your Noods's records on this phone will be replaced by Dad's. Your pet photo stays.");
```

**with:**

```tsx
    await user.click(await screen.findByRole('radio', { name: "Yes, it's my Noods" }));
    await user.click(screen.getByRole('radio', { name: "Use Dad's only" }));
    expect(screen.getByRole('note')).toHaveTextContent("Your Noods's records on this phone will be replaced by Dad's. Your pet photo stays.");
```

**In `src/features/share/JoinScreen.test.tsx`, replace:**

```tsx
    await archivePet(old.id);
    await findPet(dad.code);
    const radios = await screen.findAllByRole('radio');
    expect(radios.map((r) => r.closest('label')!.textContent)).toEqual(['No, add it as a new pet', "Yes, it's my noodle"]);
    expect(radios[1]).toBeChecked();
    expect(screen.getByRole('note')).toHaveTextContent('Make a backup first if you want to keep a copy.');
    expect(mine.id).not.toBe(dad.petId);
  });
```

**with:**

```tsx
    await archivePet(old.id);
    const user = await findPet(dad.code);
    const { radios, labels } = await petChoices();
    expect(labels).toEqual(['No, add it as a new pet', "Yes, it's my noodle"]);
    expect(radios[1]).toBeChecked();
    expect(screen.getByRole('radio', { name: "Combine with Dad's" })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: "Use Dad's only" }));
    expect(screen.getByRole('note')).toHaveTextContent('Make a backup first if you want to keep a copy.');
    expect(mine.id).not.toBe(dad.petId);
  });

  it('"No, add it as a new pet" shows neither option', async () => {
    const dad = dadSharedNoodle();
    await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
    const user = await findPet(dad.code);
    expect(await screen.findByRole('radio', { name: "Combine with Dad's" })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'No, add it as a new pet' }));
    expect(screen.queryByRole('radio', { name: "Combine with Dad's" })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: "Use Dad's only" })).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
```

**In `src/features/share/JoinScreen.test.tsx`, replace:**

```tsx
    await findPet(dad.code);
    const radios = await screen.findAllByRole('radio');
    expect(radios.map((r) => r.closest('label')!.textContent)).toEqual(["Yes, it's my Noodle"]);
    expect(radios[0]).toBeChecked();
  });
```

**with:**

```tsx
    await findPet(dad.code);
    const { radios, labels } = await petChoices();
    expect(labels).toEqual(["Yes, it's my Noodle"]);
    expect(radios[0]).toBeChecked();
    expect(screen.getByRole('radio', { name: "Combine with Dad's" })).toBeChecked(); // the choice is offered for a rejoin too
    expect(screen.getByRole('radio', { name: "Use Dad's only" })).not.toBeChecked();
  });
```

**In `src/features/share/JoinScreen.test.tsx`, replace:**

```tsx
    server.remoteSync(dad.shareId, dad.memberId, [{ table: 'vetVisits', id: kept.id, row: shared as never }]);
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    await screen.findByRole('heading', { name: 'Noodle' });
    expect(await db.vetVisits.get(kept.id)).toMatchObject({ clinic: 'Exotic Vets', photoIds: keptPhotos });
```

**with:**

```tsx
    server.remoteSync(dad.shareId, dad.memberId, [{ table: 'vetVisits', id: kept.id, row: shared as never }]);
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('radio', { name: "Use Dad's only" }));
    await user.click(screen.getByRole('button', { name: 'Join' }));
    await screen.findByRole('heading', { name: 'Noodle' });
    expect(await db.vetVisits.get(kept.id)).toMatchObject({ clinic: 'Exotic Vets', photoIds: keptPhotos });
```

**In `src/features/share/JoinScreen.test.tsx`, replace:**

```tsx
    await findPet(dad.code);
    const radios = await screen.findAllByRole('radio');
    expect(radios.map((r) => r.closest('label')!.textContent)).toEqual(['No, add it as a new pet', "Yes, it's my Ziggy"]);
  });
```

**with:**

```tsx
    await findPet(dad.code);
    const { labels } = await petChoices();
    expect(labels).toEqual(['No, add it as a new pet', "Yes, it's my Ziggy"]);
  });
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/features/share/JoinScreen.test.tsx`
Expected: FAIL. 6 of 17 tests fail: there is no "Combine with Dad's" / "Use Dad's only" radio yet.

- [ ] **Step 3: Implement**



**In `src/features/share/JoinScreen.tsx`, replace:**

```tsx
import { ExportBackupButton } from '../backup/ExportBackupButton';
import { cancelJoin, completeJoin, findSharedPet, type PendingJoin } from './joinActions';
import { defaultName, MAX_NAME, shareErrorText } from './shareActions';
```

**with:**

```tsx
import { ExportBackupButton } from '../backup/ExportBackupButton';
import { cancelJoin, completeJoin, findSharedPet, type JoinMode, type PendingJoin } from './joinActions';
import { defaultName, MAX_NAME, shareErrorText } from './shareActions';
```

**In `src/features/share/JoinScreen.tsx`, replace:**

```tsx
  const [choice, setChoice] = useState(NEW);
  const [busy, setBusy] = useState(false);
```

**with:**

```tsx
  const [choice, setChoice] = useState(NEW);
  const [mode, setMode] = useState<JoinMode>('combine');
  const [busy, setBusy] = useState(false);
```

**In `src/features/share/JoinScreen.tsx`, replace:**

```tsx
      if (!pending) return;
      const petId = await completeJoin(pending, choice === NEW ? undefined : choice);
      pendingRef.current = undefined;
```

**with:**

```tsx
      if (!pending) return;
      const petId = await completeJoin(pending, choice === NEW ? undefined : choice, mode);
      pendingRef.current = undefined;
```

**In `src/features/share/JoinScreen.tsx`, replace:**

```tsx
          {replacing && (
            <Card role="note">
              <p style={{ marginTop: 0 }}>
                {`Your ${replacing.name}'s records on this phone will be replaced by ${pending.ownerName}'s. Your pet photo stays.`}
              </p>
              <p className="muted setting-note">Make a backup first if you want to keep a copy.</p>
              <ExportBackupButton />
            </Card>
          )}
```

**with:**

```tsx
          {replacing && (
            <>
              <div className="label">{`What about ${replacing.name}'s records on this phone?`}</div>
              <Card>
                <div className="choice-list" role="radiogroup" aria-label={`What about ${replacing.name}'s records on this phone?`}>
                  <label>
                    <input type="radio" name="mode" value="combine" checked={mode === 'combine'} onChange={() => setMode('combine')} />
                    {`Combine with ${pending.ownerName}'s`}
                  </label>
                  {mode === 'combine' && (
                    <div role="note" className="choice-note">
                      <p className="muted setting-note">
                        {`Your entries and ${pending.ownerName}'s are kept together. ${pending.ownerName}'s pet details are used (name, feeding schedule, habitat targets). Your pet photo stays. Entries you both logged on the same day are kept once.`}
                      </p>
                    </div>
                  )}
                  <label>
                    <input type="radio" name="mode" value="replace" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                    {`Use ${pending.ownerName}'s only`}
                  </label>
                  {mode === 'replace' && (
                    <div role="note" className="choice-note">
                      <p style={{ marginTop: 0 }}>
                        {`Your ${replacing.name}'s records on this phone will be replaced by ${pending.ownerName}'s. Your pet photo stays.`}
                      </p>
                      <p className="muted setting-note">Make a backup first if you want to keep a copy.</p>
                      <ExportBackupButton />
                    </div>
                  )}
                </div>
              </Card>
            </>
          )}
```

**In `src/features/share/share.css`, replace:**

```css
  padding: 8px 0;
}
```

**with:**

```css
  padding: 8px 0;
}
/* Plan 7: the explanation under the chosen "What about …'s records" option. */
.choice-note {
  margin: 0 0 8px 30px;
}
.choice-note .setting-note {
  margin-top: 0;
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/features/share/JoinScreen.test.tsx`
Expected: PASS (1 file, 17 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 609 tests (100 files), server 74 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/features/share/JoinScreen.test.tsx src/features/share/JoinScreen.tsx src/features/share/share.css
git commit -m "feat(share): Join screen asks to combine or use the sharer's records" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 3: Phone checklist and build

Spec "Phone checks (new checklist items 50–52)". Append only; item 46 stays as written (the intro of 50–52 says to pick "Use Dad's only" there).

**Files:**
- Modify: `docs/iphone-checklist.md`


**Interfaces:**
- Consumes: Tasks 1–2. Produces: checklist items 50–52.

- [ ] **Step 1: Append the checklist items**



**Append to the end of `docs/iphone-checklist.md`** (after whatever the file ends with now, keeping one blank line before the new heading):

```markdown
**Combine both when joining (Plan 7).** Run 50–52 with both phones on the new version. Since Plan 7, "Yes, it's my Noodle" also asks **What about Noodle's records on this phone?**, with **Combine with Dad's** selected; for item 46 choose **Use Dad's only** first.

50. **Combine two histories:** on the iPhone, Noodle is shared by Dad (39). On Android, leave the share if Android is in it (46), then make sure Android's own Noodle has entries Dad's doesn't: log a poop and a note there, and log a feeding with the same food and result on the same day as one of Dad's. iPhone → Share → **Make an invite code** → Android → **Join a shared pet** → **Find pet** → **Yes, it's my Noodle**: "What about Noodle's records on this phone?" shows **Combine with Dad's** (selected) with "Your entries and Dad's are kept together. Dad's pet details are used (name, feeding schedule, habitat targets). Your pet photo stays. Entries you both logged on the same day are kept once." and **Use Dad's only** → **Join**. Android's Noodle has Dad's entries and its own, and that day's feeding appears once. Within about a minute the iPhone shows Android's poop and note with an **Alex** chip, and Dad's entries have no chip on the iPhone and a **Dad** chip on Android. The iPhone gets no "Alex logged … for Noodle" notification for these old entries. Noodle's name, feeding schedule and habitat targets on Android are now Dad's.
51. **Combine keeps Android's photos:** after 50, Android's Noodle still has Android's pet photo, and a vet visit Android had before joining still shows its photo (also when Dad had a visit on the same date: Android's photo is then on Dad's visit). The iPhone shows none of Android's photos.
52. **Use Dad's only still replaces:** on Android, leave the share again, log a note there, then join once more (46) choosing **Use Dad's only**: "Your Noodle's records on this phone will be replaced by Dad's. Your pet photo stays." and **Export backup** show under it → **Join**. Android's Noodle now has exactly Dad's records (that note is gone) and still Android's photo.
```

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: `tsc --noEmit` clean, then `vite build` and the PWA step finish without errors (`dist/sw.js` generated).

- [ ] **Step 3: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 609 tests (100 files), server 74 tests (8 files), all passing.

- [ ] **Step 4: Commit**

```bash
git add docs/iphone-checklist.md
git commit -m "docs: phone checks for combining histories on join" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

## Self-review against the spec

- Join screen copy (final): second group, heading, both options, both notes, Export backup under "Use … only", default Combine, offered for a rejoin, not for "No, add it as a new pet" → Task 2.
- Combine step 1 (collect; "All pets" tasks untouched) → Task 1 `readLocalRows` (by `petId`; completions only of the pet's tasks).
- Step 2 (duplicate rules for every table, task mapping, completions after mapping, regurgitations follow feedings, vet photos move) → Task 1 `planCombine` + `combine.test.ts`.
- Step 3 (applyRecords parents first, re-point, delete the old pet row, keep its photo) → Task 1 `combineIntoShare` + `completeJoin`.
- Step 4 (tombstones; next round sends without notifications; joiner's chip on the other phone) → Task 1, tested in `combineJoin.test.ts` ("the next round sends the kept rows with no notification, and the sharer’s phone ends up with both histories").
- Step 5 (rows that would not sync stay local under the shared pet) → Task 1 (the "odd id" note in the same test).
- Not changing: "Use … only" unchanged (Task 1 third test, Task 2 replace and vet-photo tests); no server change; limits unchanged.
- Phone checks 50–52 → Task 3.
