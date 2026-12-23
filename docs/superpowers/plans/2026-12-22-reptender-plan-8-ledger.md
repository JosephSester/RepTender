# SDD ledger — plan: docs/superpowers/plans/2026-12-22-reptender-plan-8-genetics.md

Spec: docs/superpowers/specs/2026-12-22-reptender-genetics-design.md. Branch feat/plan-8-genetics (from main bc51d47).

## Pre-flight scan
| Pair / task | Finding |
|---|---|
| T1 Gene types ↔ T2 rules/editor | same type; percent only with het in both |
| T1 absent vs [] ↔ T2 onSave always array ↔ T3 toInput | consistent |
| T1 parentPhotoIds / photoId ↔ T3 form photo clean-up | consistent |
| T1 applyRecords base = share's row ↔ pendingSignature | kept genes are re-sent once; test guards against a loop |
| T3 labels "Sire name" ↔ existing PetForm tests | kept unchanged (board says "Name"): avoids ambiguous labels |
| Each task internally | consistent |

Ruling: a missing genes key from another phone never erases genes; emptied lists travel as [] — an older app drops genes and resends the pet on a feeding log — cost if wrong: small rework in shareRows/applyRecords.
Ruling: one-time re-read of each share after updating (schema v4, lastSeq 0) — otherwise genes dropped by the older app never show — cost if wrong: one extra download.
Ruling: "Combine" keeps your genes only where the share has none — nothing typed is lost — cost if wrong: one helper.
Ruling: field labels stay "Sire name" etc.; "Remove photo" added for parents; closing the editor with changes asks first — cost if wrong: copy tweaks.
Task 1: dispatched (BASE 7d772b9)
Task 1: implementer done (838289c; app 644, server 74); review dispatched (opus: data and sync risk)
Task 1: concern "form drops parent genes until Task 3" — resolved: branch ships only after Task 3.
Ruling: combining with a share whose genes are [] uses the share's empty list — [] means the sharer emptied it on purpose — cost if wrong: one condition.
Task 2: dispatched alongside the Task 1 review (BASE 838289c; no shared files)
Task 1: review needs fixes — I1: the delayed whole-row resend of kept genes can revert the older phone's later pet edits.
Ruling: spec's "sends them again" beats the plan's "next round": applyRecords reports kept genes and round() sends once more at once, in the same syncShare — cost if wrong: one extra request per stripped row. Residual: app closed or offline between the two requests (seconds) — accepted.
Task 1: fix round 1/5 queued until Task 2 commits (shared working tree). Include minors 4 (tests), 5, 6.
Task 1: minor (deferred): percent accepted on visual/possible_het by the schema; labels must ignore it (Task 2 brief drops it).
Task 1: ⚠️ invalid gene makes the pet unshareable — resolved by the editor's rules (Task 2) and form (Task 3); check in final review.
Task 2: implementer done (25b11b1; app 686, server 74); review dispatched (sonnet)
Ruling: Save with no change doesn't call onSave (keeps "never set" absent) — better than the plan's "always" — cost if wrong: one line.
Ruling: commit trailers name the model that wrote the commit (Sonnet) — accurate — cost if wrong: none.
Task 1: fix round 1/5 dispatched (FIX_BASE 25b11b1)
Task 2: review needs fixes — I1: tapping a chip discards a typed or half-changed gene. Fix round 1/5 queued until Task 1's fix commits; include minors 1 (button text on rename), 2, 3, 4, 6, 7, 8.
Task 2: minor (deferred): radio groups have no arrow keys (same as ui/Segmented).
Task 2: ⚠️ gene list copied at open; a sync while the sheet is open is overwritten by Save — Ruling: same as the whole pet form today, last save wins — cost if wrong: re-enter a gene.
Task 2: ⚠️ Back gesture closes without the question — Ruling: same as every other sheet — cost if wrong: retype.
Task 1: fix round 1 done (1872f4f; app 689, server 74); scoped re-review dispatched (opus)
Task 1: Ruling: residual "extra request fails, then older phone edits" accepted — needs a dropped connection within seconds during mixed versions — cost if wrong: one reverted pet detail.
Task 2: fix round 1/5 dispatched (FIX_BASE 1872f4f)
Task 1: fix round 1/5 (4 addressed, 0 open; commits 25b11b1..1872f4f)
Task 1: complete (commits 7d772b9..838289c + 1872f4f, review clean)
Task 1: minor (deferred): no committed test for a share stopped (404) between the main and the extra request (probed OK)
Task 2: fix round 1 done (82ca60c; app 704, server 74); scoped re-review dispatched (sonnet)
Task 3: dispatched alongside it (BASE 82ca60c; GeneSheet's props are settled)
Task 2: fix round 1/5 (8 addressed, 0 open; commits 1872f4f..82ca60c)
Task 2: complete (commits 25b11b1 + 82ca60c, review clean)
Task 2: minor (deferred): Cancel looks tappable while saving (GeneSheet.tsx:228); chip outline and title wrap not yet seen in a browser
Task 3: implementer done (37f6e24, 94fddde; app 721, server 74, build clean); review dispatched (sonnet), final whole-branch review dispatched alongside (opus, MERGE_BASE bc51d47); their findings go into one fix wave.
Task 3: minor (deferred): sample Noodle's morph "Amel" next to "Amelanistic · het" (dev data only)
Task 3: complete (commits 82ca60c..94fddde, review clean)
Task 3: minor (deferred): add a save-fails-then-retry photo test (most valuable), Archive/Delete with a picked photo; pick() helper should wait for the form, not the row
Controller browser check (375 px, light + dark profile, light editor + Edit pet): cards, editor, chip outline, add/save of a custom gene all fine; no overflow.
Final review: Ready = Yes; 0 Critical, 0 Important. Ruling: one fix wave = join-screen copy, never send a delete for the pet row, backup.ts comment, older-phone parent-genes engine test, Cancel disabled while saving, save-fails-then-retry photo test + pick() helper, sample morph — small and user-facing or guarding data — cost if wrong: small reviewed diff.
Final review: parked — percent on non-het accepted by schema; arrow keys; 404-between-requests test; no message when a pet row is over 16 KB (~310 genes). Ruling: can wait.
Fix wave: dispatched (FIX_BASE 94fddde)
Fix wave: done (75e0174; app 726, server 74, build clean); scoped re-review dispatched (sonnet)
Fix wave: re-review all 7 addressed (94fddde..75e0174). Ready to merge.
