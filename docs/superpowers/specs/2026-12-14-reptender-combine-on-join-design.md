# RepTender: "Combine both" when joining a shared pet

Date: 2026-12-14. Extends Part 2 of `2026-12-12-reptender-fix-entries-and-sharing-design.md` (Plan 6, live since 2026-12-13).

## Why

Both family phones made their own profile of the same pet before sharing existed, and each logged different care entries. Today, joining "in place of" your own pet replaces your entries with the sharer's, so one phone's history is lost. The owner asked for a **Combine both** option that keeps everyone's entries.

## Owner decisions

- Joining with "Yes, it's my {pet}" offers a choice: **combine** (keep both phones' entries) or **use the sharer's only** (today's replace).
- In a combine, the **sharer's pet details win**: name, species, morph, feeding schedule, usual food, habitat targets, push-back. The receiver's **pet photo stays** (as today).
- Photos are still never shared.

## Join screen copy (final)

After "Yes, it's my {mine}" is selected, a second radio group appears under it:

- Heading: **What about {mine}'s records on this phone?**
- Option 1 (selected by default): **Combine with {sharer}'s**
  - Note under it: "Your entries and {sharer}'s are kept together. {sharer}'s pet details are used (name, feeding schedule, habitat targets). Your pet photo stays. Entries you both logged on the same day are kept once."
- Option 2: **Use {sharer}'s only**
  - Under it, today's text unchanged: "Your {mine}'s records on this phone will be replaced by {sharer}'s. Your pet photo stays." + "Make a backup first if you want to keep a copy." + **Export backup**.

"No, add it as a new pet" is unchanged and shows neither. The choice is offered for a rejoin (same pet id) too.

## What a combine does (one Dexie transaction, inside `exclusive()`)

1. **Collect** the local pet's rows: feedings, regurgitations, poops, sheds, measurements, habitat readings, notes, vet visits, the pet's care tasks (`petId` = the pet) and their completions. Care tasks for "All pets" (no `petId`) are never touched.
2. **Skip duplicates.** A local row is a duplicate of a received row of the same table when, on the same local calendar day (`at` or `date`):
   - feedings: same food item and outcome;
   - poops: same kind;
   - sheds, measurements, vet visits: same date;
   - habitat readings: same warm, cool and humidity values;
   - notes: same text (trimmed);
   - care tasks: same name (trimmed, case-insensitive), with no day rule. The local task's completions move to the matching received task.
   - care completions (after the task mapping): same task and same day.
   - regurgitations: these follow their feeding. If the feeding was a duplicate, the regurgitation points at the matching received feeding, unless that feeding already has one (then it is a duplicate too).
   - A duplicate local vet visit gives its local `photoIds` to the matching received visit (`photoIds` is local-only), so no vet photo is lost.
3. **Write** the received records as today (`applyRecords`, parents first). Then re-point every kept local row to the shared pet id and its mapped parents (task, feeding). Delete the old local pet row if its id differs, keeping its photo on the shared pet.
4. **No notifications for old history.** Each kept local row gets a `syncBase` tombstone (`json: null`) for its key. The next round therefore sends it as a change, but it is never "new" (Plan 6 decision 11), so it causes no notification. On the other phones these rows show the joiner's author chip. That is correct, because the joiner logged them.
5. Rows the sync engine would not send (rows failing `validRow`, rows over 16 KB, rows with odd ids) are still kept locally under the shared pet. They just never sync, the same as today.

## Not changing

- "Use {sharer}'s only" behaves exactly as today, including keeping vet photos of visits that come back.
- The server has no changes.
- The share limits are the same. A combine that pushes the share over 20 000 records gets the existing 413 on the next round, shown as the existing sync error.

## Phone checks (new checklist items 50–52)

- 50: combine with two different histories. Afterwards both phones show every entry, a same-day duplicate appears once, no "logged N things" notification arrives, and each entry's chip names the phone that logged it.
- 51: combine keeps the receiver's pet photo and vet photos.
- 52: "Use {sharer}'s only" still replaces, as in item 46.
