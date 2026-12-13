# SDD ledger — plan: docs/superpowers/plans/2026-12-12-reptender-plan-5-fix-entries.md

Spec: docs/superpowers/specs/2026-12-12-reptender-fix-entries-and-sharing-design.md (Part 1)
Branch: feat/plan-5-fix-entries (from main 44546ee)

## Pre-flight scan
Plan author applied tasks 1–7 in order to a fresh clone of main 31a4392 (only docs differ from 44546ee): every replace matched once, RED steps failed as written, tsc clean after each task, app 456→511 tests, server 36 unchanged, build clean, 3 green runs, TZ=UTC/Tokyo green.

| Pair / task | Finding |
|---|---|
| T1 Restore (db) ↔ T3 deleteEntry/UndoToast | T3 consumes the Restore returned by T1's deletes: consistent (validated) |
| T2 update fns ↔ T4/T5 edit sheets | T4/T5 call updatePoop/Shed/Measurement/HabitatReading with T2's Patch types: consistent (validated) |
| T3 deleteEntry ↔ T4/T5 "Delete this entry" ↔ T7 Day sheet Delete | all go through deleteEntry: consistent |
| T4/T5 sheets (date prop, entry prop) ↔ T7 Day sheet | consumed as defined: consistent |
| T6 entryDays/dotDays ↔ T7 PetProfile | both edit PetProfile; T7 applies after T6 (validated order) |
| Each task internally | tests match code (validated by application) |

