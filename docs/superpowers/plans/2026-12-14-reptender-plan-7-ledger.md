# SDD ledger — plan: docs/superpowers/plans/2026-12-14-reptender-plan-7-combine-on-join.md

Spec: docs/superpowers/specs/2026-12-14-reptender-combine-on-join-design.md
Branch: feat/plan-7-combine-on-join (from main 5539605)

## Pre-flight scan
| Pair / task | Finding |
|---|---|
| T1 combineIntoShare / completeJoin(mode) ↔ T2 JoinScreen | T2 passes mode to completeJoin: consistent (validated by plan author) |
| T1 combine ↔ Plan 6 applyRecords / syncBase tombstones | uses existing APIs; tombstone = no notice (decision 11): consistent |
| T2 ↔ existing JoinScreen tests | 4 adjusted to pick "Use Dad's only": consistent with spec (replace no longer default) |
| T3 checklist 50–52 ↔ items 38–49 | appended; item 46 not edited (intro covers it) |
| Each task internally | validated by script application on fresh clone of 4474a83 |

Ruling: accept the plan author's 10 decisions (same id = share wins; one-for-one matching; parents-first order; day rule; completion/regurg mapping; refused visit photos deleted; combine default; never-sync rows kept with tombstone; old pet row deleted with photo moved; item 46 unedited) — consistent with spec — cost if wrong: targeted follow-ups.
Ruling: dispatches: T1 alone (+ fix the two known flaky tests PushSync "sends the full list…" and HabitatScreen "Delete this entry…", separate commit, since npm test gates every commit and deploy); T2+T3 together. Implementers sonnet, reviewers sonnet; final review opus — cost if wrong: extra rounds.
Task 1: dispatched (BASE 5539605)
Task 1: implementer done (be1d66d, d5f0508); review dispatched (sonnet)
Task 1: complete (commits 5539605..d5f0508, review clean)
Task 1: minor (deferred): DB-level tests missing for duplicate vet visit handing its photos to the received visit, the bulkDelete branch, orphanPhotos, regurg riding a deduped feeding, rejoin through combineIntoShare (planner half is tested)
Task 1: minor (deferred): receivedRows duplicates applyRecords' acceptance checks (drift risk)
Task 1: minor (deferred): tombstones written for never-sent rows (harmless)
Task 1: minor (deferred): PushSync waitFor ≥1 PUT loses the "no extra PUT" check — add pause + toHaveLength(2) at the end
Task 2+3: dispatched (BASE d5f0508)
Task 2+3: implementer done (52f5e28, 47274fe); review dispatched (sonnet)
Task 2+3: ⚠️ completeJoin ignores mode without replacePetId — resolved: joinActions.ts:93 `if (replacePetId && mode === 'combine')`.
Task 2+3: complete (commits d5f0508..47274fe, review approved)
Task 2+3: minor (deferred): radiogroup labels duplicated by a visible div (fieldset/legend or aria-labelledby nicer); notes not tied via aria-describedby
Task 2+3: minor (deferred): .choice-note fixed 30px indent (check at 375 px)
Task 2+3: minor (deferred): mode not reset to combine on re-find / pet change
Final review: dispatched (MERGE_BASE 5539605, opus)
Final review: With fixes. Ruling: one fix wave = I1 measurements duplicate only when same day AND same kind (weight vs length) — spec intent "same entry" over literal "same date" — cost if wrong: an extra same-day weight row; + DB tests (rejoin through combineIntoShare, duplicate visit hands photos, regurg rides deduped feeding); PushSync final toHaveLength(2) after pause; checklist variant for a different-id combine and a note that entries deleted while unshared can come back; a local active care task never merges into an archived received task — cost if wrong: small reviewed diffs.
Final review: parked — >20 000-record combines re-send each minute after 413 (existing engine behaviour); row-by-row writes (perf); dangling sire/dam links to the deleted old pet (same as replace) — Ruling: can wait.
Final review: fix wave done (47274fe..7257aac; app 614, server 74); scoped re-review dispatched (sonnet)
Final review: re-review all 5 addressed (7257aac). Parked minors: archived-local→active-received fallback untested; checklist intro said "50–52" (fixed by controller, docs only).
