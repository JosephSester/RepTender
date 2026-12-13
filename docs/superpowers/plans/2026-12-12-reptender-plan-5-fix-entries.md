# RepTender Plan 5: Fix a Wrong Entry: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every logged entry can be fixed. Poops, sheds, weights/lengths and habitat readings get **Edit** (date included), like feedings, notes and vet visits already have. Every entry **Delete** happens at once and shows "<Thing> deleted" with **Undo** for 10 seconds instead of "Are you sure?". Tapping a day on the pet profile's calendar opens a **Day sheet** with everything logged that day (Edit, Delete, "Add to this day"), and days with non-feeding entries get a small dot.

**Architecture:** Same layering as Plans 1–4, extending the live app (never rebuilding it). The repositories (`src/db/`) gain four `update…` functions with the same checks as their `log…` twins, and every entry delete returns a `Restore` (`() => Promise<void>`, `src/db/restore.ts`) that puts back exactly what it removed (a feeding's regurgitations and the push-back it cleared; a vet visit's photos). The Undo toast is module state next to the feeding toast in `src/features/reminders/toastStore.ts` (one toast at a time), rendered by `AppShell` above any open sheet; `deleteEntry` (`src/features/undo/`) is what every entry Delete button calls. The four log sheets gain an edit mode and an optional starting date. The Day sheet (`src/features/day/`) builds the day's list from the existing `list…` functions and reuses those sheets plus `EditFeedingSheet`, `NoteSheet` and `VetVisitSheet`. A pure `entryDays` (`src/domain/calendar.ts`) feeds the calendar's dots. **No Dexie schema change, no new dependency, no server change.**

**Tech Stack:** As in Plan 4: Vite 8, React 19, TypeScript 5.9, React Router 7 (HashRouter), Dexie 4 + dexie-react-hooks, date-fns 4, vite-plugin-pwa 2, Vitest 5 + jsdom + Testing Library + fake-indexeddb. **No new packages.**

**Spec:** `docs/superpowers/specs/2026-12-12-reptender-fix-entries-and-sharing-design.md`, **Part 1 only** (§1.1 Edit, §1.2 Delete with Undo, §1.3 Day sheet; read the "Owner decisions" too). Part 2 is Plan 6, written separately; it builds on this plan: it adds a small author chip to `DayEntryRow` (`src/features/day/DaySheet.tsx`) and adds Dexie schema version 3. Background: `docs/superpowers/specs/2026-11-08-reptender-design.md` §5 (screens), §7 rule 4 (push-back) and §11 (errors).

**Validation:** the plan author applied every task's code in order to a fresh clone of `main` (`31a4392`) outside the repo (in `%TEMP%`), with a script that writes every "Create" / "Write the failing tests" / "Replace the whole of" step and applies every "In `<file>`, replace" step (each old text matched exactly once). Every "confirm they fail" step failed as written. After each task `tsc --noEmit` was clean and `npm test` passed: app 456 → 463 → 473 → 481 → 488 → 499 → 502 → 511 tests (84 → 90 files) after Tasks 1–7, server 36 tests (5 files) unchanged. `npm run build` was clean (no chunk-size warning). The final `npm test` passed 3 runs in a row with no act() warnings, no stderr output and no unhandled errors; the date-dependent suites (`src/features/day`, `src/domain/entryDays.test.ts`, `src/db`, `src/features/pets`) also pass with `TZ=UTC` and `TZ=Asia/Tokyo`. Not validated: a real phone (checklist items 33–37, Task 7).

## Global Constraints

- Developer machine: Windows 11, Node v24.13.0, npm 11.6.2. Commands are shell-agnostic `npm`/`npx`/`git` calls.
- Package versions are the ones Plans 1–4 installed. **Do not install or upgrade anything** (app or `server/`).
- **The phone holds real data in Dexie schema version 2. Plan 5 makes no schema change**: never touch `db.version(...)`, add no table or index (Plan 6 adds version 3). Edits and restores use only `get` / `put` / `bulkPut` / `update` / `delete` on the existing tables.
- **No server work.** Nothing in `server/` changes. Backups are unchanged (no new fields).
- Routing: `HashRouter` only. No new routes: the Day sheet is a sheet on the pet profile.
- All date math uses the phone's local time zone and date-fns. An entry with `at` (ISO) belongs to the local day of that time; `date` entries are `yyyy-MM-dd`. Never call `format()` / `toISOString()` on a date that might be invalid; check `isValid` first.
- **Deletes (spec §1.2):** feedings, poops, sheds, measurements, habitat readings, notes and vet visits are deleted at once and offer **Undo** for `TOAST_MS` (10 s). Deleting a **pet** or a **care task** keeps its confirm popup. One toast at a time; a new delete replaces the old Undo toast (the old delete stays done). A restore whose pet no longer exists does nothing.
- Copy, exactly: "<Thing> deleted" with the names Feeding, Poop, Shed, Weight & length entry, Habitat reading, Note, Vet visit; **Undo**; **Edit**; **Delete**; **Delete this entry**; **Save changes**; sheet titles "Edit poop", "Edit shed", "Edit weight & length", "Edit habitat reading"; the Day sheet's title like "Wed, Nov 18"; "Nothing logged on this day."; "Add to this day" with **Feeding**, **Poop**, **Shed**, **Weight**.
- UI vocabulary: `Card`, `Pill`, `Sheet`, `SheetHeader`, `Field`, `DateTimeFields`, `Segmented` (`src/ui/`), and the classes `.btn`, `.btn-danger`, `.btn-ghost`, `.btn-primary`, `.toast`, `.label`, `.muted`, `.row` (`src/ui/*.css`). No new UI library. Text inputs stay at 16px (Plan 5 adds no new kind of input).
- Every one-tap action is guarded against double taps (an in-flight ref or `saving` state set before the first `await`, and `disabled` buttons). Every failure shows an inline `role="alert"` message or, for a failed delete, the existing "Could not delete. Please try again." alert (spec §11).
- Layering: `src/domain/` imports only `date-fns` and other `src/domain/` files. `src/lib/` has no React and no DB. `src/ui/` never imports `src/db/` or `src/features/`. Features may import all of them.
- Tests pass a fixed `now` where a component takes one. A test that stubs anything (`window.confirm`, `window.alert`, timers) restores it (`vi.restoreAllMocks()` in `afterEach`, `mockRestore()`, `vi.useRealTimers()` in `finally`). **A test that starts async work waits for it to finish** (`findBy…`, `vi.waitFor`) before it ends. The toasts are module state: `src/test/setup.ts` hides both after every test (Task 3).
- Windows file names are case-insensitive: never create two files in one folder whose names differ only in case.
- Commits: small and frequent, conventional style (`feat:`, `fix:`, `test:`). Every commit message ends with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Run `npm test` (app **and** server suites) and `npm run typecheck` before every commit. Both must pass.
- **Do not push.** Implementers commit on their branch only. The controller merges to `main` and then pushes as the **JosephSester** account (`GH_TOKEN="$(gh auth token --user JosephSester)" git push`, Git Bash), which deploys the app to GitHub Pages.

## File Structure (new and changed in Plan 5)

```
src/
  db/restore.ts                        Restore, nothingToRestore, EntryTable, deleteRow (Task 1)
  db/poops.ts, sheds.ts,               delete… returns a Restore (Task 1); updatePoop, updateShed,
     measurements.ts, habitat.ts         updateMeasurement, updateHabitatReading + Patch types (Task 2)
  db/notes.ts, vetVisits.ts,           delete… returns a Restore; a vet visit's restore brings its photos,
     feedings.ts                         a feeding's its regurgitations and the push-back it cleared (Task 1)
  domain/calendar.ts                   EntryDayInput, entryDays (Task 6)
  ui/MonthCalendar.tsx, ui/ui.css      dotDays prop, .cal-dot (Task 6)
  ui/toast.css                         toasts above open sheets (Task 3)
  test/setup.ts                        hides both toasts after every test (Task 3)
  app/AppShell.tsx                     + <UndoToast /> (Task 3)
  features/reminders/toastStore.ts     + the Undo toast state; one toast at a time (Task 3)
  features/undo/deleteEntry.ts         ENTRY_NAME, EntryKind, deleteEntry (Task 3)
  features/undo/UndoToast.tsx          "<Thing> deleted" + Undo (Task 3)
  features/pets/subScreen.tsx          confirmDelete removed (Task 3)
  features/poop/, sheds/               LogPoopSheet / LogShedSheet edit mode + date; Edit on history rows (Task 4)
  features/weight/, habitat/           LogMeasurementSheet / LogHabitatSheet edit mode + date; Edit on rows;
                                         Habitat gets a Readings list (Task 5)
  features/notes/NotesScreen.tsx,      Delete with Undo (Task 3)
    vet/VetScreen.tsx, feedings/FeedingHistory.tsx
  features/feedings/LogFeedingSheet.tsx  + date prop (Task 7)
  features/day/dayEntries.ts           DayEntry, DayData, buildDayEntries, loadDayEntries, describeEntry (Task 7)
  features/day/DaySheet.tsx            DaySheet, DayEntryRow (Task 7)
  features/pets/PetProfile.tsx         calendar dots (Task 6); tap a day → DaySheet (Task 7)
docs/iphone-checklist.md               + checks 33–37 (Task 7)
```
Tests sit next to their source as `*.test.ts(x)`.

**Plan steps that edit part of a file** say "In `<file>`, replace" followed by the exact old text and the new text. The old text appears exactly once in the file at that point of the plan. When the old text is only part of a line (a single line that continues in the file), just that part is replaced. A replacement shown as an empty block deletes the old text. All other steps give whole files.

---

### Task 1: Every entry delete returns a restore

Spec §1.2: a delete happens at once, and Undo puts back exactly what was removed. This task changes only the repositories: each entry delete function (feedings, poops, sheds, measurements, habitat readings, notes, vet visits) now returns a `Restore` (`() => Promise<void>`). The screens keep working unchanged (they ignore the return value) until Task 3 adds the Undo toast.

- The five simple tables share one helper, `deleteRow`: it reads the row, deletes it, and its restore `put`s the same row back.
- **Feeding:** deleting a meal also deletes its regurgitations and may clear the pet's `nextFeedingOverride` (spec §7 rule 4, `removeRegurgitations`). The restore puts back the meal, its regurgitations and, only if the delete cleared it, the override value from before. An override the delete left alone is never touched by the restore.
- **Vet visit:** the delete removes its photos; the restore puts back the visit and those photo rows.
- **A restore whose pet no longer exists does nothing** (the pet was deleted in the 10 s window).
- Deleting a row that doesn't exist returns the shared `nothingToRestore`. Task 3 shows no toast for it, so a double-tapped Delete keeps the first Undo.

**Files:**
- Create: `src/db/restore.ts`
- Modify: `src/db/poops.ts`, `src/db/sheds.ts`, `src/db/measurements.ts`, `src/db/habitat.ts`, `src/db/notes.ts`, `src/db/vetVisits.ts`, `src/db/feedings.ts`
- Test: `src/db/restore.test.ts`

**Interfaces:**
- Consumes: `db` (`src/db/db.ts`), `removeRegurgitations` (private, `src/db/feedings.ts`)
- Produces:
  - `src/db/restore.ts`: `type Restore = () => Promise<void>`; `const nothingToRestore: Restore`; `type EntryTable<T extends { id: string }> = Table<T, string, InsertType<T, 'id'>>`; `deleteRow<T extends { id: string; petId: string }>(table: EntryTable<T>, id: string): Promise<Restore>`
  - `deletePoop`, `deleteShed`, `deleteMeasurement`, `deleteHabitatReading`, `deleteNote`, `deleteVetVisit`, `deleteFeeding`: all `(id: string) => Promise<Restore>`

- [ ] **Step 1: Write the failing tests in `src/db/restore.test.ts`**

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { db, resetDb } from './db';
import { createPet, deletePet, getPet } from './pets';
import { deletePoop, logPoop } from './poops';
import { deleteShed, logShed } from './sheds';
import { deleteMeasurement, logMeasurement } from './measurements';
import { deleteHabitatReading, logHabitatReading } from './habitat';
import { addNote, deleteNote } from './notes';
import { createVetVisit, deleteVetVisit } from './vetVisits';
import { deleteFeeding, logFeeding } from './feedings';
import { savePhoto } from './photos';
import { nothingToRestore, type EntryTable, type Restore } from './restore';
import { pushBackOverride } from '../domain/feeding';
import type { Pet } from '../domain/types';

const at = (d: number, h = 18, m = 0) => new Date(2026, 10, d, h, m).toISOString();
let pet: Pet;

beforeEach(async () => {
  await resetDb();
  pet = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
});

async function roundTrip<T extends { id: string }>(table: EntryTable<T>, row: T, remove: (id: string) => Promise<Restore>) {
  const restore = await remove(row.id);
  expect(await table.get(row.id)).toBeUndefined();
  await restore();
  expect(await table.get(row.id)).toEqual(row);
}

describe('deleting an entry returns a restore (spec Part 1 §1.2)', () => {
  it('puts back a poop, shed, measurement, habitat reading and note exactly as they were', async () => {
    const petId = pet.id;
    await roundTrip(db.poops, await logPoop({ petId, at: at(6, 8), kind: 'runny', notes: 'a bit runny' }), deletePoop);
    await roundTrip(
      db.sheds,
      await logShed({ petId, date: '2026-11-04', quality: 'partial', inBlueDate: '2026-10-28', notes: 'tail tip' }),
      deleteShed,
    );
    await roundTrip(db.measurements, await logMeasurement({ petId, date: '2026-11-01', weightG: 42, lengthMm: 457.2 }), deleteMeasurement);
    await roundTrip(db.habitatReadings, await logHabitatReading({ petId, at: at(8, 8, 15), warmC: 31, humidityPct: 52 }), deleteHabitatReading);
    await roundTrip(db.notes, await addNote({ petId, at: at(7, 9), text: 'Hid all day' }), deleteNote);
  });

  it('a restore does nothing once the pet is deleted', async () => {
    const poop = await logPoop({ petId: pet.id, at: at(6, 8), kind: 'normal' });
    const restore = await deletePoop(poop.id);
    await deletePet(pet.id);
    await restore();
    expect(await db.poops.count()).toBe(0);
  });

  it('deleting an entry that is already gone returns nothingToRestore', async () => {
    expect(await deletePoop('missing')).toBe(nothingToRestore);
    expect(await deleteNote('missing')).toBe(nothingToRestore);
    expect(await deleteFeeding('missing')).toBe(nothingToRestore);
    expect(await deleteVetVisit('missing')).toBe(nothingToRestore);
  });

  it('restoring a feeding brings back its regurgitation and the push-back it set', async () => {
    const meal = await logFeeding({
      petId: pet.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
      regurgitated: { foundAt: at(4, 7, 30), pushBackDays: 10 },
    });
    const override = pushBackOverride(new Date(at(4, 7, 30)), pet, 10);
    const [regurgitation] = await db.regurgitations.toArray();
    expect((await getPet(pet.id))!.nextFeedingOverride).toBe(override);

    const restore = await deleteFeeding(meal.id);
    expect(await db.feedings.count()).toBe(0);
    expect(await db.regurgitations.count()).toBe(0);
    expect((await getPet(pet.id))!.nextFeedingOverride).toBeUndefined();

    await restore();
    expect(await db.feedings.get(meal.id)).toEqual(meal);
    expect(await db.regurgitations.toArray()).toEqual([regurgitation]);
    expect((await getPet(pet.id))!.nextFeedingOverride).toBe(override);
  });

  it('restoring a feeding leaves an override the delete did not clear alone', async () => {
    const older = await logFeeding({
      petId: pet.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
      regurgitated: { foundAt: at(4, 7, 30), pushBackDays: 10 },
    });
    await logFeeding({
      petId: pet.id, at: at(8), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
      regurgitated: { foundAt: at(9, 7, 30), pushBackDays: 14 },
    });
    const latest = pushBackOverride(new Date(at(9, 7, 30)), pet, 14);
    const restore = await deleteFeeding(older.id);
    expect((await getPet(pet.id))!.nextFeedingOverride).toBe(latest);
    await restore();
    expect((await getPet(pet.id))!.nextFeedingOverride).toBe(latest);
    expect(await db.feedings.count()).toBe(2);
    expect(await db.regurgitations.count()).toBe(2);
  });

  it('a feeding restore does nothing once the pet is deleted', async () => {
    const meal = await logFeeding({
      petId: pet.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
      regurgitated: { foundAt: at(4), pushBackDays: null },
    });
    const restore = await deleteFeeding(meal.id);
    await deletePet(pet.id);
    await restore();
    expect(await db.feedings.count()).toBe(0);
    expect(await db.regurgitations.count()).toBe(0);
  });

  it('restoring a vet visit brings back its photos', async () => {
    const photoId = await savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 4, height: 3 });
    const photo = await db.photos.get(photoId);
    const visit = await createVetVisit({ petId: pet.id, date: '2026-06-14', reason: 'Wellness exam', photoIds: [photoId] });
    const restore = await deleteVetVisit(visit.id);
    expect(await db.vetVisits.count()).toBe(0);
    expect(await db.photos.count()).toBe(0);
    await restore();
    expect(await db.vetVisits.get(visit.id)).toEqual(visit);
    expect(await db.photos.get(photoId)).toEqual(photo);
  });
});
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `npm run test:app -- src/db/restore.test.ts`
Expected: FAIL: the file can't load, `Failed to resolve import "./restore"` (the module doesn't exist yet).

- [ ] **Step 3: Create `src/db/restore.ts`**

```ts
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
```

- [ ] **Step 4: In `src/db/poops.ts`, replace**

```ts
import { cleanText, newId, nowIso, requireDateTime, ValidationError } from './ids';
```

with:

```ts
import { cleanText, newId, nowIso, requireDateTime, ValidationError } from './ids';
import { deleteRow, type Restore } from './restore';
```

- [ ] **Step 5: In `src/db/poops.ts`, replace**

```ts
export async function deletePoop(id: string): Promise<void> {
  await db.poops.delete(id);
}
```

with:

```ts
/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deletePoop(id: string): Promise<Restore> {
  return deleteRow(db.poops, id);
}
```

- [ ] **Step 6: In `src/db/sheds.ts`, replace**

```ts
import { cleanText, newId, nowIso, requireDateKey, ValidationError } from './ids';
```

with:

```ts
import { cleanText, newId, nowIso, requireDateKey, ValidationError } from './ids';
import { deleteRow, type Restore } from './restore';
```

- [ ] **Step 7: In `src/db/sheds.ts`, replace**