Ruling: batch Tasks 1+2 (both src/db repository changes with tests) into one implementer + one review, and Tasks 4+5 (same-shape edit-mode work on four sheets) into one; 3, 6, 7 one each — cost if wrong: a larger review surface per dispatch.
Ruling: implementers on sonnet (plan carries full code; transcription + testing), task reviewers on sonnet, final review on opus — cost if wrong: an extra fix round.
Ruling: accept the plan author's 11 spec decisions (Habitat Readings list added since Habitat had no history; Day sheet order; toast names; one toast at a time incl. feeding toast; double-tap delete; feeding restore only restores push-back it cleared; unit-converted fields keep stored value when untouched; shed edit leaves in-blue mark; dots skip care completions; "Save changes"; no stacked sheets) — consistent with the spec's intent — cost if wrong: small copy/behaviour edits.
Task 1+2: dispatched (BASE 44546ee, implementer ac39008afbdb0729d, sonnet)
Task 1+2: ⚠️ resolved by controller: Dexie update with undefined removes the key (same pattern pets.ts already relies on, "Fields set to undefined are removed"); measurements validate() unchanged and exercised by test.
Task 1+2: minor (deferred): restore.test "already gone" covers poop/note/feeding/vet only (shed/measurement/habitat share deleteRow)
Task 1+2: minor (deferred): no test for vet-visit restore after pet deleted (code guards it)
Task 1+2: minor (deferred): deleteFeeding orphan branch still runs removeRegurgitations and returns nothingToRestore (old behaviour)
Task 1+2: complete (commits 44546ee..b388d8d, review clean)
Task 3: dispatched (BASE b388d8d)
Task 3: ⚠️ resolved by controller: Task 1 review confirmed deleteRow/deleteFeeding/deleteVetVisit return nothingToRestore for a missing row.
Task 3: minor (deferred): UndoToast restoring/inFlight state is component-wide; a toast replaced mid-Undo shows a disabled Undo until the old restore settles
Task 3: minor (deferred): UndoToast error clears one render after a new toast (brief code)
Task 3: minor (deferred): FeedingHistory import order (brief code)
Task 3: complete (commits b388d8d..1524890, review clean)
Task 4+5: dispatched (BASE 1524890)
Task 4+5: Ruling: plan-mandated weak test (HabitatScreen "untouched values keep exact stored numbers" can't detect re-conversion; length path unproven) — fix it: tests must seed values that don't round-trip — cost if wrong: a few extra test lines.
Task 4+5: Ruling: also fix the sync getByRole('dialog') after Edit in WeightScreen/HabitatScreen tests (sheets render after useUnits resolves; this race class broke CI before) — cost if wrong: none.
Task 4+5: minor (deferred): four sheets repeat title/onDelete/Save-Delete blocks (plan-mandated); candidate for final review
Task 4+5: minor (deferred): import ordering in WeightScreen.tsx / HabitatScreen.tsx (brief code)
Task 4+5: ⚠️ phone-width fit of Edit/Delete rows: covered by checklist + controller preview check at the end
Task 4+5: flaky (pre-existing, Plan 4): PushSync.test 'sends the full list when notifications are turned on again' failed 2 full runs under load (another agent runs suites in parallel); passes alone and at 3fa4c58 — carry to final fix wave (widen its waitFor)
Task 4+5: fix round 1/5 (2 addressed, 0 open — round-trip-proof unit tests; await edit sheets; commits 3fa4c58..c13151d)
Task 4+5: complete (commits 1524890..c13151d, review clean)
Task 6: dispatched (BASE c13151d)
Task 6: Ruling: keep e5ca597's 'Co-Authored-By: Claude Sonnet 5.5' trailer (accurate for the model that wrote it; no history rewrite) — cost if wrong: cosmetic
Note: Plan 6 written (untracked). Ruling: after Plan 5 merges to main, have the Plan 6 author re-base and re-validate Plan 6 on the new main (incl. AuthorChip in DayEntryRow and the Habitat Readings list) instead of applying replace blocks by meaning — cost if wrong: one more validation pass.
Task 6: ⚠️ resolved: typecheck clean proves HusbandryData fits EntryDayInput; .cal-day positioning checked by controller (see grep)
Task 6: minor (deferred): entryDays(husbandry) recomputed each render (negligible)
Task 6: minor (deferred): CalendarLegend doesn't explain the dot
Task 6: complete (commits c13151d..e5ca597, review clean)
Task 7: dispatched (BASE e5ca597)
Task 7: minor (deferred): dayEntries.ts describeEntry formats s.inBlueDate unguarded (plan-mandated; only corrupt data)
Task 7: minor (deferred): DaySheet runs a second live query (listFeedings) only for Add → Feeding (plan-mandated)
Task 7: minor (deferred): test gaps (Feeding saved after Add→Feeding; regurg found date; entry moved off the day leaves the list)
Task 7: complete (commits e5ca597..2208f3e, review clean)
Final review: dispatched (MERGE_BASE 44546ee, opus)
Final review: With fixes. Ruling: one fix wave = I1 toast/sheet overlap, I2 copy vet photo blobs before delete (+ checklist 34 reopen step), M3 feeding restore only if override still empty, M4 Habitat/Weight buttons on second row, M6 hide "Add to this day" for days after today, M7 hideUndoToast after backup restore, M10 FeedingHistory test restoreAllMocks, flaky PushSync waitFor timeout 5000, legend "Other entries" item (profile only) — cost if wrong: small UI changes the owner can see.
Final review: parked — M5 tap targets ~36 px (pre-existing .btn) — Ruling: keep; global .btn change is out of scope; checklist covers usability — cost if wrong: slightly fiddly taps.
Final review: parked — M9 identical Edit/Delete accessible names — Ruling: defer; visible copy fixed by spec — cost if wrong: screen-reader ambiguity.
Final review: carried to Plan 6 — M8 Undo after a synced delete re-sends as a new row and would notify — Ruling: Plan 6 must not notify for a row whose key already has a server tombstone (or accept) — decide during Plan 6 rebase.
Final review: fix wave (2208f3e..e6e7d59) re-reviewed: 9/9 addressed.
Final review: parked — vet delete copies photos from pre-transaction photoIds; an edit between reads could miss a photo — Ruling: accept (tiny window, one user per phone) — cost if wrong: a photo missing after a rare Undo.
Final review: parked — 150px toast padding is a fixed guess — Ruling: accept — cost if wrong: a long error line may overlap.
Controller preview check (375 px, dev server, sample data): Day sheet, Delete → "Poop deleted" toast below content, Undo restores; no console errors.