```ts
export async function deleteShed(id: string): Promise<void> {
  await db.sheds.delete(id);
}
```

with:

```ts
/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteShed(id: string): Promise<Restore> {
  return deleteRow(db.sheds, id);
}
```

- [ ] **Step 8: In `src/db/measurements.ts`, replace**

```ts
import { newId, nowIso, requireDateKey, ValidationError } from './ids';
```

with:

```ts
import { newId, nowIso, requireDateKey, ValidationError } from './ids';
import { deleteRow, type Restore } from './restore';
```

- [ ] **Step 9: In `src/db/measurements.ts`, replace**

```ts
export async function deleteMeasurement(id: string): Promise<void> {
  await db.measurements.delete(id);
}
```

with:

```ts
/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteMeasurement(id: string): Promise<Restore> {
  return deleteRow(db.measurements, id);
}
```

- [ ] **Step 10: In `src/db/habitat.ts`, replace**

```ts
import { cleanText, newId, nowIso, requireDateTime, ValidationError } from './ids';
```

with:

```ts
import { cleanText, newId, nowIso, requireDateTime, ValidationError } from './ids';
import { deleteRow, type Restore } from './restore';
```

- [ ] **Step 11: In `src/db/habitat.ts`, replace**

```ts
export async function deleteHabitatReading(id: string): Promise<void> {
  await db.habitatReadings.delete(id);
}
```

with:

```ts
/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteHabitatReading(id: string): Promise<Restore> {
  return deleteRow(db.habitatReadings, id);
}
```

- [ ] **Step 12: In `src/db/notes.ts`, replace**

```ts
import { newId, nowIso, requireDateTime, ValidationError } from './ids';
```

with:

```ts
import { newId, nowIso, requireDateTime, ValidationError } from './ids';
import { deleteRow, type Restore } from './restore';
```

- [ ] **Step 13: In `src/db/notes.ts`, replace**

```ts
export async function deleteNote(id: string): Promise<void> {
  await db.notes.delete(id);
}
```

with:

```ts
/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteNote(id: string): Promise<Restore> {
  return deleteRow(db.notes, id);
}
```

- [ ] **Step 14: In `src/db/vetVisits.ts`, replace**

```ts
import type { VetVisit } from '../domain/types';
import { db } from './db';
import { cleanText, newId, nowIso, requireDateKey, requireDateTime, ValidationError } from './ids';
```

with:

```ts
import type { Photo, VetVisit } from '../domain/types';
import { db } from './db';
import { cleanText, newId, nowIso, requireDateKey, requireDateTime, ValidationError } from './ids';
import { nothingToRestore, type Restore } from './restore';
```

- [ ] **Step 15: In `src/db/vetVisits.ts`, replace**

```ts
export async function deleteVetVisit(id: string): Promise<void> {
  await db.transaction('rw', [db.vetVisits, db.photos], async () => {
    const visit = await db.vetVisits.get(id);
    if (!visit) return;
    await db.photos.bulkDelete(visit.photoIds);
    await db.vetVisits.delete(id);
  });
}
```

with:

```ts
/** Deletes the visit and its photos; the returned restore puts both back (the Undo toast). */
export async function deleteVetVisit(id: string): Promise<Restore> {
  const removed = await db.transaction('rw', [db.vetVisits, db.photos], async () => {
    const visit = await db.vetVisits.get(id);
    if (!visit) return undefined;
    const photos = (await db.photos.bulkGet(visit.photoIds)).filter((p): p is Photo => !!p);
    await db.photos.bulkDelete(visit.photoIds);
    await db.vetVisits.delete(id);
    return { visit, photos };
  });
  if (!removed) return nothingToRestore;
  const { visit, photos } = removed;
  return () =>
    db.transaction('rw', [db.pets, db.vetVisits, db.photos], async () => {
      if (!(await db.pets.get(visit.petId))) return;
      await db.photos.bulkPut(photos);
      await db.vetVisits.put(visit);
    });
}
```

- [ ] **Step 16: In `src/db/feedings.ts`, replace**

```ts
import { newId, nowIso, ValidationError } from './ids';
```

with:

```ts
import { newId, nowIso, ValidationError } from './ids';
import { nothingToRestore, type Restore } from './restore';
```

- [ ] **Step 17: In `src/db/feedings.ts`, replace**

```ts
/**
 * Removes a meal's regurgitations and, per spec §7 rule 4, undoes the push-back override
 * they created (only if the pet's current override is still exactly that push-back).
 * Must run inside a transaction that includes db.pets and db.regurgitations.
 */
async function removeRegurgitations(feedingId: string): Promise<void> {
  const linked = await db.regurgitations.where('feedingId').equals(feedingId).toArray();
  if (linked.length === 0) return;
  const pet = await db.pets.get(linked[0]!.petId);
  if (pet?.nextFeedingOverride) {
    const undone = linked.some(
      (r) => r.pushBackDays && pet.nextFeedingOverride === pushBackOverride(parseISO(r.at), pet, r.pushBackDays),
    );
    if (undone) await db.pets.update(pet.id, { nextFeedingOverride: undefined, updatedAt: nowIso() });
  }
  await db.regurgitations.where('feedingId').equals(feedingId).delete();
}
```

with:

```ts
/**
 * Removes a meal's regurgitations and, per spec §7 rule 4, undoes the push-back override
 * they created (only if the pet's current override is still exactly that push-back).
 * Returns what it removed, so a delete can be undone. Must run inside a transaction that
 * includes db.pets and db.regurgitations.
 */
async function removeRegurgitations(feedingId: string): Promise<{ removed: Regurgitation[]; clearedOverride?: string }> {
  const linked = await db.regurgitations.where('feedingId').equals(feedingId).toArray();
  if (linked.length === 0) return { removed: [] };
  const pet = await db.pets.get(linked[0]!.petId);
  let clearedOverride: string | undefined;
  if (pet?.nextFeedingOverride) {
    const undone = linked.some(
      (r) => r.pushBackDays && pet.nextFeedingOverride === pushBackOverride(parseISO(r.at), pet, r.pushBackDays),
    );
    if (undone) {
      clearedOverride = pet.nextFeedingOverride;
      await db.pets.update(pet.id, { nextFeedingOverride: undefined, updatedAt: nowIso() });
    }
  }
  await db.regurgitations.where('feedingId').equals(feedingId).delete();
  return { removed: linked, clearedOverride };
}
```

- [ ] **Step 18: In `src/db/feedings.ts`, replace**

```ts
export async function deleteFeeding(id: string): Promise<void> {
  await db.transaction('rw', [db.pets, db.feedings, db.regurgitations], async () => {
    await removeRegurgitations(id);
    await db.feedings.delete(id);
  });
}
```

with:

```ts
/**
 * Deletes the meal and its regurgitations. The returned restore puts back the meal, its
 * regurgitations and, only if this delete cleared it, the pet's push-back override.
 */
export async function deleteFeeding(id: string): Promise<Restore> {
  const removed = await db.transaction('rw', [db.pets, db.feedings, db.regurgitations], async () => {
    const feeding = await db.feedings.get(id);
    if (!feeding) {
      await removeRegurgitations(id); // orphans of a meal that is already gone
      return undefined;
    }
    const { removed: regurgitations, clearedOverride } = await removeRegurgitations(id);
    await db.feedings.delete(id);
    return { feeding, regurgitations, clearedOverride };
  });
  if (!removed) return nothingToRestore;
  const { feeding, regurgitations, clearedOverride } = removed;
  return () =>
    db.transaction('rw', [db.pets, db.feedings, db.regurgitations], async () => {
      if (!(await db.pets.get(feeding.petId))) return;
      await db.feedings.put(feeding);
      await db.regurgitations.bulkPut(regurgitations);
      if (clearedOverride) await db.pets.update(feeding.petId, { nextFeedingOverride: clearedOverride, updatedAt: nowIso() });
    });
}
```

- [ ] **Step 19: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0. The existing delete tests (`repos.test.ts`, `poops.test.ts`, the screens' "deletes … after confirmation") still pass: they ignore the returned restore.

- [ ] **Step 20: Commit**

```bash
git add -A
git commit -m "feat: entry deletes return a restore for Undo

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Update functions for poops, sheds, measurements and habitat readings

Spec §1.1: four new repository functions, each with the same validation as its `log…` twin, applied to the entry **as it will be** after the change (so "in blue" stays on or before the shed date, and a measurement or reading keeps at least one value). Each sets `updatedAt` and keeps `id`, `petId` and `createdAt`. A field that is in the patch but empty (`undefined`, or blank text) is removed from the record; a field not in the patch is left as it is. An unknown id throws `"<Thing> <id> not found"` (like `updateNote`). Editing a shed leaves the pet's "in blue" mark alone: only logging a new shed clears it (Plan 2 rule), and an edit of an old shed must not wipe a current mark.

The checks run in small shared helpers so `logX` and `updateX` can't drift apart. Updates read the row in a transaction first: an update with no change must still find the row (Dexie's `update` returns 0 both for "missing" and "nothing changed" in some versions).

**Files:**
- Modify: `src/db/poops.ts`, `src/db/sheds.ts`, `src/db/measurements.ts`, `src/db/habitat.ts`
- Test: `src/db/entryUpdates.test.ts`

**Interfaces:**
- Consumes: `cleanText`, `requireDateKey`, `requireDateTime`, `ValidationError`, `nowIso` (`src/db/ids.ts`)
- Produces:
  - `src/db/poops.ts`: `type PoopPatch = Partial<Pick<Poop, 'at' | 'kind' | 'notes'>>`; `updatePoop(id: string, patch: PoopPatch): Promise<void>`
  - `src/db/sheds.ts`: `type ShedPatch = Partial<Pick<Shed, 'date' | 'quality' | 'inBlueDate' | 'notes'>>`; `updateShed(id: string, patch: ShedPatch): Promise<void>`
  - `src/db/measurements.ts`: `type MeasurementPatch = Partial<Pick<Measurement, 'date' | 'weightG' | 'lengthMm'>>`; `updateMeasurement(id: string, patch: MeasurementPatch): Promise<void>`
  - `src/db/habitat.ts`: `type HabitatReadingPatch = Partial<Pick<HabitatReading, 'at' | 'warmC' | 'coolC' | 'humidityPct'>>`; `updateHabitatReading(id: string, patch: HabitatReadingPatch): Promise<void>`

- [ ] **Step 1: Write the failing tests in `src/db/entryUpdates.test.ts`**

```ts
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
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `npm run test:app -- src/db/entryUpdates.test.ts`
Expected: FAIL: all 10 tests, `TypeError: updatePoop is not a function` (and the same for `updateShed`, `updateMeasurement`, `updateHabitatReading`).

- [ ] **Step 3: In `src/db/poops.ts`, replace**

```ts
export async function logPoop(input: PoopInput): Promise<Poop> {
  requireDateTime(input.at, 'Pick when it happened');
  if (!POOP_KINDS.some((k) => k.value === input.kind)) throw new ValidationError('Pick what it looked like');
```

with:

```ts
export type PoopPatch = Partial<Pick<Poop, 'at' | 'kind' | 'notes'>>;

const checkAt = (at: string): void => requireDateTime(at, 'Pick when it happened');

function checkKind(kind: PoopKind): void {
  if (!POOP_KINDS.some((k) => k.value === kind)) throw new ValidationError('Pick what it looked like');
}

export async function logPoop(input: PoopInput): Promise<Poop> {
  checkAt(input.at);
  checkKind(input.kind);
```

- [ ] **Step 4: In `src/db/poops.ts`, replace**

```ts
/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deletePoop(id: string): Promise<Restore> {
```

with:

```ts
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
```

- [ ] **Step 5: In `src/db/sheds.ts`, replace**

```ts
export async function logShed(input: ShedInput): Promise<Shed> {
  requireDateKey(input.date, 'Pick the shed date');
  const inBlueDate = cleanText(input.inBlueDate);
  if (inBlueDate !== undefined) {
    requireDateKey(inBlueDate, 'Pick the “in blue” date');
    if (inBlueDate > input.date) throw new ValidationError('“In blue” must be on or before the shed date');
  }
  if (!SHED_QUALITIES.some((q) => q.value === input.quality)) throw new ValidationError('Pick how the shed went');
```

with:

```ts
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
```

- [ ] **Step 6: In `src/db/sheds.ts`, replace**

```ts
/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteShed(id: string): Promise<Restore> {
```

with:

```ts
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
```

- [ ] **Step 7: In `src/db/measurements.ts`, replace**

```ts
/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteMeasurement(id: string): Promise<Restore> {
```

with:

```ts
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
```

- [ ] **Step 8: In `src/db/habitat.ts`, replace**

```ts
export async function logHabitatReading(input: HabitatReadingInput): Promise<HabitatReading> {
  requireDateTime(input.at);
  if (input.warmC === undefined && input.coolC === undefined && input.humidityPct === undefined) {
    throw new ValidationError('Enter at least one reading');
  }
  checkTemp(input.warmC, 'Warm side');
  checkTemp(input.coolC, 'Cool side');
  checkHumidity(input.humidityPct);
```

with:

```ts
export type HabitatReadingPatch = Partial<Pick<HabitatReading, 'at' | 'warmC' | 'coolC' | 'humidityPct'>>;

/** A valid time and at least one value, each in range. */
function checkReading(r: Omit<HabitatReadingInput, 'petId'>): void {
  requireDateTime(r.at);
  if (r.warmC === undefined && r.coolC === undefined && r.humidityPct === undefined) {
    throw new ValidationError('Enter at least one reading');
  }
  checkTemp(r.warmC, 'Warm side');
  checkTemp(r.coolC, 'Cool side');
  checkHumidity(r.humidityPct);
}

export async function logHabitatReading(input: HabitatReadingInput): Promise<HabitatReading> {
  checkReading(input);
```

- [ ] **Step 9: In `src/db/habitat.ts`, replace**

```ts
/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteHabitatReading(id: string): Promise<Restore> {
```

with:

```ts
/**
 * Spec Part 1 §1.1: the same checks as logHabitatReading, on the reading as it will be (at least one
 * value remains). A value set to undefined in the patch is removed.
 */
export async function updateHabitatReading(id: string, patch: HabitatReadingPatch): Promise<void> {
  await db.transaction('rw', db.habitatReadings, async () => {
    const r = await db.habitatReadings.get(id);
    if (!r) throw new Error(`Habitat reading ${id} not found`);
    const next = {
      at: patch.at ?? r.at,
      warmC: 'warmC' in patch ? patch.warmC : r.warmC,
      coolC: 'coolC' in patch ? patch.coolC : r.coolC,
      humidityPct: 'humidityPct' in patch ? patch.humidityPct : r.humidityPct,
    };
    checkReading(next);
    await db.habitatReadings.update(id, { ...next, updatedAt: nowIso() });
  });
}

/** Deletes at once; the returned restore puts it back (the Undo toast). */
export function deleteHabitatReading(id: string): Promise<Restore> {
```

- [ ] **Step 10: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0 (the existing `log…` tests still pass: the checks moved into helpers with the same messages).

- [ ] **Step 11: Commit**

```bash
git add -A
git commit -m "feat: update functions for poops, sheds, measurements and habitat readings

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Delete with Undo on every entry screen

Spec §1.2: deleting an entry happens at once, without the "Are you sure?" popup, and a toast "<Thing> deleted" with **Undo** shows for 10 seconds (`TOAST_MS`). Undo runs the restore from Task 1.

- **State:** the Undo toast lives in `src/features/reminders/toastStore.ts` next to the feeding toast, as module state read with `useSyncExternalStore` (same pattern). **One toast at a time:** both toasts sit in the same spot above the tab bar, so showing one hides the other; a new delete replaces the old Undo toast (the old delete stays done). `hideUndoToast(id)` only hides the toast with that id, so a timer or a finished Undo never hides a newer toast.
- **`deleteEntry(kind, remove)`** (`src/features/undo/deleteEntry.ts`) is what every Delete button calls: it runs the delete, then shows "<name> deleted". A delete that found nothing (`nothingToRestore`, a double tap on a row that is already gone) shows no toast, so the first delete's Undo stays. A failed delete shows the same alert `confirmDelete` showed (spec §11) and resolves `false`.
- **`UndoToast`** is rendered by `AppShell` next to `RemindToast`. Both toasts now sit above an open sheet (`.toast` `z-index` 30 → 60; `.sheet-backdrop` is 50), so Undo works while the Day sheet (Task 7) is open, and "Feeding saved" isn't hidden behind it after a feeding added from that sheet. Undo is guarded against double taps; a failed Undo shows "Couldn’t undo. Please try again." (`role="alert"`) and keeps the toast.
- **Screens:** Poop, Sheds, Weight, Notes, Vet visits and Feedings now call `deleteEntry`. `confirmDelete` (`src/features/pets/subScreen.tsx`) and FeedingHistory's own `window.confirm` go away. Deleting a pet (`PetForm`) and a care task (`CareTaskSheet`) keep their confirm popups.
- **Tests:** the shared test setup hides both toasts after every test (module state must never leak into the next test). Each screen's old "deletes … after confirmation" test becomes "deletes at once and Undo brings it back", run through the real app (`renderAt`) so `AppShell`'s toast is there. FeedingHistory shows only the current month, so its test renders the screen with a fixed `now` next to an `UndoToast`.

**Files:**
- Create: `src/features/undo/deleteEntry.ts`, `src/features/undo/UndoToast.tsx`
- Modify: `src/features/reminders/toastStore.ts`, `src/app/AppShell.tsx`, `src/ui/toast.css` (toasts above sheets), `src/test/setup.ts`, `src/features/pets/subScreen.tsx`, `src/features/poop/PoopScreen.tsx`, `src/features/sheds/ShedsScreen.tsx`, `src/features/weight/WeightScreen.tsx`, `src/features/notes/NotesScreen.tsx`, `src/features/vet/VetScreen.tsx`, `src/features/feedings/FeedingHistory.tsx`
- Test: `src/features/undo/UndoToast.test.tsx`; modify `src/features/poop/PoopScreen.test.tsx`, `src/features/sheds/ShedsScreen.test.tsx`, `src/features/weight/WeightScreen.test.tsx`, `src/features/notes/NotesScreen.test.tsx`, `src/features/vet/VetScreen.test.tsx`, `src/features/feedings/FeedingHistory.test.tsx`

**Interfaces:**
- Consumes: `Restore`, `nothingToRestore` (`src/db/restore.ts`, Task 1); the entry delete functions (Task 1)
- Produces:
  - `src/features/reminders/toastStore.ts`: `interface UndoToastState { message: string; restore: Restore; id: number }`; `showUndoToast(message: string, restore: Restore): void`; `hideUndoToast(id?: number): void`; `useUndoToast(): UndoToastState | null` (plus the unchanged `TOAST_MS`, `showRemindToast`, `hideRemindToast`, `useRemindToast`)
  - `src/features/undo/deleteEntry.ts`: `const ENTRY_NAME: { feeding: 'Feeding'; poop: 'Poop'; shed: 'Shed'; measurement: 'Weight & length entry'; reading: 'Habitat reading'; note: 'Note'; vetVisit: 'Vet visit' }`; `type EntryKind = keyof typeof ENTRY_NAME`; `deleteEntry(kind: EntryKind, remove: () => Promise<Restore>): Promise<boolean>`
  - `src/features/undo/UndoToast.tsx`: default export `UndoToast()` (`role="status"`, `aria-label` = the message, buttons **Undo** and **Dismiss**)

- [ ] **Step 1: Write the failing tests in `src/features/undo/UndoToast.test.tsx`**

```tsx
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UndoToast from './UndoToast';
import RemindToast from '../reminders/RemindToast';
import { deleteEntry } from './deleteEntry';
import { showRemindToast, showUndoToast } from '../reminders/toastStore';
import { resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { deletePoop, listPoops, logPoop } from '../../db/poops';
import { renderAt } from '../../test/render';
import type { Pet } from '../../domain/types';

let pet: Pet;

beforeEach(async () => {
  await resetDb();
  pet = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
  await logPoop({ petId: pet.id, at: new Date(2026, 10, 6, 8, 0).toISOString(), kind: 'normal' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Undo toast (spec Part 1 §1.2)', () => {
  it('a delete happens at once, without asking, and Undo puts the entry back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${pet.id}/poop`);
    const [row] = await screen.findAllByRole('article');
    await userEvent.click(within(row!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Poop deleted' });
    expect(confirm).not.toHaveBeenCalled();
    expect(await listPoops(pet.id)).toEqual([]);
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(await screen.findAllByRole('article')).toHaveLength(1);
    expect(await listPoops(pet.id)).toHaveLength(1);
    await vi.waitFor(() => expect(screen.queryByRole('status', { name: 'Poop deleted' })).toBeNull());
  });

  it('hides by itself after 10 seconds, and the delete stays done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const restore = vi.fn(async () => {});
      render(<UndoToast />);
      act(() => showUndoToast('Poop deleted', restore));
      expect(screen.getByRole('status', { name: 'Poop deleted' })).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(9_000);
      });
      expect(screen.getByRole('status', { name: 'Poop deleted' })).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(1_000);
      });
      expect(screen.queryByRole('status', { name: 'Poop deleted' })).toBeNull();
      expect(restore).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Dismiss hides it without undoing', async () => {
    const restore = vi.fn(async () => {});
    render(<UndoToast />);
    act(() => showUndoToast('Note deleted', restore));
    await userEvent.click(within(screen.getByRole('status', { name: 'Note deleted' })).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status', { name: 'Note deleted' })).toBeNull();
    expect(restore).not.toHaveBeenCalled();
  });

  it('shows one toast at a time: a new delete replaces the old one, and Undo restores only the newest', async () => {
    const first = vi.fn(async () => {});
    const second = vi.fn(async () => {});
    render(<UndoToast />);
    act(() => showUndoToast('Poop deleted', first));
    act(() => showUndoToast('Note deleted', second));
    expect(screen.queryByRole('status', { name: 'Poop deleted' })).toBeNull();
    await userEvent.click(within(screen.getByRole('status', { name: 'Note deleted' })).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(() => expect(screen.queryByRole('status', { name: 'Note deleted' })).toBeNull());
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('a double-tapped Delete keeps the first Undo', async () => {
    render(<UndoToast />);
    const [poop] = await listPoops(pet.id);
    await act(async () => {
      await deleteEntry('poop', () => deletePoop(poop!.id));
    });
    await act(async () => {
      await deleteEntry('poop', () => deletePoop(poop!.id)); // already gone: no new toast
    });
    await userEvent.click(within(screen.getByRole('status', { name: 'Poop deleted' })).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listPoops(pet.id)).toHaveLength(1));
  });

  it('a failed delete shows an alert and no toast', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    render(<UndoToast />);
    let deleted: boolean | undefined;
    await act(async () => {
      deleted = await deleteEntry('note', () => Promise.reject(new Error('disk full')));
    });
    expect(deleted).toBe(false);
    expect(alert).toHaveBeenCalledWith('Could not delete. Please try again.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('a failed Undo says so and keeps the toast', async () => {
    render(<UndoToast />);
    act(() => showUndoToast('Shed deleted', () => Promise.reject(new Error('disk full'))));
    await userEvent.click(within(screen.getByRole('status', { name: 'Shed deleted' })).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t undo. Please try again.');
    expect(screen.getByRole('status', { name: 'Shed deleted' })).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled());
  });

  it('the feeding toast and the Undo toast replace each other', async () => {
    render(
      <>
        <RemindToast now={new Date(2026, 10, 8, 9, 0)} />
        <UndoToast />
      </>,
    );
    act(() => showRemindToast(pet.id));
    expect(await screen.findByRole('status', { name: 'Feeding saved' })).toBeInTheDocument();
    act(() => showUndoToast('Poop deleted', async () => {}));
    expect(screen.queryByRole('status', { name: 'Feeding saved' })).toBeNull();
    expect(screen.getByRole('status', { name: 'Poop deleted' })).toBeInTheDocument();
    act(() => showRemindToast(pet.id));
    expect(screen.queryByRole('status', { name: 'Poop deleted' })).toBeNull();
    expect(await screen.findByRole('status', { name: 'Feeding saved' })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: In `src/features/poop/PoopScreen.test.tsx`, replace**

```tsx
  it('deletes an entry after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPoop();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    await vi.waitFor(async () => expect(await listPoops(petId)).toHaveLength(1));
  });
```

with:

```tsx
  it('deletes an entry at once, and Undo brings it back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${petId}/poop`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Poop deleted' });
    expect(await listPoops(petId)).toHaveLength(1);
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listPoops(petId)).toHaveLength(2));
  });
```

- [ ] **Step 3: In `src/features/sheds/ShedsScreen.test.tsx`, replace**

```tsx
  it('deletes a shed after confirmation', async () => {
    await threeSheds();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderSheds();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    await vi.waitFor(async () => expect(await listSheds(petId)).toHaveLength(2));
  });
```

with:

```tsx
  it('deletes a shed at once, and Undo brings it back', async () => {
    await threeSheds();
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${petId}/sheds`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Shed deleted' });
    expect(await listSheds(petId)).toHaveLength(2);
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listSheds(petId)).toHaveLength(3));
  });
```

- [ ] **Step 4: In `src/features/weight/WeightScreen.test.tsx`, replace**

```tsx
  it('deletes an entry after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderWeight();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    await vi.waitFor(async () => expect(await listMeasurements(petId)).toHaveLength(2));
  });
```

with:

```tsx
  it('deletes an entry at once, and Undo brings it back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${petId}/weight`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Weight & length entry deleted' });
    expect(await listMeasurements(petId)).toHaveLength(2);
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listMeasurements(petId)).toHaveLength(3));
  });
```

- [ ] **Step 5: In `src/features/notes/NotesScreen.test.tsx`, replace**

```tsx
  it('deletes a note after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderNotes();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    await vi.waitFor(async () => expect(await listNotes(petId)).toHaveLength(1));
  });
```

with:

```tsx
  it('deletes a note at once, and Undo brings it back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${petId}/notes`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Note deleted' });
    expect(await listNotes(petId)).toHaveLength(1);
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listNotes(petId)).toHaveLength(2));
  });
```

- [ ] **Step 6: In `src/features/vet/VetScreen.test.tsx`, replace**

```tsx
  it('deletes a visit and its photos after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderVet();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    await vi.waitFor(async () => expect(await listVetVisits(petId)).toHaveLength(1));
    expect(await db.photos.count()).toBe(0);
  });
```

with:

```tsx
  it('deletes a visit and its photos at once, and Undo brings both back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${petId}/vet`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Vet visit deleted' });
    expect(await listVetVisits(petId)).toHaveLength(1);
    expect(await db.photos.count()).toBe(0);
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listVetVisits(petId)).toHaveLength(2));
    expect(await db.photos.count()).toBe(1);
  });
```

- [ ] **Step 7: In `src/features/feedings/FeedingHistory.test.tsx`, replace**

```tsx
import FeedingHistory from './FeedingHistory';
```

with:

```tsx
import FeedingHistory from './FeedingHistory';
import UndoToast from '../undo/UndoToast';
```

- [ ] **Step 8: In `src/features/feedings/FeedingHistory.test.tsx`, replace**

```tsx
  it('deletes a feeding after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderHistory();
    const second = (await screen.findAllByRole('article'))[1]!;
    await userEvent.click(within(second).getByRole('button', { name: 'Delete' }));
    await vi.waitFor(async () => expect(await listFeedings(petId)).toHaveLength(1));
  });
```

with:

```tsx
  it('deletes a feeding at once, and Undo brings it back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    render(
      <MemoryRouter initialEntries={[`/pets/${petId}/feedings`]}>
        <Routes>
          <Route path="/pets/:id/feedings" element={<FeedingHistory now={now} />} />
        </Routes>
        <UndoToast />
      </MemoryRouter>,
    );
    const second = (await screen.findAllByRole('article'))[1]!;
    await userEvent.click(within(second).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Feeding deleted' });
    expect(await listFeedings(petId)).toHaveLength(1);
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listFeedings(petId)).toHaveLength(2));
    confirm.mockRestore();
  });
```

- [ ] **Step 9: Run them and confirm they fail**

Run: `npm run test:app -- src/features/undo src/features/poop src/features/sheds src/features/weight src/features/notes src/features/vet/VetScreen.test.tsx src/features/feedings/FeedingHistory.test.tsx`
Expected: FAIL: `UndoToast.test.tsx` and `FeedingHistory.test.tsx` can't load (`Failed to resolve import "./UndoToast"` / `"../undo/UndoToast"`); the five other "deletes … at once" tests time out waiting for the "… deleted" toast (jsdom prints "Not implemented: window.confirm": the screens still ask first, and the unanswered confirm deletes nothing).

- [ ] **Step 10: Replace the whole of `src/features/reminders/toastStore.ts`**

```ts
import { useSyncExternalStore } from 'react';
import type { Restore } from '../../db/restore';

/** How long a toast stays up on its own (the feeding toast and the Undo toast). */
export const TOAST_MS = 10_000;

export interface RemindToastState {
  petId: string;
  /** Changes on every show, so the same pet logged twice restarts the timer. */
  id: number;
}

/** Spec Part 1 §1.2: "<Thing> deleted" with Undo. */
export interface UndoToastState {
  message: string;
  restore: Restore;
  /** Changes on every show, so a second delete restarts the timer. */
  id: number;
}

// One toast at a time: both sit in the same spot above the tab bar, so showing one hides the other.
let remind: RemindToastState | null = null;
let undo: UndoToastState | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Called by LogFeedingSheet after a successful save. */
export function showRemindToast(petId: string): void {
  remind = { petId, id: ++seq };
  undo = null;
  emit();
}

export function hideRemindToast(): void {
  if (!remind) return;
  remind = null;
  emit();
}

/** Called by deleteEntry after a delete. Replaces any earlier Undo toast (that delete stays done). */
export function showUndoToast(message: string, restore: Restore): void {
  undo = { message, restore, id: ++seq };
  remind = null;
  emit();
}

/** Hides the Undo toast; with an id, only if that toast is still the one showing. */
export function hideUndoToast(id?: number): void {
  if (!undo || (id !== undefined && undo.id !== id)) return;
  undo = null;
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRemindToast(): RemindToastState | null {
  return useSyncExternalStore(subscribe, () => remind, () => null);
}

export function useUndoToast(): UndoToastState | null {
  return useSyncExternalStore(subscribe, () => undo, () => null);
}
```

- [ ] **Step 11: Create `src/features/undo/deleteEntry.ts`**

```ts
import { nothingToRestore, type Restore } from '../../db/restore';
import { showUndoToast } from '../reminders/toastStore';

/** What the Undo toast calls each kind of entry: "<name> deleted". */
export const ENTRY_NAME = {
  feeding: 'Feeding',
  poop: 'Poop',
  shed: 'Shed',
  measurement: 'Weight & length entry',
  reading: 'Habitat reading',
  note: 'Note',
  vetVisit: 'Vet visit',
} as const;

export type EntryKind = keyof typeof ENTRY_NAME;

/**
 * Spec Part 1 §1.2: deletes at once (no "Are you sure?") and shows "<Thing> deleted" with Undo.
 * A delete that found nothing (a double tap on a row that is already gone) shows no toast, so the
 * first delete's Undo stays. A failed delete shows an alert instead of failing silently (spec §11).
 * Resolves true when the entry was deleted (or was already gone).
 */
export async function deleteEntry(kind: EntryKind, remove: () => Promise<Restore>): Promise<boolean> {
  let restore: Restore;
  try {
    restore = await remove();
  } catch {
    window.alert('Could not delete. Please try again.');
    return false;
  }
  if (restore !== nothingToRestore) showUndoToast(`${ENTRY_NAME[kind]} deleted`, restore);
  return true;
}
```

- [ ] **Step 12: Create `src/features/undo/UndoToast.tsx`**

```tsx
import { useEffect, useRef, useState } from 'react';
import { hideUndoToast, TOAST_MS, useUndoToast } from '../reminders/toastStore';

/** Spec Part 1 §1.2: "<Thing> deleted" with Undo for TOAST_MS. Rendered by AppShell, above any open sheet. */
export default function UndoToast() {
  const toast = useUndoToast();
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);

  const toastId = toast?.id;
  useEffect(() => setError(undefined), [toastId]); // a new toast starts without the last toast's error

  useEffect(() => {
    if (toastId === undefined || restoring) return;
    const id = window.setTimeout(() => hideUndoToast(toastId), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toastId, restoring]);

  if (!toast) return null;

  const undo = async () => {
    if (inFlight.current) return; // a double tap must not run the restore twice
    inFlight.current = true;
    setRestoring(true);
    setError(undefined);
    try {
      await toast.restore();
      hideUndoToast(toast.id);
    } catch {
      setError('Couldn’t undo. Please try again.');
    } finally {
      inFlight.current = false;
      setRestoring(false);
    }
  };

  return (
    <div className="toast" role="status" aria-label={toast.message}>
      <div className="grow">
        <b>{toast.message}</b>
        {error && <div role="alert" className="toast-sub">{error}</div>}
      </div>
      <button type="button" className="btn" disabled={restoring} onClick={undo}>
        Undo
      </button>
      <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => hideUndoToast(toast.id)}>
        ✕
      </button>
    </div>
  );
}
```

- [ ] **Step 13: Replace the whole of `src/app/AppShell.tsx`**

```tsx
import { Outlet } from 'react-router-dom';
import { TabBar } from './TabBar';
import RemindToast from '../features/reminders/RemindToast';
import UndoToast from '../features/undo/UndoToast';

export default function AppShell() {
  return (
    <div className="shell">
      <main className="screen">
        <Outlet />
      </main>
      <TabBar />
      <RemindToast />
      <UndoToast />
    </div>
  );
}
```

- [ ] **Step 14: In `src/ui/toast.css`, replace**

```css
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
  z-index: 30;
}
```

with:

```css
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
  /* Plan 5: above an open sheet (.sheet-backdrop is 50), so Undo works while the Day sheet is open. */
  z-index: 60;
}
```

- [ ] **Step 15: Replace the whole of `src/test/setup.ts`**

```ts
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { hideRemindToast, hideUndoToast } from '../features/reminders/toastStore';

afterEach(() => {
  cleanup();
  // The toasts are module state: never leak one into the next test (after cleanup, so nothing re-renders).
  hideRemindToast();
  hideUndoToast();
});

// jsdom has no matchMedia; ThemeSync and the theme helpers need it.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    }) as unknown as MediaQueryList;
}
```

- [ ] **Step 16: In `src/features/pets/subScreen.tsx`, replace**

```tsx

/** Asks first, then deletes; a failed delete shows an alert instead of failing silently (spec §11). */
export async function confirmDelete(what: string, remove: () => Promise<unknown>): Promise<void> {
  if (!window.confirm(`Delete this ${what}? This can’t be undone.`)) return;
  try {
    await remove();
  } catch {
    window.alert('Could not delete. Please try again.');
  }
}
```

with nothing (delete it):

```tsx
```

- [ ] **Step 17: In `src/features/poop/PoopScreen.tsx`, replace**

```tsx
import { confirmDelete, PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
```

with:

```tsx
import { PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
import { deleteEntry } from '../undo/deleteEntry';
```

- [ ] **Step 18: In `src/features/poop/PoopScreen.tsx`, replace**

```tsx
onClick={() => confirmDelete('poop entry', () => deletePoop(p.id))}
```

with:

```tsx
onClick={() => deleteEntry('poop', () => deletePoop(p.id))}
```

- [ ] **Step 19: In `src/features/sheds/ShedsScreen.tsx`, replace**

```tsx
import { confirmDelete, PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
```

with:

```tsx
import { PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
import { deleteEntry } from '../undo/deleteEntry';
```

- [ ] **Step 20: In `src/features/sheds/ShedsScreen.tsx`, replace**

```tsx
onClick={() => confirmDelete('shed', () => deleteShed(s.id))}
```

with:

```tsx
onClick={() => deleteEntry('shed', () => deleteShed(s.id))}
```

- [ ] **Step 21: In `src/features/weight/WeightScreen.tsx`, replace**

```tsx
import { confirmDelete, PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
```

with:

```tsx
import { PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
import { deleteEntry } from '../undo/deleteEntry';
```

- [ ] **Step 22: In `src/features/weight/WeightScreen.tsx`, replace**

```tsx
onClick={() => confirmDelete('entry', () => deleteMeasurement(m.id))}
```

with:

```tsx
onClick={() => deleteEntry('measurement', () => deleteMeasurement(m.id))}
```

- [ ] **Step 23: In `src/features/notes/NotesScreen.tsx`, replace**

```tsx
import { confirmDelete, PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
```

with:

```tsx
import { PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
import { deleteEntry } from '../undo/deleteEntry';
```

- [ ] **Step 24: In `src/features/notes/NotesScreen.tsx`, replace**

```tsx
onClick={() => confirmDelete('note', () => deleteNote(n.id))}
```

with:

```tsx
onClick={() => deleteEntry('note', () => deleteNote(n.id))}
```

- [ ] **Step 25: In `src/features/vet/VetScreen.tsx`, replace**

```tsx
import { confirmDelete, PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
```

with:

```tsx
import { PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
import { deleteEntry } from '../undo/deleteEntry';
```

- [ ] **Step 26: In `src/features/vet/VetScreen.tsx`, replace**

```tsx
onClick={() => confirmDelete('vet visit', () => deleteVetVisit(v.id))}
```

with:

```tsx
onClick={() => deleteEntry('vetVisit', () => deleteVetVisit(v.id))}
```

- [ ] **Step 27: In `src/features/feedings/FeedingHistory.tsx`, replace**

```tsx
import EditFeedingSheet from './EditFeedingSheet';
```

with:

```tsx
import EditFeedingSheet from './EditFeedingSheet';
import { deleteEntry } from '../undo/deleteEntry';
```

- [ ] **Step 28: In `src/features/feedings/FeedingHistory.tsx`, replace**

```tsx
  async function onDelete(f: Feeding) {
    if (!window.confirm('Delete this feeding? This can’t be undone.')) return;
    await deleteFeeding(f.id);
  }

```

with nothing (delete it):

```tsx
```

- [ ] **Step 29: In `src/features/feedings/FeedingHistory.tsx`, replace**

```tsx
<button type="button" className="btn btn-danger" onClick={() => onDelete(f)}>Delete</button>
```

with:

```tsx
<button type="button" className="btn btn-danger" onClick={() => deleteEntry('feeding', () => deleteFeeding(f.id))}>
              Delete
            </button>
```

- [ ] **Step 30: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0. `grep -rn "confirmDelete\|window.confirm" src --include=*.tsx` now finds only `PetForm.tsx` (archive and delete a pet) and `CareTaskSheet.tsx` (remove a care task).

- [ ] **Step 31: Commit**

```bash
git add -A
git commit -m "feat: delete entries at once with an Undo toast

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Edit poops and sheds

Spec §1.1: the Log poop and Log shed sheets gain an **edit mode** and an optional **starting date**.

- **Edit mode:** given an existing entry (`poop` / `shed` prop), the sheet opens filled in, is titled "Edit poop" / "Edit shed" (the dialog's name and the header), saves with `updatePoop` / `updateShed` ("Save changes"), and shows a **Delete this entry** button (`btn-ghost btn-danger`) that deletes with Undo (`deleteEntry`, Task 3) and closes the sheet. Changing the date or time moves the entry. Emptying the notes or the "in blue" day removes them.
- **Starting date:** a new entry can start on a given day (`date`, yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons (Task 7). The time stays the current time. A new shed only pre-fills the pet's "in blue" day when it is on or before the starting day (a backfilled shed shouldn't start with a later blue day and its warning).
- **Screens:** each history row on Poop and Sheds gets **Edit** next to **Delete**; the two buttons move to their own line under the entry (like Notes and Feedings) so the row still fits a phone. The screen keeps one sheet state: `Poop | 'new' | null` (like `NotesScreen`).

**Files:**
- Modify: `src/features/poop/LogPoopSheet.tsx` (whole file), `src/features/poop/PoopScreen.tsx`, `src/features/sheds/LogShedSheet.tsx` (whole file), `src/features/sheds/ShedsScreen.tsx`
- Test: `src/features/poop/PoopScreen.test.tsx`, `src/features/sheds/ShedsScreen.test.tsx`

**Interfaces:**
- Consumes: `updatePoop`, `updateShed` (Task 2); `deletePoop`, `deleteShed` (Task 1); `deleteEntry` (Task 3)
- Produces:
  - `LogPoopSheet` props: `{ pet: Pet; open: boolean; onClose: () => void; now?: Date; poop?: Poop; date?: string }`
  - `LogShedSheet` props: `{ pet: Pet; open: boolean; onClose: () => void; now?: Date; shed?: Shed; date?: string }`
  - In edit mode: dialog names "Edit poop" / "Edit shed", submit button "Save changes", button "Delete this entry"

- [ ] **Step 1: In `src/features/poop/PoopScreen.test.tsx`, replace**

```tsx
import PoopScreen from './PoopScreen';
import { resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
```

with:

```tsx
import PoopScreen from './PoopScreen';
import LogPoopSheet from './LogPoopSheet';
import { resetDb } from '../../db/db';
import { createPet, getPet } from '../../db/pets';
```

- [ ] **Step 2: In `src/features/poop/PoopScreen.test.tsx`, replace**

```tsx
  it('is routed at /pets/:id/poop', async () => {
```

with:

```tsx
  it('edits an entry: the sheet opens filled in, and the date and kind can change', async () => {
    renderPoop();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit poop' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-11-06');
    expect(within(sheet).getByLabelText('Time')).toHaveValue('08:00');
    expect(within(sheet).getByRole('radio', { name: 'Normal' })).toHaveAttribute('aria-checked', 'true');
    expect(within(sheet).getByLabelText('Notes')).toHaveValue('Big one');
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Runny' }));
    fireEvent.change(within(sheet).getByLabelText('Date'), { target: { value: '2026-11-05' } });
    await userEvent.clear(within(sheet).getByLabelText('Notes'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const poops = await listPoops(petId);
    expect(poops).toHaveLength(2);
    expect(poops.at(-1)).toMatchObject({ kind: 'runny', at: new Date(2026, 10, 5, 8, 0).toISOString() });
    expect(poops.at(-1)!.notes).toBeUndefined();
  });

  it('"Delete this entry" in the edit sheet deletes it, with Undo', async () => {
    renderAt(`/pets/${petId}/poop`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Edit poop' })).getByRole('button', { name: 'Delete this entry' }));
    const toast = await screen.findByRole('status', { name: 'Poop deleted' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await listPoops(petId)).toHaveLength(1);
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listPoops(petId)).toHaveLength(2));
  });

  it('a starting date opens the log sheet on that day', async () => {
    const pet = (await getPet(petId))!;
    const onClose = vi.fn();
    render(<LogPoopSheet pet={pet} open date="2026-10-30" now={now} onClose={onClose} />);
    const sheet = screen.getByRole('dialog', { name: 'Log poop' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-10-30');
    expect(within(sheet).getByLabelText('Time')).toHaveValue('09:00');
    expect(within(sheet).queryByRole('button', { name: 'Delete this entry' })).toBeNull();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save poop' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await listPoops(petId)).toContainEqual(
      expect.objectContaining({ at: new Date(2026, 9, 30, 9, 0).toISOString(), kind: 'normal' }),
    );
  });

  it('is routed at /pets/:id/poop', async () => {
```

- [ ] **Step 3: In `src/features/sheds/ShedsScreen.test.tsx`, replace**

```tsx
import ShedsScreen from './ShedsScreen';
```

with:

```tsx
import ShedsScreen from './ShedsScreen';
import LogShedSheet from './LogShedSheet';
```

- [ ] **Step 4: In `src/features/sheds/ShedsScreen.test.tsx`, replace**

```tsx
  it('is routed at /pets/:id/sheds', async () => {
```

with:

```tsx
  it('edits a shed: the sheet opens filled in; an emptied blue day is removed', async () => {
    await threeSheds();
    renderSheds();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit shed' });
    expect(within(sheet).getByLabelText('Shed date')).toHaveValue('2026-10-21');
    expect(within(sheet).getByLabelText('Went into blue')).toHaveValue('2026-10-14');
    expect(within(sheet).getByRole('radio', { name: 'Complete' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Stuck' }));
    fireEvent.change(within(sheet).getByLabelText('Shed date'), { target: { value: '2026-10-22' } });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Clear blue date' }));
    await userEvent.type(within(sheet).getByLabelText('Notes'), 'Retained eye caps');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const sheds = await listSheds(petId);
    expect(sheds).toHaveLength(3);
    expect(sheds.at(-1)).toMatchObject({ date: '2026-10-22', quality: 'stuck', notes: 'Retained eye caps' });
    expect(sheds.at(-1)!.inBlueDate).toBeUndefined();
  });

  it('a blue day after the edited shed date shows the save error', async () => {
    await threeSheds();
    renderSheds();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit shed' });
    fireEvent.change(within(sheet).getByLabelText('Shed date'), { target: { value: '2026-10-10' } });
    expect(within(sheet).getByText(/The blue date is after the shed date/)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('“In blue” must be on or before the shed date');
    expect((await listSheds(petId)).at(-1)!.date).toBe('2026-10-21');
  });

  it('"Delete this entry" in the edit sheet deletes the shed, with Undo', async () => {
    await threeSheds();
    renderAt(`/pets/${petId}/sheds`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Edit shed' })).getByRole('button', { name: 'Delete this entry' }));
    const toast = await screen.findByRole('status', { name: 'Shed deleted' });
    expect(await listSheds(petId)).toHaveLength(2);
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listSheds(petId)).toHaveLength(3));
  });

  it('a starting date opens the log sheet on that day; a later blue mark is not pre-filled', async () => {
    await markInBlue(petId, '2026-11-04');
    const pet = (await getPet(petId))!;
    const onClose = vi.fn();
    render(<LogShedSheet pet={pet} open date="2026-10-30" now={now} onClose={onClose} />);
    const sheet = screen.getByRole('dialog', { name: 'Log shed' });
    expect(within(sheet).getByLabelText('Shed date')).toHaveValue('2026-10-30');
    expect(within(sheet).getByLabelText('Went into blue')).toHaveValue('');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save shed' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await listSheds(petId))[0]).toMatchObject({ date: '2026-10-30', quality: 'complete' });
    expect((await getPet(petId))!.inBlueSince).toBe('2026-11-04'); // a backfilled shed leaves the mark alone
  });

  it('is routed at /pets/:id/sheds', async () => {
```

- [ ] **Step 5: In `src/features/sheds/ShedsScreen.test.tsx`, replace**

```tsx
import { listSheds, logShed } from '../../db/sheds';
```

with:

```tsx
import { listSheds, logShed, markInBlue } from '../../db/sheds';
```

- [ ] **Step 6: Run them and confirm they fail**

Run: `npm run test:app -- src/features/poop src/features/sheds`
Expected: FAIL: the 7 new tests. The edit and "Delete this entry" tests can't find an **Edit** button; the starting-date tests find today's date (`2026-11-08`) instead of `2026-10-30`.

- [ ] **Step 7: Replace the whole of `src/features/poop/LogPoopSheet.tsx`**

```tsx
import { useState, type FormEvent } from 'react';
import { format, parseISO } from 'date-fns';
import type { Pet, Poop, PoopKind } from '../../domain/types';
import { combineDateTime, dateKey } from '../../domain/dates';
import { POOP_KINDS } from '../../domain/poop';
import { deletePoop, logPoop, updatePoop } from '../../db/poops';
import { saveErrorText } from '../../db/ids';
import { Sheet } from '../../ui/Sheet';
import { Segmented } from '../../ui/Segmented';
import { DateTimeFields, Field } from '../../ui/Field';
import { SheetHeader } from '../../ui/SheetHeader';
import { deleteEntry } from '../undo/deleteEntry';

interface Props {
  pet: Pet;
  open: boolean;
  onClose: () => void;
  now?: Date;
  /** Edit this entry (spec Part 1 §1.1): the sheet opens filled in and can delete it. */
  poop?: Poop;
  /** A new entry starts on this day (yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons. */
  date?: string;
}

export default function LogPoopSheet(props: Props) {
  if (!props.open) return null;
  return <PoopForm {...props} />;
}

function PoopForm({ pet, onClose, now: fixedNow, poop, date: startDate }: Props) {
  const [start] = useState(() => (poop ? parseISO(poop.at) : (fixedNow ?? new Date())));
  const [date, setDate] = useState(poop ? dateKey(start) : (startDate ?? dateKey(start)));
  const [time, setTime] = useState(format(start, 'HH:mm'));
  const [kind, setKind] = useState<PoopKind>(poop?.kind ?? 'normal');
  const [notes, setNotes] = useState(poop?.notes ?? '');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const at = combineDateTime(date, time);
  const title = poop ? 'Edit poop' : 'Log poop';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!at || saving) return;
    setError(undefined);
    setSaving(true);
    try {
      if (poop) await updatePoop(poop.id, { at: at.toISOString(), kind, notes });
      else await logPoop({ petId: pet.id, at: at.toISOString(), kind, notes });
      onClose();
    } catch (err) {
      setError(saveErrorText(err));
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!poop || saving) return;
    setSaving(true);
    if (await deleteEntry('poop', () => deletePoop(poop.id))) onClose();
    else setSaving(false);
  }

  return (
    <Sheet open onClose={onClose} title={title}>
      <form onSubmit={onSubmit} noValidate>
        <SheetHeader photoId={pet.photoId} species={pet.species} title={poop ? title : 'Poop'} subtitle={pet.name} />
        {error && <div role="alert" className="form-error">{error}</div>}
        <div className="label">What did it look like?</div>
        <Segmented label="Kind" options={POOP_KINDS} value={kind} onChange={setKind} />
        <div className="label">When</div>
        <DateTimeFields date={date} time={time} onDate={setDate} onTime={setTime} />
        <Field label="Notes" stack>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <button type="submit" className="btn-primary" disabled={saving || !at}>
          {poop ? 'Save changes' : 'Save poop'}
        </button>
        {poop && (
          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 8 }} disabled={saving} onClick={onDelete}>
            Delete this entry
          </button>
        )}
      </form>
    </Sheet>
  );
}
```

- [ ] **Step 8: In `src/features/poop/PoopScreen.tsx`, replace**

```tsx
import type { PoopKind } from '../../domain/types';
```

with:

```tsx
import type { Poop, PoopKind } from '../../domain/types';
```

- [ ] **Step 9: In `src/features/poop/PoopScreen.tsx`, replace**

```tsx
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<PoopKind>('normal');
```

with:

```tsx
  const [sheet, setSheet] = useState<Poop | 'new' | null>(null);
  const [kind, setKind] = useState<PoopKind>('normal');
```

- [ ] **Step 10: In `src/features/poop/PoopScreen.tsx`, replace**

```tsx
      <SubScreenHeader pet={pet} title="Poop log" addLabel="Log poop" onAdd={() => setAdding(true)} />
```

with:

```tsx
      <SubScreenHeader pet={pet} title="Poop log" addLabel="Log poop" onAdd={() => setSheet('new')} />
```

- [ ] **Step 11: In `src/features/poop/PoopScreen.tsx`, replace**

```tsx
              <Pill tone={KIND_TONE[p.kind]}>{poopKindLabel(p.kind)}</Pill>
              <button type="button" className="btn btn-danger" onClick={() => deleteEntry('poop', () => deletePoop(p.id))}>
                Delete
              </button>
            </div>
          </Card>
        );
      })}

      <LogPoopSheet pet={pet} open={adding} onClose={() => setAdding(false)} now={now} />
```

with:

```tsx
              <Pill tone={KIND_TONE[p.kind]}>{poopKindLabel(p.kind)}</Pill>
            </div>
            <div className="row" style={{ marginTop: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setSheet(p)}>Edit</button>
              <button type="button" className="btn btn-danger" onClick={() => deleteEntry('poop', () => deletePoop(p.id))}>
                Delete
              </button>
            </div>
          </Card>
        );
      })}

      <LogPoopSheet
        pet={pet}
        open={sheet !== null}
        poop={sheet === 'new' || sheet === null ? undefined : sheet}
        onClose={() => setSheet(null)}
        now={now}
      />
```

- [ ] **Step 12: Replace the whole of `src/features/sheds/LogShedSheet.tsx`**

```tsx
import { useState, type FormEvent } from 'react';
import type { Pet, Shed, ShedQuality } from '../../domain/types';
import { dateKey, isDateKey } from '../../domain/dates';
import { SHED_QUALITIES } from '../../domain/sheds';
import { deleteShed, logShed, updateShed } from '../../db/sheds';
import { saveErrorText } from '../../db/ids';
import { Sheet } from '../../ui/Sheet';
import { Segmented } from '../../ui/Segmented';
import { ClearButton, Field } from '../../ui/Field';
import { SheetHeader } from '../../ui/SheetHeader';
import { deleteEntry } from '../undo/deleteEntry';

interface Props {
  pet: Pet;
  open: boolean;
  onClose: () => void;
  now?: Date;
  /** Edit this shed (spec Part 1 §1.1): the sheet opens filled in and can delete it. */
  shed?: Shed;
  /** A new shed starts on this day (yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons. */
  date?: string;
}

export default function LogShedSheet(props: Props) {
  if (!props.open) return null;
  return <ShedForm {...props} />;
}

/** A new shed starts with the pet's "in blue" day, unless that day is after the shed's starting day. */
function startingBlue(pet: Pet, startDate: string | undefined): string {
  const blue = pet.inBlueSince ?? '';
  return startDate !== undefined && blue > startDate ? '' : blue;
}

function ShedForm({ pet, onClose, now: fixedNow, shed, date: startDate }: Props) {
  const [now] = useState(() => fixedNow ?? new Date());
  const [date, setDate] = useState(shed?.date ?? startDate ?? dateKey(now));
  const [quality, setQuality] = useState<ShedQuality>(shed?.quality ?? 'complete');
  const [inBlue, setInBlue] = useState(shed ? (shed.inBlueDate ?? '') : startingBlue(pet, startDate));
  const [notes, setNotes] = useState(shed?.notes ?? '');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const valid = isDateKey(date) && (inBlue === '' || isDateKey(inBlue));
  const blueAfterShed = isDateKey(date) && isDateKey(inBlue) && inBlue > date;
  const title = shed ? 'Edit shed' : 'Log shed';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!valid || saving) return;
    setError(undefined);
    setSaving(true);
    try {
      if (shed) await updateShed(shed.id, { date, quality, inBlueDate: inBlue, notes });
      else await logShed({ petId: pet.id, date, quality, inBlueDate: inBlue || undefined, notes });
      onClose();
    } catch (err) {
      setError(saveErrorText(err));
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!shed || saving) return;
    setSaving(true);
    if (await deleteEntry('shed', () => deleteShed(shed.id))) onClose();
    else setSaving(false);
  }

  return (
    <Sheet open onClose={onClose} title={title}>
      <form onSubmit={onSubmit} noValidate>
        <SheetHeader photoId={pet.photoId} species={pet.species} title={shed ? title : 'Shed'} subtitle={pet.name} />
        {error && <div role="alert" className="form-error">{error}</div>}
        <Field label="Shed date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="label">How did it go?</div>
        <Segmented label="Quality" options={SHED_QUALITIES} value={quality} onChange={setQuality} />
        <Field label="Went into blue">
          <input type="date" value={inBlue} onChange={(e) => setInBlue(e.target.value)} />
        </Field>
        {inBlue !== '' && <ClearButton label="Clear blue date" onClick={() => setInBlue('')} />}
        <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>Optional: the day its eyes turned cloudy.</div>
        {blueAfterShed && (
          <div className="form-error">The blue date is after the shed date. Pick an earlier day, or tap Clear blue date.</div>
        )}
        <Field label="Notes" stack>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <button type="submit" className="btn-primary" disabled={saving || !valid}>
          {shed ? 'Save changes' : 'Save shed'}
        </button>
        {shed && (
          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 8 }} disabled={saving} onClick={onDelete}>
            Delete this entry
          </button>
        )}
      </form>
    </Sheet>
  );
}
```

- [ ] **Step 13: In `src/features/sheds/ShedsScreen.tsx`, replace**

```tsx
import type { ShedQuality } from '../../domain/types';
```

with:

```tsx
import type { Shed, ShedQuality } from '../../domain/types';
```

- [ ] **Step 14: In `src/features/sheds/ShedsScreen.tsx`, replace**

```tsx
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();
```

with:

```tsx
  const [sheet, setSheet] = useState<Shed | 'new' | null>(null);
  const [error, setError] = useState<string>();
```

- [ ] **Step 15: In `src/features/sheds/ShedsScreen.tsx`, replace**

```tsx
      <SubScreenHeader pet={pet} title="Sheds" addLabel="Log shed" onAdd={() => setAdding(true)} />
```

with:

```tsx
      <SubScreenHeader pet={pet} title="Sheds" addLabel="Log shed" onAdd={() => setSheet('new')} />
```

- [ ] **Step 16: In `src/features/sheds/ShedsScreen.tsx`, replace**

```tsx
            <Pill tone={QUALITY_TONE[s.quality]}>{shedQualityLabel(s.quality)}</Pill>
            <button type="button" className="btn btn-danger" onClick={() => deleteEntry('shed', () => deleteShed(s.id))}>
              Delete
            </button>
          </div>
        </Card>
      ))}

      <LogShedSheet pet={pet} open={adding} onClose={() => setAdding(false)} now={fixedNow} />
```

with:

```tsx
            <Pill tone={QUALITY_TONE[s.quality]}>{shedQualityLabel(s.quality)}</Pill>
          </div>
          <div className="row" style={{ marginTop: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => setSheet(s)}>Edit</button>
            <button type="button" className="btn btn-danger" onClick={() => deleteEntry('shed', () => deleteShed(s.id))}>
              Delete
            </button>
          </div>
        </Card>
      ))}

      <LogShedSheet
        pet={pet}
        open={sheet !== null}
        shed={sheet === 'new' || sheet === null ? undefined : sheet}
        onClose={() => setSheet(null)}
        now={fixedNow}
      />
```

- [ ] **Step 17: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0.

- [ ] **Step 18: Commit**

```bash
git add -A
git commit -m "feat: edit poops and sheds, and start them on a given day

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Edit weights and habitat readings, and list the habitat readings

The same edit mode and starting date as Task 4, for the Weight & length sheet and the Habitat reading sheet, plus one gap the spec assumed away: **the Habitat screen has no list of readings today** (it only shows the latest values and the 7-day chart), so there is nothing to put Edit or Delete on. This task adds a **Readings** list under the chart, newest first, with Edit and Delete on each row. It shows the newest 20 (`RECENT_READINGS`); a phone that logs readings daily would otherwise render hundreds of cards. Older readings stay reachable from their day on the pet's calendar (the Day sheet, Task 7), and a line under the list says so.

**Unit round trips:** the sheets show stored values converted and rounded to the user's units (`displayWeight`, `displayLength`, `displayTemp`, e.g. 42 g → "1.5" oz). Saving that rounded text back would change the stored number (1.5 oz = 42.52 g). So a value whose text the user didn't touch keeps its exact stored number, like the Habitat setup sheet already does for targets; only a changed value is converted from what was typed. Humidity is shown exactly (`String(pct)`), so it needs no special case. An emptied value is removed (at least one must remain: the update functions from Task 2 say "Enter a weight or a length" / "Enter at least one reading").

Weight rows have no pill, so Edit sits next to Delete on the same line.

**Files:**
- Modify: `src/features/weight/LogMeasurementSheet.tsx` (whole file), `src/features/weight/WeightScreen.tsx`, `src/features/habitat/LogHabitatSheet.tsx` (whole file), `src/features/habitat/HabitatScreen.tsx`
- Test: `src/features/weight/WeightScreen.test.tsx`, `src/features/habitat/HabitatScreen.test.tsx`

**Interfaces:**
- Consumes: `updateMeasurement`, `updateHabitatReading` (Task 2); `deleteMeasurement`, `deleteHabitatReading` (Task 1); `deleteEntry` (Task 3); `displayWeight`, `displayLength`, `displayTemp` (`src/domain/units.ts`)
- Produces:
  - `LogMeasurementSheet` props: `{ pet: Pet; open: boolean; onClose: () => void; now?: Date; measurement?: Measurement; date?: string }`; edit-mode dialog name "Edit weight & length"
  - `LogHabitatSheet` props: `{ pet: Pet; open: boolean; onClose: () => void; now?: Date; reading?: HabitatReading; date?: string }`; edit-mode dialog name "Edit habitat reading"
  - Both: "Save changes" and "Delete this entry" in edit mode. Both sheets render nothing until the units have loaded, so a test that mounts one directly waits with `findByRole`.

- [ ] **Step 1: In `src/features/weight/WeightScreen.test.tsx`, replace**

```tsx
import { render, screen, within } from '@testing-library/react';
```

with:

```tsx
import { fireEvent, render, screen, within } from '@testing-library/react';
```

- [ ] **Step 2: In `src/features/weight/WeightScreen.test.tsx`, replace**

```tsx
import WeightScreen from './WeightScreen';
import { resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
```

with:

```tsx
import WeightScreen from './WeightScreen';
import LogMeasurementSheet from './LogMeasurementSheet';
import { resetDb } from '../../db/db';
import { createPet, getPet } from '../../db/pets';
```

- [ ] **Step 3: In `src/features/weight/WeightScreen.test.tsx`, replace**

```tsx
  it('is routed at /pets/:id/weight', async () => {
```

with:

```tsx
  it('edits an entry in oz and in: untouched values keep their exact stored numbers', async () => {
    await updateSettings({ weightUnit: 'oz' });
    renderWeight();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit weight & length' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-11-01');
    expect(within(sheet).getByLabelText('Weight (oz)')).toHaveValue(1.5);
    expect(within(sheet).getByLabelText('Length (in)')).toHaveValue(18);
    fireEvent.change(within(sheet).getByLabelText('Date'), { target: { value: '2026-11-02' } });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const ms = await listMeasurements(petId);
    expect(ms).toHaveLength(3);
    expect(ms.at(-1)).toMatchObject({ date: '2026-11-02', weightG: 42, lengthMm: 457.2 });
  });

  it('a changed value is converted from what was typed; an emptied one is removed', async () => {
    await updateSettings({ weightUnit: 'oz' });
    renderWeight();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit weight & length' });
    await userEvent.clear(within(sheet).getByLabelText('Weight (oz)'));
    await userEvent.type(within(sheet).getByLabelText('Weight (oz)'), '1.6');
    await userEvent.clear(within(sheet).getByLabelText('Length (in)'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const edited = (await listMeasurements(petId)).at(-1)!;
    expect(edited.weightG).toBeCloseTo(45.359, 3);
    expect(edited.lengthMm).toBeUndefined();
  });

  it('keeps at least one value when editing', async () => {
    renderWeight();
    const [, , oldest] = await screen.findAllByRole('article'); // 36 g, no length
    await userEvent.click(within(oldest!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit weight & length' });
    await userEvent.clear(within(sheet).getByLabelText('Weight (g)'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Enter a weight or a length');
    expect((await listMeasurements(petId))[0]!.weightG).toBe(36);
  });

  it('"Delete this entry" in the edit sheet deletes it, with Undo', async () => {
    renderAt(`/pets/${petId}/weight`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit weight & length' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete this entry' }));
    const toast = await screen.findByRole('status', { name: 'Weight & length entry deleted' });
    expect(await listMeasurements(petId)).toHaveLength(2);
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listMeasurements(petId)).toHaveLength(3));
  });

  it('a starting date opens the log sheet on that day', async () => {
    const pet = (await getPet(petId))!;
    const onClose = vi.fn();
    render(<LogMeasurementSheet pet={pet} open date="2026-10-15" now={now} onClose={onClose} />);
    const sheet = await screen.findByRole('dialog', { name: 'Log weight & length' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-10-15');
    await userEvent.type(within(sheet).getByLabelText('Weight (g)'), '40');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save entry' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await listMeasurements(petId)).toContainEqual(expect.objectContaining({ date: '2026-10-15', weightG: 40 }));
  });

  it('is routed at /pets/:id/weight', async () => {
```

- [ ] **Step 4: In `src/features/habitat/HabitatScreen.test.tsx`, replace**

```tsx
import { render, screen, within } from '@testing-library/react';
```

with:

```tsx
import { fireEvent, render, screen, within } from '@testing-library/react';
```

- [ ] **Step 5: In `src/features/habitat/HabitatScreen.test.tsx`, replace**

```tsx
import HabitatScreen from './HabitatScreen';
```

with:

```tsx
import HabitatScreen from './HabitatScreen';
import LogHabitatSheet from './LogHabitatSheet';
```

- [ ] **Step 6: In `src/features/habitat/HabitatScreen.test.tsx`, replace**

```tsx
  it('is routed at /pets/:id/habitat', async () => {
```

with:

```tsx
  it('lists the readings newest first, each with Edit and Delete', async () => {
    renderHabitat();
    const items = await screen.findAllByRole('article');
    expect(items).toHaveLength(7);
    expect(items[0]).toHaveTextContent('Sun, Nov 8 · 8:15 AM');
    expect(items[0]).toHaveTextContent('Warm 88°F · Cool 74°F · 52% RH');
    expect(items[6]).toHaveTextContent('Mon, Nov 2 · 8:15 AM');
    expect(within(items[0]!).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(within(items[0]!).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.queryByText(/Showing the newest/)).toBeNull();
  });

  it('shows only the newest 20 readings and says where the older ones are', async () => {
    for (let h = 0; h < 15; h++) {
      await logHabitatReading({ petId, at: new Date(2026, 9, 20, h, 0).toISOString(), humidityPct: 50 });
    }
    renderHabitat();
    expect(await screen.findAllByRole('article')).toHaveLength(20);
    expect(screen.getByText("Showing the newest 20. Older readings: tap their day on Noodle's calendar.")).toBeInTheDocument();
  });

  it('edits a reading: untouched values keep their exact stored numbers', async () => {
    renderHabitat();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit habitat reading' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-11-08');
    expect(within(sheet).getByLabelText('Time')).toHaveValue('08:15');
    expect(within(sheet).getByLabelText('Warm side (°F)')).toHaveValue(88);
    expect(within(sheet).getByLabelText('Cool side (°F)')).toHaveValue(74);
    expect(within(sheet).getByLabelText('Humidity (%)')).toHaveValue(52);
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '07:45' } });
    await userEvent.clear(within(sheet).getByLabelText('Humidity (%)'));
    await userEvent.type(within(sheet).getByLabelText('Humidity (%)'), '55');
    await userEvent.clear(within(sheet).getByLabelText('Cool side (°F)'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const edited = (await listHabitatReadings(petId)).at(-1)!;
    expect(edited.at).toBe(new Date(2026, 10, 8, 7, 45).toISOString());
    expect(edited.warmC).toBe(f(88));
    expect(edited.humidityPct).toBe(55);
    expect(edited.coolC).toBeUndefined();
  });

  it('deletes a reading at once, and Undo brings it back', async () => {
    renderAt(`/pets/${petId}/habitat`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Habitat reading deleted' });
    expect(await listHabitatReadings(petId)).toHaveLength(6);
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listHabitatReadings(petId)).toHaveLength(7));
  });

  it('"Delete this entry" in the edit sheet deletes the reading, with Undo', async () => {
    renderAt(`/pets/${petId}/habitat`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit habitat reading' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete this entry' }));
    expect(await screen.findByRole('status', { name: 'Habitat reading deleted' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await listHabitatReadings(petId)).toHaveLength(6);
  });

  it('a starting date opens the log sheet on that day', async () => {
    const pet = (await getPet(petId))!;
    const onClose = vi.fn();
    render(<LogHabitatSheet pet={pet} open date="2026-10-15" now={now} onClose={onClose} />);
    const sheet = await screen.findByRole('dialog', { name: 'Log habitat reading' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-10-15');
    expect(within(sheet).getByLabelText('Time')).toHaveValue('09:00');
    await userEvent.type(within(sheet).getByLabelText('Humidity (%)'), '48');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save reading' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await listHabitatReadings(petId))[0]).toMatchObject({ at: new Date(2026, 9, 15, 9, 0).toISOString(), humidityPct: 48 });
  });

  it('is routed at /pets/:id/habitat', async () => {
```

- [ ] **Step 7: Run them and confirm they fail**

Run: `npm run test:app -- src/features/weight src/features/habitat`
Expected: FAIL: the 11 new tests. Weight rows and the Habitat screen have no **Edit** button and the Habitat screen has no readings list (`findAllByRole('article')` finds none); the starting-date tests find today's date (`2026-11-08`).

- [ ] **Step 8: Replace the whole of `src/features/weight/LogMeasurementSheet.tsx`**

```tsx
import { useState, type FormEvent } from 'react';
import type { Measurement, Pet } from '../../domain/types';
import { dateKey, isDateKey } from '../../domain/dates';
import { displayLength, displayWeight, lengthToMm, weightToG, type Units } from '../../domain/units';
import { deleteMeasurement, logMeasurement, updateMeasurement } from '../../db/measurements';
import { saveErrorText } from '../../db/ids';
import { parseOptionalNumber } from '../../lib/numbers';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { SheetHeader } from '../../ui/SheetHeader';
import { useUnits } from '../settings/useUnits';
import { deleteEntry } from '../undo/deleteEntry';

interface Props {
  pet: Pet;
  open: boolean;
  onClose: () => void;
  now?: Date;
  /** Edit this entry (spec Part 1 §1.1): the sheet opens filled in and can delete it. */
  measurement?: Measurement;
  /** A new entry starts on this day (yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons. */
  date?: string;
}

export default function LogMeasurementSheet(props: Props) {
  const units = useUnits();
  if (!props.open || !units) return null;
  return <MeasurementForm {...props} units={units} />;
}

function MeasurementForm({ pet, onClose, now: fixedNow, units, measurement, date: startDate }: Props & { units: Units }) {
  const [now] = useState(() => fixedNow ?? new Date());
  // The stored values as the form shows them: converted to the user's units and rounded.
  const [startWeight] = useState(() =>
    measurement?.weightG === undefined ? '' : String(displayWeight(measurement.weightG, units.weight)),
  );
  const [startLength] = useState(() =>
    measurement?.lengthMm === undefined ? '' : String(displayLength(measurement.lengthMm, units.length)),
  );
  const [date, setDate] = useState(measurement?.date ?? startDate ?? dateKey(now));
  const [weight, setWeight] = useState(startWeight);
  const [length, setLength] = useState(startLength);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const title = measurement ? 'Edit weight & length' : 'Log weight & length';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isDateKey(date) || saving) return;
    const w = parseOptionalNumber(weight);
    const l = parseOptionalNumber(length);
    if (Number.isNaN(w)) return setError('Weight must be a number');
    if (Number.isNaN(l)) return setError('Length must be a number');
    // A value the user didn't touch keeps its exact stored number (the form shows it rounded).
    const weightG =
      measurement && weight === startWeight ? measurement.weightG : w === undefined ? undefined : weightToG(w, units.weight);
    const lengthMm =
      measurement && length === startLength ? measurement.lengthMm : l === undefined ? undefined : lengthToMm(l, units.length);
    setError(undefined);
    setSaving(true);
    try {
      if (measurement) await updateMeasurement(measurement.id, { date, weightG, lengthMm });
      else await logMeasurement({ petId: pet.id, date, weightG, lengthMm });
      onClose();
    } catch (err) {
      setError(saveErrorText(err));
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!measurement || saving) return;
    setSaving(true);
    if (await deleteEntry('measurement', () => deleteMeasurement(measurement.id))) onClose();
    else setSaving(false);
  }

  return (
    <Sheet open onClose={onClose} title={title}>
      <form onSubmit={onSubmit} noValidate>
        <SheetHeader
          photoId={pet.photoId}
          species={pet.species}
          title={measurement ? title : 'Weight & length'}
          subtitle={pet.name}
        />
        {error && <div role="alert" className="form-error">{error}</div>}
        <Field label="Date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={`Weight (${units.weight})`}>
          <input type="number" inputMode="decimal" step="any" min={0} value={weight} onChange={(e) => setWeight(e.target.value)} />
        </Field>
        <Field label={`Length (${units.length})`}>
          <input type="number" inputMode="decimal" step="any" min={0} value={length} onChange={(e) => setLength(e.target.value)} />
        </Field>
        <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>Fill in one or both.</div>
        <button type="submit" className="btn-primary" disabled={saving || !isDateKey(date)}>
          {measurement ? 'Save changes' : 'Save entry'}
        </button>
        {measurement && (
          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 8 }} disabled={saving} onClick={onDelete}>
            Delete this entry
          </button>
        )}
      </form>
    </Sheet>
  );
}
```

- [ ] **Step 9: In `src/features/weight/WeightScreen.tsx`, replace**

```tsx
import { useState } from 'react';
```

with:

```tsx
import { useState } from 'react';
import type { Measurement } from '../../domain/types';
```

- [ ] **Step 10: In `src/features/weight/WeightScreen.tsx`, replace**

```tsx
  const [adding, setAdding] = useState(false);
```

with:

```tsx
  const [sheet, setSheet] = useState<Measurement | 'new' | null>(null);
```

- [ ] **Step 11: In `src/features/weight/WeightScreen.tsx`, replace**

```tsx
onAdd={() => setAdding(true)}
```

with:

```tsx
onAdd={() => setSheet('new')}
```

- [ ] **Step 12: In `src/features/weight/WeightScreen.tsx`, replace**

```tsx
            <button type="button" className="btn btn-danger" onClick={() => deleteEntry('measurement', () => deleteMeasurement(m.id))}>
              Delete
            </button>
          </div>
        </Card>
      ))}

      <LogMeasurementSheet pet={pet} open={adding} onClose={() => setAdding(false)} now={now} />
```

with:

```tsx
            <button type="button" className="btn" onClick={() => setSheet(m)}>Edit</button>
            <button type="button" className="btn btn-danger" onClick={() => deleteEntry('measurement', () => deleteMeasurement(m.id))}>
              Delete
            </button>
          </div>
        </Card>
      ))}

      <LogMeasurementSheet
        pet={pet}
        open={sheet !== null}
        measurement={sheet === 'new' || sheet === null ? undefined : sheet}
        onClose={() => setSheet(null)}
        now={now}
      />
```

- [ ] **Step 13: Replace the whole of `src/features/habitat/LogHabitatSheet.tsx`**

```tsx
import { useState, type FormEvent } from 'react';
import { format, parseISO } from 'date-fns';
import type { HabitatReading, Pet } from '../../domain/types';
import { combineDateTime, dateKey } from '../../domain/dates';
import { displayTemp, tempToC, type Units } from '../../domain/units';
import { deleteHabitatReading, logHabitatReading, updateHabitatReading } from '../../db/habitat';
import { saveErrorText } from '../../db/ids';
import { parseOptionalNumber } from '../../lib/numbers';
import { Sheet } from '../../ui/Sheet';
import { DateTimeFields, Field } from '../../ui/Field';
import { SheetHeader } from '../../ui/SheetHeader';
import { useUnits } from '../settings/useUnits';
import { deleteEntry } from '../undo/deleteEntry';

interface Props {
  pet: Pet;
  open: boolean;
  onClose: () => void;
  now?: Date;
  /** Edit this reading (spec Part 1 §1.1): the sheet opens filled in and can delete it. */
  reading?: HabitatReading;
  /** A new reading starts on this day (yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons. */
  date?: string;
}

export default function LogHabitatSheet(props: Props) {
  const units = useUnits();
  if (!props.open || !units) return null;
  return <HabitatForm {...props} units={units} />;
}

function HabitatForm({ pet, onClose, now: fixedNow, units, reading, date: startDate }: Props & { units: Units }) {
  const [start] = useState(() => (reading ? parseISO(reading.at) : (fixedNow ?? new Date())));
  // The stored temperatures as the form shows them: converted to the user's unit and rounded.
  const [startWarm] = useState(() => (reading?.warmC === undefined ? '' : String(displayTemp(reading.warmC, units.temp))));
  const [startCool] = useState(() => (reading?.coolC === undefined ? '' : String(displayTemp(reading.coolC, units.temp))));
  const [date, setDate] = useState(reading ? dateKey(start) : (startDate ?? dateKey(start)));
  const [time, setTime] = useState(format(start, 'HH:mm'));
  const [warm, setWarm] = useState(startWarm);
  const [cool, setCool] = useState(startCool);
  const [humidity, setHumidity] = useState(reading?.humidityPct === undefined ? '' : String(reading.humidityPct));
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const at = combineDateTime(date, time);
  const title = reading ? 'Edit habitat reading' : 'Log habitat reading';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!at || saving) return;
    const [w, c, h] = [warm, cool, humidity].map(parseOptionalNumber);
    if ([w, c, h].some((v) => Number.isNaN(v))) return setError('Readings must be numbers');
    const toC = (v: number | undefined) => (v === undefined ? undefined : tempToC(v, units.temp));
    // A temperature the user didn't touch keeps its exact stored number (the form shows it rounded).
    const warmC = reading && warm === startWarm ? reading.warmC : toC(w);
    const coolC = reading && cool === startCool ? reading.coolC : toC(c);
    setError(undefined);
    setSaving(true);
    try {
      if (reading) await updateHabitatReading(reading.id, { at: at.toISOString(), warmC, coolC, humidityPct: h });
      else await logHabitatReading({ petId: pet.id, at: at.toISOString(), warmC, coolC, humidityPct: h });
      onClose();
    } catch (err) {
      setError(saveErrorText(err));
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!reading || saving) return;
    setSaving(true);
    if (await deleteEntry('reading', () => deleteHabitatReading(reading.id))) onClose();
    else setSaving(false);
  }

  const number = (value: string, set: (v: string) => void) => (
    <input type="number" inputMode="decimal" step="any" value={value} onChange={(e) => set(e.target.value)} />
  );

  return (
    <Sheet open onClose={onClose} title={title}>
      <form onSubmit={onSubmit} noValidate>
        <SheetHeader photoId={pet.photoId} species={pet.species} title={reading ? title : 'Habitat reading'} subtitle={pet.name} />
        {error && <div role="alert" className="form-error">{error}</div>}
        <DateTimeFields date={date} time={time} onDate={setDate} onTime={setTime} />
        <Field label={`Warm side (°${units.temp})`}>{number(warm, setWarm)}</Field>
        <Field label={`Cool side (°${units.temp})`}>{number(cool, setCool)}</Field>
        <Field label="Humidity (%)">{number(humidity, setHumidity)}</Field>
        <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>Fill in any of the three.</div>
        <button type="submit" className="btn-primary" disabled={saving || !at}>
          {reading ? 'Save changes' : 'Save reading'}
        </button>
        {reading && (
          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 8 }} disabled={saving} onClick={onDelete}>
            Delete this entry
          </button>
        )}
      </form>
    </Sheet>
  );
}
```

- [ ] **Step 14: In `src/features/habitat/HabitatScreen.tsx`, replace**

```tsx
import { formatHumidity, formatTemp, tempFromC } from '../../domain/units';
import { listHabitatReadings } from '../../db/habitat';
```

with:

```tsx
import type { HabitatReading } from '../../domain/types';
import { formatHumidity, formatTemp, tempFromC } from '../../domain/units';
import { deleteHabitatReading, listHabitatReadings } from '../../db/habitat';
```

- [ ] **Step 15: In `src/features/habitat/HabitatScreen.tsx`, replace**

```tsx
import HabitatSetupSheet from './HabitatSetupSheet';
```

with:

```tsx
import HabitatSetupSheet from './HabitatSetupSheet';
import { deleteEntry } from '../undo/deleteEntry';

/** The Readings list shows this many; older ones are on the pet's calendar (the Day sheet). */
const RECENT_READINGS = 20;
```

- [ ] **Step 16: In `src/features/habitat/HabitatScreen.tsx`, replace**

```tsx
  const [logging, setLogging] = useState(false);
```

with:

```tsx
  const [sheet, setSheet] = useState<HabitatReading | 'new' | null>(null);
```

- [ ] **Step 17: In `src/features/habitat/HabitatScreen.tsx`, replace**

```tsx
      ? { min: tempFromC(warmRange.min, units.temp), max: tempFromC(warmRange.max, units.temp) }
      : undefined;
```

with:

```tsx
      ? { min: tempFromC(warmRange.min, units.temp), max: tempFromC(warmRange.max, units.temp) }
      : undefined;
  const recent = [...readings].reverse().slice(0, RECENT_READINGS);
  const readingText = (r: HabitatReading) =>
    [
      r.warmC !== undefined && `Warm ${formatTemp(r.warmC, units.temp)}`,
      r.coolC !== undefined && `Cool ${formatTemp(r.coolC, units.temp)}`,
      r.humidityPct !== undefined && `${formatHumidity(r.humidityPct)} RH`,
    ]
      .filter(Boolean)
      .join(' · ');
```

- [ ] **Step 18: In `src/features/habitat/HabitatScreen.tsx`, replace**

```tsx
      <SubScreenHeader pet={pet} title="Habitat" subtitle={subtitle} addLabel="Log a reading" onAdd={() => setLogging(true)} />
```

with:

```tsx
      <SubScreenHeader pet={pet} title="Habitat" subtitle={subtitle} addLabel="Log a reading" onAdd={() => setSheet('new')} />
```

- [ ] **Step 19: In `src/features/habitat/HabitatScreen.tsx`, replace**

```tsx
      <button type="button" className="btn-primary" onClick={() => setLogging(true)}>
        <span aria-hidden="true">＋ </span>Log a new reading
      </button>

      <LogHabitatSheet pet={pet} open={logging} onClose={() => setLogging(false)} now={now} />
```

with:

```tsx
      <button type="button" className="btn-primary" onClick={() => setSheet('new')}>
        <span aria-hidden="true">＋ </span>Log a new reading
      </button>

      <div className="label">Readings</div>
      {recent.length === 0 && <p className="muted">Nothing logged yet.</p>}
      {recent.map((r) => (
        <Card key={r.id} role="article">
          <div className="row">
            <div className="grow">
              <b>{format(parseISO(r.at), 'EEE, MMM d · h:mm a')}</b>
              <div className="muted">{readingText(r)}</div>
            </div>
            <button type="button" className="btn" onClick={() => setSheet(r)}>Edit</button>
            <button type="button" className="btn btn-danger" onClick={() => deleteEntry('reading', () => deleteHabitatReading(r.id))}>
              Delete
            </button>
          </div>
        </Card>
      ))}
      {readings.length > RECENT_READINGS && (
        <p className="muted">{`Showing the newest ${RECENT_READINGS}. Older readings: tap their day on ${pet.name}'s calendar.`}</p>
      )}

      <LogHabitatSheet
        pet={pet}
        open={sheet !== null}
        reading={sheet === 'new' || sheet === null ? undefined : sheet}
        onClose={() => setSheet(null)}
        now={now}
      />
```

- [ ] **Step 20: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0.

- [ ] **Step 21: Commit**

```bash
git add -A
git commit -m "feat: edit weights and habitat readings, and list the habitat readings

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: A dot under profile calendar days with other entries

Spec §1.3: the pet profile's calendar shows a small dot under days that have any **non-feeding** entry (poop, shed, weight/length, habitat reading, note, vet visit), so it's clear which days hold something. Feeding marks stay as they are. Care task completions don't count (the spec's Day sheet doesn't list them).

- `entryDays` (`src/domain/calendar.ts`) turns the pet's records into a set of local days (yyyy-MM-dd): `at` entries by their local day, `date` entries as they are. An unparseable `at` is skipped (never `format()` an invalid date).
- `MonthCalendar` gets an optional `dotDays` set. A dotted day renders `<i class="cal-dot">` (4 px, `currentColor`, so it shows on the green, red and amber fills too) and adds "other entries" to the day's accessible name, e.g. "November 3: ate, other entries". The Feedings screen passes no `dotDays`, so it is unchanged.
- `PetProfile` already loads every husbandry record (`usePetHusbandry`), so it passes `entryDays(husbandry)`.

**Files:**
- Modify: `src/domain/calendar.ts`, `src/ui/MonthCalendar.tsx`, `src/ui/ui.css`, `src/features/pets/PetProfile.tsx`
- Test: `src/domain/entryDays.test.ts`, `src/features/pets/PetProfile.test.tsx`

**Interfaces:**
- Consumes: `HusbandryData` (`src/features/pets/husbandrySummary.ts`, structurally a superset of `EntryDayInput`)
- Produces:
  - `src/domain/calendar.ts`: `interface EntryDayInput { poops; readings; notes: readonly { at: string }[]; sheds; measurements; visits: readonly { date: string }[] }`; `entryDays(d: EntryDayInput): Set<string>`
  - `MonthCalendarProps.dotDays?: ReadonlySet<string>`

- [ ] **Step 1: Write the failing tests in `src/domain/entryDays.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { entryDays } from './calendar';

const at = (m: number, d: number, h: number, min = 0) => new Date(2026, m, d, h, min).toISOString();
const none = { poops: [], readings: [], notes: [], sheds: [], measurements: [], visits: [] };

describe('entryDays (spec Part 1 §1.3)', () => {
  it('collects the local day of every non-feeding entry', () => {
    const days = entryDays({
      poops: [{ at: at(10, 6, 8) }],
      readings: [{ at: at(10, 8, 23, 30) }], // late evening stays on its local day
      notes: [{ at: at(10, 3, 0, 5) }],
      sheds: [{ date: '2026-10-21' }],
      measurements: [{ date: '2026-11-01' }, { date: '2026-11-01' }],
      visits: [{ date: '2026-06-14' }],
    });
    expect([...days].sort()).toEqual(['2026-06-14', '2026-10-21', '2026-11-01', '2026-11-03', '2026-11-06', '2026-11-08']);
  });

  it('is empty without entries and skips a time it cannot read', () => {
    expect(entryDays(none).size).toBe(0);
    expect([...entryDays({ ...none, notes: [{ at: 'not a time' }, { at: at(10, 2, 9) }] })]).toEqual(['2026-11-02']);
  });
});
```

- [ ] **Step 2: In `src/features/pets/PetProfile.test.tsx`, replace**

```tsx
  it('moves between months', async () => {
```

with:

```tsx
  it('puts a dot under days with other entries (not feedings)', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
    await logFeeding({ petId: p.id, at: at(2), foodItem: 'Pinky mouse', quantity: 1, outcome: 'refused' });
    await logFeeding({ petId: p.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
    await addNote({ petId: p.id, at: at(3), text: 'Struck fast' });
    await logPoop({ petId: p.id, at: new Date(2026, 10, 6, 8, 0).toISOString(), kind: 'normal' });
    await logMeasurement({ petId: p.id, date: '2026-11-07', weightG: 42 });
    renderProfile(p.id);

    const poopDay = await screen.findByRole('button', { name: 'November 6: other entries' });
    expect(poopDay.querySelector('.cal-dot')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'November 7: other entries' })).toBeInTheDocument();
    const fedDay = screen.getByRole('button', { name: 'November 3: ate, other entries' });
    expect(fedDay).toHaveClass('is-ate');
    expect(fedDay.querySelector('.cal-dot')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'November 2: refused' }).querySelector('.cal-dot')).toBeNull();
    expect(screen.getByRole('button', { name: 'November 5' }).querySelector('.cal-dot')).toBeNull();
  });

  it('moves between months', async () => {
```

- [ ] **Step 3: Run them and confirm they fail**

Run: `npm run test:app -- src/domain/entryDays.test.ts src/features/pets/PetProfile.test.tsx`
Expected: FAIL: `entryDays.test.ts`: `TypeError: entryDays is not a function` (2 tests); `PetProfile.test.tsx`: the dot test can't find a button named "November 6: other entries".

- [ ] **Step 4: In `src/domain/calendar.ts`, replace**

```ts
import { addDays, getDay, getDaysInMonth, parseISO } from 'date-fns';
```

with:

```ts
import { addDays, getDay, getDaysInMonth, isValid, parseISO } from 'date-fns';
```

- [ ] **Step 5: In `src/domain/calendar.ts`, replace**

```ts
export interface MonthMarkInput {
```

with:

```ts
/** The pet's non-feeding entries, as far as their day goes (`usePetHusbandry` data fits). */
export interface EntryDayInput {
  poops: readonly { at: string }[];
  readings: readonly { at: string }[];
  notes: readonly { at: string }[];
  sheds: readonly { date: string }[];
  measurements: readonly { date: string }[];
  visits: readonly { date: string }[];
}

/** Spec Part 1 §1.3: the local days (yyyy-MM-dd) with any non-feeding entry: the profile calendar's dots. */
export function entryDays(d: EntryDayInput): Set<string> {
  const days = new Set<string>();
  for (const e of [...d.poops, ...d.readings, ...d.notes]) {
    const t = parseISO(e.at);
    if (isValid(t)) days.add(dateKey(t));
  }
  for (const e of [...d.sheds, ...d.measurements, ...d.visits]) days.add(e.date);
  return days;
}

export interface MonthMarkInput {
```

- [ ] **Step 6: In `src/ui/MonthCalendar.tsx`, replace**

```tsx
  /** Small icon under the day number (large calendar), e.g. 🐭 for a meal. */
  dayIcon?: (key: string) => string | undefined;
}

export function MonthCalendar({
  year, month, marks, size = 'compact', onPrev, onNext, onSelectDay, selectedKey, dayIcon,
}: MonthCalendarProps) {
```

with:

```tsx
  /** Small icon under the day number (large calendar), e.g. 🐭 for a meal. */
  dayIcon?: (key: string) => string | undefined;
  /** Days (yyyy-MM-dd) that get a small dot: they hold other entries (the pet profile, spec Part 1 §1.3). */
  dotDays?: ReadonlySet<string>;
}

export function MonthCalendar({
  year, month, marks, size = 'compact', onPrev, onNext, onSelectDay, selectedKey, dayIcon, dotDays,
}: MonthCalendarProps) {
```

- [ ] **Step 7: In `src/ui/MonthCalendar.tsx`, replace**

```tsx
          const words = [...set].map((m) => MARK_WORDS[m]);
```

with:

```tsx
          const dotted = dotDays?.has(key) ?? false;
          const words = [...[...set].map((m) => MARK_WORDS[m]), ...(dotted ? ['other entries'] : [])];
```

- [ ] **Step 8: In `src/ui/MonthCalendar.tsx`, replace**

```tsx
              {set.has('refused') && size === 'compact' && <span className="cal-x" aria-hidden="true">✕</span>}
```

with:

```tsx
              {set.has('refused') && size === 'compact' && <span className="cal-x" aria-hidden="true">✕</span>}
              {dotted && <i className="cal-dot" aria-hidden="true" />}
```

- [ ] **Step 9: In `src/ui/ui.css`, replace**

```css
.cal-legend {
```

with:

```css
/* Plan 5: a day that holds other entries (poop, shed, weight, habitat, note, vet) on the profile calendar. */
.cal-dot {
  position: absolute;
  bottom: 3px;
  left: 50%;
  width: 4px;
  height: 4px;
  margin-left: -2px;
  border-radius: 50%;
  background: currentColor;
}
.cal-legend {
```

- [ ] **Step 10: In `src/features/pets/PetProfile.tsx`, replace**

```tsx
import { buildMonthMarks } from '../../domain/calendar';
```

with:

```tsx
import { buildMonthMarks, entryDays } from '../../domain/calendar';
```

- [ ] **Step 11: In `src/features/pets/PetProfile.tsx`, replace**

```tsx
        <MonthCalendar {...month} marks={marks} onPrev={() => shift(-1)} onNext={() => shift(1)} />
```

with:

```tsx
        <MonthCalendar
          {...month}
          marks={marks}
          dotDays={entryDays(husbandry)}
          onPrev={() => shift(-1)}
          onNext={() => shift(1)}
        />
```

- [ ] **Step 12: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0 (the existing calendar tests still find "November 3: ate" etc.: those days have no other entries).

- [ ] **Step 13: Commit**

```bash
git add -A
git commit -m "feat: dot under profile calendar days with other entries

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The Day sheet

Spec §1.3: tapping a day on the pet profile's calendar opens a sheet titled like "Wed, Nov 18" that lists everything logged for that pet on that local day, newest first: feedings (with outcome, "Regurgitated" when one came back up), poops, sheds, weights/lengths, habitat readings, notes and vet visits. Each row has an icon, a title, a one-line detail, **Edit** (opens the matching edit sheet) and **Delete** (with Undo). An empty day says "Nothing logged on this day." Under the list, "Add to this day" has **Feeding**, **Poop**, **Shed** and **Weight**, which open the log sheet with that date filled in.

- **Data:** `src/features/day/dayEntries.ts` has the pure `buildDayEntries(data, dayKey)` and `describeEntry(item, units)`, plus `loadDayEntries(petId, dayKey)` that reads the pet's records with the existing `list…` functions and builds the day (the same reads `usePetHusbandry` already does for the profile). An `at` entry belongs to the local day of its time; a `date` entry to its date. **Order:** entries with a time come first, newest first; then the date-only ones (sheds, weights, vet visits), which have no time to sort by.
- **Rows:** `DayEntryRow` (exported from `src/features/day/DaySheet.tsx`) renders one entry. Every row goes through it, so a later plan (Plan 6, the "Alex" author chip) changes one component. A `DayEntry`'s `kind` uses the same names as `deleteEntry` (Task 3), so Delete is `deleteEntry(item.kind, …)` and the toast says "Feeding deleted", "Poop deleted", …
- **Edit and Add open one sheet at a time:** while an edit or add sheet is open the Day sheet itself is not rendered, so two sheets never stack (both would close on Escape) and closing the child returns to the day's list, updated live. Feedings edit in the existing `EditFeedingSheet`, notes in `NoteSheet`, vet visits in `VetVisitSheet`, the rest in the sheets from Tasks 4–5. **Add → Feeding** opens `LogFeedingSheet` with the new optional `date` prop (it also starts the "found" date of a regurgitation on that day).
- **Toasts above the sheet:** toasts sit above sheets (Task 3), so a delete from the Day sheet can be undone while it stays open, and a feeding added from it still shows "Feeding saved".
- **Profile:** the calendar's days become buttons (`onSelectDay`), with no selected state: the sheet opens at once. The Feedings screen's own calendar keeps its filter behaviour.
- The phone checklist gains items 33–37 for this plan.

**Files:**
- Create: `src/features/day/dayEntries.ts`, `src/features/day/DaySheet.tsx`
- Modify: `src/features/feedings/LogFeedingSheet.tsx`, `src/features/pets/PetProfile.tsx`, `docs/iphone-checklist.md`
- Test: `src/features/day/dayEntries.test.ts`, `src/features/day/DaySheet.test.tsx`

**Interfaces:**
- Consumes: the edit modes and `date` props of `LogPoopSheet`, `LogShedSheet` (Task 4), `LogMeasurementSheet`, `LogHabitatSheet` (Task 5); `EditFeedingSheet({ feeding, onClose })`, `NoteSheet({ pet, open, onClose, note?, now? })`, `VetVisitSheet({ pet, open, onClose, visit?, now? })` (unchanged); `deleteEntry`, `EntryKind` (Task 3); the entry delete functions (Task 1); `lastMeal`, `nextFeedingDue` (`src/domain/feeding.ts`)
- Produces:
  - `src/features/day/dayEntries.ts`: `type DayEntry = { kind: 'feeding'; entry: Feeding; regurgitated: boolean } | { kind: 'poop'; entry: Poop } | { kind: 'shed'; entry: Shed } | { kind: 'measurement'; entry: Measurement } | { kind: 'reading'; entry: HabitatReading } | { kind: 'note'; entry: Note } | { kind: 'vetVisit'; entry: VetVisit }`; `interface DayData { feedings; regurgitations; poops; sheds; measurements; readings; notes; visits }`; `buildDayEntries(d: DayData, dayKey: string): DayEntry[]`; `loadDayEntries(petId: string, dayKey: string): Promise<DayEntry[]>`; `describeEntry(item: DayEntry, units: Units): { icon: string; title: string; detail: string }`
  - `src/features/day/DaySheet.tsx`: default export `DaySheet({ pet: Pet; dayKey: string | null; onClose: () => void; now?: Date })` (renders nothing when `dayKey` is null); `DayEntryRow({ item: DayEntry; units: Units; onEdit: () => void; onDelete: () => void })` (`role="article"`, accessible name = the row's title)
  - `LogFeedingSheet` props gain `date?: string`

- [ ] **Step 1: Write the failing tests in `src/features/day/dayEntries.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import type { Feeding } from '../../domain/types';
import { DEFAULT_UNITS, tempToC } from '../../domain/units';
import { buildDayEntries, describeEntry, type DayData } from './dayEntries';

const ts = '2026-11-01T00:00:00.000Z';
const base = { petId: 'p1', createdAt: ts, updatedAt: ts };
const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
const feeding = (id: string, when: string, outcome: Feeding['outcome'] = 'ate', notes?: string): Feeding => ({
  ...base, id, at: when, foodItem: 'Pinky mouse', quantity: 1, outcome, notes,
});
const empty: DayData = { feedings: [], regurgitations: [], poops: [], sheds: [], measurements: [], readings: [], notes: [], visits: [] };

describe('buildDayEntries (spec Part 1 §1.3)', () => {
  it('lists one local day: entries with a time newest first, then the date-only ones', () => {
    const data: DayData = {
      feedings: [feeding('f1', at(6, 18)), feeding('f0', at(5, 18))],
      regurgitations: [{ ...base, id: 'r1', feedingId: 'f1', at: at(7, 7) }],
      poops: [{ ...base, id: 'p1', at: at(6, 8), kind: 'runny' }],
      readings: [{ ...base, id: 'h1', at: at(6, 23, 30), warmC: 31 }],
      notes: [
        { ...base, id: 'n1', at: at(6, 0, 15), text: 'Early' },
        { ...base, id: 'n0', at: at(7, 0, 15), text: 'Next day' },
      ],
      sheds: [{ ...base, id: 's1', date: '2026-11-06', quality: 'complete' }],
      measurements: [
        { ...base, id: 'm1', date: '2026-11-06', weightG: 42 },
        { ...base, id: 'm0', date: '2026-11-05', weightG: 41 },
      ],
      visits: [{ ...base, id: 'v1', date: '2026-11-06', photoIds: [] }],
    };
    const day = buildDayEntries(data, '2026-11-06');
    expect(day.map((e) => `${e.kind}:${e.entry.id}`)).toEqual([
      'reading:h1', 'feeding:f1', 'poop:p1', 'note:n1', 'shed:s1', 'measurement:m1', 'vetVisit:v1',
    ]);
    expect(day[1]).toMatchObject({ kind: 'feeding', regurgitated: true });
    expect(buildDayEntries(data, '2026-11-05').map((e) => e.entry.id)).toEqual(['f0', 'm0']);
    expect(buildDayEntries(data, '2026-11-04')).toEqual([]);
  });

  it('skips an entry whose time it cannot read', () => {
    const data: DayData = { ...empty, notes: [{ ...base, id: 'bad', at: 'soon', text: 'x' }] };
    expect(buildDayEntries(data, '2026-11-06')).toEqual([]);
  });
});

describe('describeEntry', () => {
  const units = DEFAULT_UNITS; // °F, g, in

  it('feedings: the meal as title, the time and outcome as detail', () => {
    expect(describeEntry({ kind: 'feeding', entry: feeding('f', at(6, 18, 5)), regurgitated: false }, units)).toEqual({
      icon: '🐭', title: '1 Pinky mouse', detail: '6:05 PM · Ate it',
    });
    expect(describeEntry({ kind: 'feeding', entry: feeding('f', at(6, 18, 5)), regurgitated: true }, units).detail).toBe(
      '6:05 PM · Regurgitated',
    );
    expect(describeEntry({ kind: 'feeding', entry: feeding('f', at(6, 18, 5), 'refused', 'Not hungry'), regurgitated: false }, units).detail).toBe(
      '6:05 PM · Refused · Not hungry',
    );
  });

  it('the other kinds', () => {
    expect(describeEntry({ kind: 'poop', entry: { ...base, id: 'p', at: at(6, 8), kind: 'runny', notes: 'Mucus' } }, units)).toEqual({
      icon: '💩', title: 'Poop', detail: '8:00 AM · Runny · Mucus',
    });
    expect(
      describeEntry({ kind: 'shed', entry: { ...base, id: 's', date: '2026-11-06', quality: 'partial', inBlueDate: '2026-11-01', notes: 'tail tip' } }, units),
    ).toEqual({ icon: '🐍', title: 'Shed', detail: 'Partial · in blue Nov 1 · tail tip' });
    expect(describeEntry({ kind: 'measurement', entry: { ...base, id: 'm', date: '2026-11-06', weightG: 42, lengthMm: 457.2 } }, units)).toEqual({
      icon: '⚖️', title: 'Weight & length', detail: '42 g · 18 in',
    });
    expect(
      describeEntry(
        { kind: 'reading', entry: { ...base, id: 'h', at: at(6, 20, 15), warmC: tempToC(88, 'F'), coolC: tempToC(74, 'F'), humidityPct: 52 } },
        units,
      ),
    ).toEqual({ icon: '🌡️', title: 'Habitat reading', detail: '8:15 PM · Warm 88°F · Cool 74°F · 52% RH' });
    expect(describeEntry({ kind: 'note', entry: { ...base, id: 'n', at: at(6, 12), text: 'Hid all day' } }, units)).toEqual({
      icon: '📝', title: 'Note', detail: '12:00 PM · Hid all day',
    });
    expect(
      describeEntry(
        { kind: 'vetVisit', entry: { ...base, id: 'v', date: '2026-11-06', reason: 'Wellness exam', clinic: 'Exotic Animal Clinic', photoIds: [] } },
        units,
      ),
    ).toEqual({ icon: '🩺', title: 'Vet visit', detail: 'Wellness exam · Exotic Animal Clinic' });
  });
});
```

- [ ] **Step 2: Write the failing tests in `src/features/day/DaySheet.test.tsx`**

```tsx
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PetProfile from '../pets/PetProfile';
import UndoToast from '../undo/UndoToast';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { listPoops, logPoop } from '../../db/poops';
import { logShed } from '../../db/sheds';
import { listMeasurements, logMeasurement } from '../../db/measurements';
import { logHabitatReading } from '../../db/habitat';
import { addNote } from '../../db/notes';
import { createVetVisit } from '../../db/vetVisits';
import { tempToC } from '../../domain/units';
import type { Pet } from '../../domain/types';

const now = new Date(2026, 10, 8, 9, 0);
const t = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
let pet: Pet;

beforeEach(async () => {
  await resetDb();
  pet = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5, usualFoodItem: 'Pinky mouse' });
  const petId = pet.id;
  await logFeeding({
    petId, at: t(6, 18), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
    regurgitated: { foundAt: t(7, 7), pushBackDays: null },
  });
  await logPoop({ petId, at: t(6, 8), kind: 'runny', notes: 'Mucus' });
  await logHabitatReading({ petId, at: t(6, 20, 15), warmC: tempToC(88, 'F'), humidityPct: 52 });
  await addNote({ petId, at: t(6, 12), text: 'Hid all day' });
  await logShed({ petId, date: '2026-11-06', quality: 'complete' });
  await logMeasurement({ petId, date: '2026-11-06', weightG: 42 });
  await createVetVisit({ petId, date: '2026-11-06', reason: 'Wellness exam', clinic: 'Exotic Animal Clinic' });
});

function renderProfile() {
  return render(
    <MemoryRouter initialEntries={[`/pets/${pet.id}`]}>
      <Routes>
        <Route path="/pets/:id" element={<PetProfile now={now} />} />
      </Routes>
      <UndoToast />
    </MemoryRouter>,
  );
}

async function openDay(day: RegExp, title: string) {
  await userEvent.click(await screen.findByRole('button', { name: day }));
  return screen.findByRole('dialog', { name: title });
}

describe('Day sheet (spec Part 1 §1.3)', () => {
  it('tapping a day lists everything logged that day, newest first', async () => {
    renderProfile();
    const sheet = await openDay(/^November 6: regurgitated, other entries$/, 'Fri, Nov 6');
    const rows = await within(sheet).findAllByRole('article');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Habitat reading', '1 Pinky mouse', 'Note', 'Poop', 'Shed', 'Weight & length', 'Vet visit',
    ]);
    expect(rows[0]).toHaveTextContent('8:15 PM · Warm 88°F · 52% RH');
    expect(rows[1]).toHaveTextContent('6:00 PM · Regurgitated');
    expect(rows[2]).toHaveTextContent('12:00 PM · Hid all day');
    expect(rows[3]).toHaveTextContent('8:00 AM · Runny · Mucus');
    expect(rows[5]).toHaveTextContent('42 g');
    expect(rows[6]).toHaveTextContent('Wellness exam · Exotic Animal Clinic');
    for (const row of rows) {
      expect(within(row).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
      expect(within(row).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    }
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('an empty day says so and offers the Add buttons', async () => {
    renderProfile();
    const sheet = await openDay(/^November 5$/, 'Thu, Nov 5');
    expect(within(sheet).getByText('Nothing logged on this day.')).toBeInTheDocument();
    expect(within(sheet).getByText('Add to this day')).toBeInTheDocument();
    for (const name of ['Feeding', 'Poop', 'Shed', 'Weight']) {
      expect(within(sheet).getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('Edit opens the matching sheet, and saving returns to the day', async () => {
    renderProfile();
    let sheet = await openDay(/^November 6/, 'Fri, Nov 6');
    await userEvent.click(within(within(sheet).getByRole('article', { name: 'Poop' })).getByRole('button', { name: 'Edit' }));
    const edit = screen.getByRole('dialog', { name: 'Edit poop' });
    await userEvent.click(within(edit).getByRole('radio', { name: 'Normal' }));
    await userEvent.click(within(edit).getByRole('button', { name: 'Save changes' }));
    sheet = await screen.findByRole('dialog', { name: 'Fri, Nov 6' });
    await vi.waitFor(() => expect(within(sheet).getByRole('article', { name: 'Poop' })).toHaveTextContent('8:00 AM · Normal · Mucus'));
    expect((await listPoops(pet.id))[0]!.kind).toBe('normal');

    await userEvent.click(within(within(sheet).getByRole('article', { name: '1 Pinky mouse' })).getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit feeding' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('dialog', { name: 'Fri, Nov 6' })).toBeInTheDocument();

    await userEvent.click(within(await screen.findByRole('article', { name: 'Weight & length' })).getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('dialog', { name: 'Edit weight & length' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('article', { name: 'Vet visit' })).getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit vet visit' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('article', { name: 'Note' })).getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('article', { name: 'Habitat reading' })).getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('dialog', { name: 'Edit habitat reading' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('article', { name: 'Shed' })).getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit shed' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('dialog', { name: 'Fri, Nov 6' })).toBeInTheDocument();
  });

  it('Delete removes a feeding at once; Undo brings back the meal and its regurgitation', async () => {
    renderProfile();
    const sheet = await openDay(/^November 6/, 'Fri, Nov 6');
    await userEvent.click(within(within(sheet).getByRole('article', { name: '1 Pinky mouse' })).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Feeding deleted' });
    await vi.waitFor(() => expect(within(sheet).queryByRole('article', { name: '1 Pinky mouse' })).toBeNull());
    expect(await db.regurgitations.count()).toBe(0);
    expect(screen.getByRole('dialog', { name: 'Fri, Nov 6' })).toBeInTheDocument(); // the sheet stays open
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(await within(sheet).findByRole('article', { name: '1 Pinky mouse' })).toHaveTextContent('Regurgitated');
    expect(await db.regurgitations.count()).toBe(1);
  });

  it('"Add to this day" opens each log sheet on that day', async () => {
    renderProfile();
    let sheet = await openDay(/^November 5$/, 'Thu, Nov 5');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Poop' }));
    const poop = screen.getByRole('dialog', { name: 'Log poop' });
    expect(within(poop).getByLabelText('Date')).toHaveValue('2026-11-05');
    await userEvent.click(within(poop).getByRole('button', { name: 'Save poop' }));
    sheet = await screen.findByRole('dialog', { name: 'Thu, Nov 5' });
    expect(await within(sheet).findByRole('article', { name: 'Poop' })).toHaveTextContent('9:00 AM · Normal');

    await userEvent.click(within(sheet).getByRole('button', { name: 'Feeding' }));
    const feed = screen.getByRole('dialog', { name: 'Feed Noodle' });
    expect(within(feed).getByLabelText('Date')).toHaveValue('2026-11-05');
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Thu, Nov 5' })).getByRole('button', { name: 'Shed' }));
    expect(within(screen.getByRole('dialog', { name: 'Log shed' })).getByLabelText('Shed date')).toHaveValue('2026-11-05');
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Thu, Nov 5' })).getByRole('button', { name: 'Weight' }));
    const weight = await screen.findByRole('dialog', { name: 'Log weight & length' });
    expect(within(weight).getByLabelText('Date')).toHaveValue('2026-11-05');
    fireEvent.change(within(weight).getByLabelText('Weight (g)'), { target: { value: '41' } });
    await userEvent.click(within(weight).getByRole('button', { name: 'Save entry' }));
    expect(await screen.findByRole('article', { name: 'Weight & length' })).toHaveTextContent('41 g');
    expect(await listMeasurements(pet.id)).toContainEqual(expect.objectContaining({ date: '2026-11-05', weightG: 41 }));
  });
});
```

- [ ] **Step 3: Run them and confirm they fail**

Run: `npm run test:app -- src/features/day`
Expected: FAIL: both files can't load (`Failed to resolve import "./dayEntries"`; `DaySheet.test.tsx` imports nothing new yet, so its 5 tests run and fail because tapping a day opens no dialog: `Unable to find role="dialog" and name "Fri, Nov 6"`).

- [ ] **Step 4: Create `src/features/day/dayEntries.ts`**

```ts
import { format, isValid, parseISO } from 'date-fns';
import type { Feeding, HabitatReading, Measurement, Note, Poop, Regurgitation, Shed, VetVisit } from '../../domain/types';
import { dateKey, parseDateKey } from '../../domain/dates';
import { poopKindLabel } from '../../domain/poop';
import { shedQualityLabel } from '../../domain/sheds';
import { formatHumidity, formatLength, formatTemp, formatWeight, type Units } from '../../domain/units';
import { listFeedings, listRegurgitations } from '../../db/feedings';
import { listPoops } from '../../db/poops';
import { listSheds } from '../../db/sheds';
import { listMeasurements } from '../../db/measurements';
import { listHabitatReadings } from '../../db/habitat';
import { listNotes } from '../../db/notes';
import { listVetVisits } from '../../db/vetVisits';
import { foodIcon } from '../feedings/foodIcon';

/** One row of the Day sheet. `kind` uses the names of deleteEntry's EntryKind. */
export type DayEntry =
  | { kind: 'feeding'; entry: Feeding; regurgitated: boolean }
  | { kind: 'poop'; entry: Poop }
  | { kind: 'shed'; entry: Shed }
  | { kind: 'measurement'; entry: Measurement }
  | { kind: 'reading'; entry: HabitatReading }
  | { kind: 'note'; entry: Note }
  | { kind: 'vetVisit'; entry: VetVisit };

/** One pet's records. */
export interface DayData {
  feedings: readonly Feeding[];
  regurgitations: readonly Regurgitation[];
  poops: readonly Poop[];
  sheds: readonly Shed[];
  measurements: readonly Measurement[];
  readings: readonly HabitatReading[];
  notes: readonly Note[];
  visits: readonly VetVisit[];
}

function onDay(at: string, key: string): boolean {
  const t = parseISO(at);
  return isValid(t) && dateKey(t) === key;
}

const timeOf = (e: DayEntry): number => ('at' in e.entry ? Date.parse(e.entry.at) : 0);

/**
 * Spec Part 1 §1.3: everything logged on one local day (yyyy-MM-dd). Entries with a time come first,
 * newest first; the date-only ones (sheds, weights, vet visits) follow, as they have no time to sort by.
 */
export function buildDayEntries(d: DayData, key: string): DayEntry[] {
  const regurgitated = new Set(d.regurgitations.map((r) => r.feedingId));
  const timed: DayEntry[] = [
    ...d.feedings
      .filter((f) => onDay(f.at, key))
      .map((entry): DayEntry => ({ kind: 'feeding', entry, regurgitated: regurgitated.has(entry.id) })),
    ...d.poops.filter((p) => onDay(p.at, key)).map((entry): DayEntry => ({ kind: 'poop', entry })),
    ...d.readings.filter((r) => onDay(r.at, key)).map((entry): DayEntry => ({ kind: 'reading', entry })),
    ...d.notes.filter((n) => onDay(n.at, key)).map((entry): DayEntry => ({ kind: 'note', entry })),
  ];
  timed.sort((a, b) => timeOf(b) - timeOf(a));
  return [
    ...timed,
    ...d.sheds.filter((s) => s.date === key).map((entry): DayEntry => ({ kind: 'shed', entry })),
    ...d.measurements.filter((m) => m.date === key).map((entry): DayEntry => ({ kind: 'measurement', entry })),
    ...d.visits.filter((v) => v.date === key).map((entry): DayEntry => ({ kind: 'vetVisit', entry })),
  ];
}

/** The Day sheet's list for one pet and day, read fresh (useLiveQuery re-runs it on every change). */
export async function loadDayEntries(petId: string, key: string): Promise<DayEntry[]> {
  const [feedings, regurgitations, poops, sheds, measurements, readings, notes, visits] = await Promise.all([
    listFeedings(petId),
    listRegurgitations(petId),
    listPoops(petId),
    listSheds(petId),
    listMeasurements(petId),
    listHabitatReadings(petId),
    listNotes(petId),
    listVetVisits(petId),
  ]);
  return buildDayEntries({ feedings, regurgitations, poops, sheds, measurements, readings, notes, visits }, key);
}

const time = (at: string): string => format(parseISO(at), 'h:mm a');
const join = (parts: (string | false | undefined)[]): string => parts.filter(Boolean).join(' · ');

/** The icon, title and one-line detail of a Day sheet row. */
export function describeEntry(item: DayEntry, units: Units): { icon: string; title: string; detail: string } {
  switch (item.kind) {
    case 'feeding': {
      const f = item.entry;
      const outcome = f.outcome === 'refused' ? 'Refused' : item.regurgitated ? 'Regurgitated' : 'Ate it';
      return { icon: foodIcon(f.foodItem), title: `${f.quantity} ${f.foodItem}`, detail: join([time(f.at), outcome, f.notes]) };
    }
    case 'poop': {
      const p = item.entry;
      return { icon: '💩', title: 'Poop', detail: join([time(p.at), poopKindLabel(p.kind), p.notes]) };
    }
    case 'shed': {
      const s = item.entry;
      const blue = s.inBlueDate && `in blue ${format(parseDateKey(s.inBlueDate), 'MMM d')}`;
      return { icon: '🐍', title: 'Shed', detail: join([shedQualityLabel(s.quality), blue, s.notes]) };
    }
    case 'measurement': {
      const m = item.entry;
      return {
        icon: '⚖️',
        title: 'Weight & length',
        detail: join([
          m.weightG !== undefined && formatWeight(m.weightG, units.weight),
          m.lengthMm !== undefined && formatLength(m.lengthMm, units.length),
        ]),
      };
    }
    case 'reading': {
      const r = item.entry;
      return {
        icon: '🌡️',
        title: 'Habitat reading',
        detail: join([
          time(r.at),
          r.warmC !== undefined && `Warm ${formatTemp(r.warmC, units.temp)}`,
          r.coolC !== undefined && `Cool ${formatTemp(r.coolC, units.temp)}`,
          r.humidityPct !== undefined && `${formatHumidity(r.humidityPct)} RH`,
        ]),
      };
    }
    case 'note':
      return { icon: '📝', title: 'Note', detail: join([time(item.entry.at), item.entry.text]) };
    case 'vetVisit':
      return { icon: '🩺', title: 'Vet visit', detail: join([item.entry.reason, item.entry.clinic]) };
  }
}
```

- [ ] **Step 5: Create `src/features/day/DaySheet.tsx`**

```tsx
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import type { Pet } from '../../domain/types';
import { parseDateKey } from '../../domain/dates';
import { lastMeal, nextFeedingDue } from '../../domain/feeding';
import type { Units } from '../../domain/units';
import { deleteFeeding, listFeedings } from '../../db/feedings';
import { deletePoop } from '../../db/poops';
import { deleteShed } from '../../db/sheds';
import { deleteMeasurement } from '../../db/measurements';
import { deleteHabitatReading } from '../../db/habitat';
import { deleteNote } from '../../db/notes';
import { deleteVetVisit } from '../../db/vetVisits';
import type { Restore } from '../../db/restore';
import { Card } from '../../ui/Card';
import { Sheet } from '../../ui/Sheet';
import { SheetHeader } from '../../ui/SheetHeader';
import { useUnits } from '../settings/useUnits';
import { deleteEntry, type EntryKind } from '../undo/deleteEntry';
import EditFeedingSheet from '../feedings/EditFeedingSheet';
import LogFeedingSheet from '../feedings/LogFeedingSheet';
import LogPoopSheet from '../poop/LogPoopSheet';
import LogShedSheet from '../sheds/LogShedSheet';
import LogMeasurementSheet from '../weight/LogMeasurementSheet';
import LogHabitatSheet from '../habitat/LogHabitatSheet';
import NoteSheet from '../notes/NoteSheet';
import VetVisitSheet from '../vet/VetVisitSheet';
import { describeEntry, loadDayEntries, type DayEntry } from './dayEntries';

const REMOVE: Record<EntryKind, (id: string) => Promise<Restore>> = {
  feeding: deleteFeeding,
  poop: deletePoop,
  shed: deleteShed,
  measurement: deleteMeasurement,
  reading: deleteHabitatReading,
  note: deleteNote,
  vetVisit: deleteVetVisit,
};

type AddKind = 'feeding' | 'poop' | 'shed' | 'measurement';

/** Spec Part 1 §1.3: "Add to this day". */
const ADD: { kind: AddKind; label: string }[] = [
  { kind: 'feeding', label: 'Feeding' },
  { kind: 'poop', label: 'Poop' },
  { kind: 'shed', label: 'Shed' },
  { kind: 'measurement', label: 'Weight' },
];

interface Props {
  pet: Pet;
  /** The day to show (yyyy-MM-dd); null shows nothing. */
  dayKey: string | null;
  onClose: () => void;
  now?: Date;
}

/** Spec Part 1 §1.3: everything logged for the pet on one day, with Edit, Delete (Undo) and "Add to this day". */
export default function DaySheet({ dayKey, ...rest }: Props) {
  if (!dayKey) return null;
  return <DayView key={dayKey} {...rest} dayKey={dayKey} />;
}

/** The edit or add sheet open on top of the day; the day's list is hidden meanwhile. */
type Open = { edit: DayEntry } | { add: AddKind } | null;

function DayView({ pet, dayKey, onClose, now }: Omit<Props, 'dayKey'> & { dayKey: string }) {
  const entries = useLiveQuery(() => loadDayEntries(pet.id, dayKey), [pet.id, dayKey]);
  const feedings = useLiveQuery(() => listFeedings(pet.id), [pet.id]);
  const units = useUnits();
  const [open, setOpen] = useState<Open>(null);
  const back = () => setOpen(null);

  if (!entries || !feedings || !units) return null;
  if (open && 'edit' in open) return <EditSheet item={open.edit} pet={pet} now={now} onClose={back} />;
  if (open && 'add' in open) {
    switch (open.add) {
      case 'feeding':
        return (
          <LogFeedingSheet
            pet={pet}
            open
            date={dayKey}
            lastMealAt={lastMeal(feedings)?.at}
            currentDue={nextFeedingDue(pet, feedings)}
            now={now}
            onClose={back}
          />
        );
      case 'poop':
        return <LogPoopSheet pet={pet} open date={dayKey} now={now} onClose={back} />;
      case 'shed':
        return <LogShedSheet pet={pet} open date={dayKey} now={now} onClose={back} />;
      case 'measurement':
        return <LogMeasurementSheet pet={pet} open date={dayKey} now={now} onClose={back} />;
    }
  }

  const title = format(parseDateKey(dayKey), 'EEE, MMM d');
  return (
    <Sheet open onClose={onClose} title={title}>
      <SheetHeader photoId={pet.photoId} species={pet.species} title={title} subtitle={pet.name} />
      <div style={{ marginTop: 8 }} />
      {entries.length === 0 && <p className="muted">Nothing logged on this day.</p>}
      {entries.map((item) => (
        <DayEntryRow
          key={`${item.kind}-${item.entry.id}`}
          item={item}
          units={units}
          onEdit={() => setOpen({ edit: item })}
          onDelete={() => deleteEntry(item.kind, () => REMOVE[item.kind](item.entry.id))}
        />
      ))}
      <div className="label">Add to this day</div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {ADD.map((a) => (
          <button key={a.kind} type="button" className="btn" onClick={() => setOpen({ add: a.kind })}>
            {a.label}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

interface DayEntryRowProps {
  item: DayEntry;
  units: Units;
  onEdit: () => void;
  onDelete: () => void;
}

/** One entry of the Day sheet: icon, title, detail, Edit and Delete. Every row goes through here. */
export function DayEntryRow({ item, units, onEdit, onDelete }: DayEntryRowProps) {
  const { icon, title, detail } = describeEntry(item, units);
  return (
    <Card role="article" aria-label={title}>
      <div className="row">
        <span aria-hidden="true" style={{ fontSize: 20 }}>{icon}</span>
        <div className="grow">
          <b>{title}</b>
          {detail && <div className="muted">{detail}</div>}
        </div>
      </div>
      <div className="row" style={{ marginTop: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onEdit}>Edit</button>
        <button type="button" className="btn btn-danger" onClick={onDelete}>Delete</button>
      </div>
    </Card>
  );
}

/** The matching edit sheet for a row. */
function EditSheet({ item, pet, now, onClose }: { item: DayEntry; pet: Pet; now?: Date; onClose: () => void }) {
  switch (item.kind) {
    case 'feeding':
      return <EditFeedingSheet feeding={item.entry} onClose={onClose} />;
    case 'poop':
      return <LogPoopSheet pet={pet} open poop={item.entry} now={now} onClose={onClose} />;
    case 'shed':
      return <LogShedSheet pet={pet} open shed={item.entry} now={now} onClose={onClose} />;
    case 'measurement':
      return <LogMeasurementSheet pet={pet} open measurement={item.entry} now={now} onClose={onClose} />;
    case 'reading':
      return <LogHabitatSheet pet={pet} open reading={item.entry} now={now} onClose={onClose} />;
    case 'note':
      return <NoteSheet pet={pet} open note={item.entry} now={now} onClose={onClose} />;
    case 'vetVisit':
      return <VetVisitSheet pet={pet} open visit={item.entry} now={now} onClose={onClose} />;
  }
}
```

- [ ] **Step 6: In `src/features/feedings/LogFeedingSheet.tsx`, replace**

```tsx
  currentDue: Date | null;
  now?: Date;
}
```

with:

```tsx
  currentDue: Date | null;
  now?: Date;
  /** A new feeding starts on this day (yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons. */
  date?: string;
}
```

- [ ] **Step 7: In `src/features/feedings/LogFeedingSheet.tsx`, replace**

```tsx
function LogFeedingForm({ pet, open, onClose, lastMealAt, currentDue, now: fixedNow }: Props) {
  const [now] = useState(() => fixedNow ?? new Date());
  const foods = useLiveQuery(() => listFoodItems(), []);
  const [date, setDate] = useState(dateKey(now));
```

with:

```tsx
function LogFeedingForm({ pet, open, onClose, lastMealAt, currentDue, now: fixedNow, date: startDate }: Props) {
  const [now] = useState(() => fixedNow ?? new Date());
  const foods = useLiveQuery(() => listFoodItems(), []);
  const [date, setDate] = useState(startDate ?? dateKey(now));
```

- [ ] **Step 8: In `src/features/feedings/LogFeedingSheet.tsx`, replace**

```tsx
  const [foundDate, setFoundDate] = useState(dateKey(now));
```

with:

```tsx
  const [foundDate, setFoundDate] = useState(startDate ?? dateKey(now));
```

- [ ] **Step 9: In `src/features/pets/PetProfile.tsx`, replace**

```tsx
import LogShedSheet from '../sheds/LogShedSheet';
```

with:

```tsx
import LogShedSheet from '../sheds/LogShedSheet';
import DaySheet from '../day/DaySheet';
```

- [ ] **Step 10: In `src/features/pets/PetProfile.tsx`, replace**

```tsx
  const [sheet, setSheet] = useState<QuickSheet | null>(null);
```

with:

```tsx
  const [sheet, setSheet] = useState<QuickSheet | null>(null);
  const [day, setDay] = useState<string | null>(null);
```

- [ ] **Step 11: In `src/features/pets/PetProfile.tsx`, replace**

```tsx
          dotDays={entryDays(husbandry)}
          onPrev={() => shift(-1)}
          onNext={() => shift(1)}
        />
```

with:

```tsx
          dotDays={entryDays(husbandry)}
          onPrev={() => shift(-1)}
          onNext={() => shift(1)}
          onSelectDay={setDay}
        />
```

- [ ] **Step 12: In `src/features/pets/PetProfile.tsx`, replace**

```tsx
      <LogShedSheet open={sheet === 'shed'} pet={pet} now={now} onClose={close} />
```

with:

```tsx
      <LogShedSheet open={sheet === 'shed'} pet={pet} now={now} onClose={close} />
      <DaySheet pet={pet} dayKey={day} now={now} onClose={() => setDay(null)} />
```

- [ ] **Step 13: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0. Run `npm test` two more times: it must pass every time, with no "not wrapped in act(...)" warnings, no "Not implemented: window.confirm" and no unhandled errors in the output.

- [ ] **Step 14: In `docs/iphone-checklist.md`, replace**

```markdown
**Send a test notification** still works (backups never carry the notification settings).
```

with:

```markdown
**Send a test notification** still works (backups never carry the notification settings).

**Fix a wrong entry (Plan 5).** Run 33–37 on the iPhone (Home Screen app).

33. **Edit an entry:** pick a pet → **Poop** → **Edit** on an entry → change the kind and the date → **Save changes**: the entry shows the new kind and moved to that day. Do the same on **Sheds**, **Weight & length** (switch Settings to oz first: the sheet shows the weight in oz, and saving without touching it keeps the number exactly as it was) and **Habitat** (the new **Readings** list under the chart).
34. **Delete with Undo:** on Poop, tap **Delete**: the entry disappears at once (no "Are you sure?") and "Poop deleted" with **Undo** shows above the tab bar. Tap **Undo**: it's back. Delete another and wait: after about 10 seconds the toast goes away and the entry stays deleted. On **Feedings**, delete a meal marked Regurgitated, then **Undo**: the meal, its Regurgitated mark and any pushed-back next feeding on the profile come back. Delete a vet visit with a photo, then **Undo**: the photo is back too.
35. **Day sheet:** on the pet's profile, days with a poop, shed, weight, habitat reading, note or vet visit have a small dot under the number (also on green and red feeding days). Tap such a day: a sheet like "Wed, Nov 18" lists everything that day, newest first. **Edit** one entry and save: you're back on the day's list with the change. **Delete** one: the Undo toast shows above the sheet, and **Undo** works while the sheet stays open. Tap a day with nothing: "Nothing logged on this day."
36. **Add to this day:** open the Day sheet of a past day → **Poop**: the sheet opens on that day; save: the poop is listed on that day. **Feeding**, **Shed** and **Weight** open on that day too.
37. **Still asks first:** **Delete pet** (Edit pet) and **Remove task** (a care task) still ask before they happen.
```

- [ ] **Step 15: Commit**

```bash
git add -A
git commit -m "feat: Day sheet: everything logged on a day, with edit, delete and add

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

## Hand-off (controller only)

After Task 7 is reviewed and merged to `main` (Git Bash, repo root):

```bash
git status --short && git log --oneline -8
npm test && npm run typecheck && npm run build
GH_TOKEN="$(gh auth token --user JosephSester)" git push
GH_TOKEN="$(gh auth token --user JosephSester)" gh run watch --repo JosephSester/RepTender --exit-status
```

Expected: a clean tree; tests, typecheck and build pass; the GitHub Actions deploy is green. The phones get the update through the existing "update available" prompt (`registerType: 'prompt'`). Then run checklist items 33–37 on the iPhone (and spot-check 34–35 on the Android phone). Nothing in this plan touches the push service, so no server deploy.

Done when: every spec Part 1 item has shipped (Edit on every kind of entry including its date; Delete at once with a 10-second Undo for feedings, poops, sheds, measurements, habitat readings, notes and vet visits; pets and care tasks still confirm; the Day sheet with Edit, Delete and "Add to this day"; dots on the profile calendar), `npm test` passes, and checklist items 33–37 pass on the iPhone.
