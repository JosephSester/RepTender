# SDD ledger — plan: docs/superpowers/plans/2026-12-12-reptender-plan-6-shared-pets.md

Spec: docs/superpowers/specs/2026-12-12-reptender-fix-entries-and-sharing-design.md (Part 2)
Branch: feat/plan-6-shared-pets (from main 5d299c3)

## Pre-flight scan
Plan author rebased onto 8e1edef and applied all tasks by script to a fresh clone: every replace matched once; RED steps failed (T10: 6/7, "unshared pet" passes first; chip checks share a test); tsc clean and npm test green after each task (app 518→582, server 36→72); build clean; byte-identical tree; 3 green final runs. Local server run (first version, server code unchanged) passed create/invite/join/sync/leave/stop/429/CORS/restart.

| Pair / task | Finding |
|---|---|
| T1 shareValidate/shares ↔ T2 shareRoutes | T2 consumes openShares + validators: consistent (validated) |
| T2 routes ↔ T4 shareApi + mockShareServer | client mirrors routes/payloads: consistent (validated); fake server must track real routes (review point) |
| T3 schema v3 / validRow ↔ T6 sync engine | T6 uses validRow + DEVICE_ONLY_TABLES: consistent |
| T5 shareRows ↔ T6 engine | shared form/canonical JSON/notices consumed by T6: consistent |
| T6 engine ↔ T7 ShareSync ↔ T8/T9 screens ↔ T10 leave/restore | exclusive(), sync, leave/stop interfaces: consistent (validated) |
| T10 AuthorChip ↔ Plan 5 DayEntryRow/Habitat Readings | replace blocks match 8e1edef: consistent |
| T11 checklist 38–49 ↔ Plan 5 33–37 | no clash |
| Each task internally | tests vs code validated by application |

Ruling: accept the plan's 12 decisions (per-notice tags, count+size batches, members map, per-share files with 8 MB cap, since>seq answers from 0, remote pet deletes ignored, two-step join, shared archive, restore leaves shares, duplicate notices accepted, Undo after synced delete re-sent without notice, remote vet delete removes local photos) — consistent with spec intent — cost if wrong: targeted follow-ups.
Ruling: dispatch batches: T1+T2 (server), T3 (+ the one-line VetScreen.test cleanup() fix for the known flaky test), T4+T5, T6 alone, T7, T8, T9, T10+T11 (steps 1,2,4,5). T11 step 3 rehearsal and T12 deploy are controller-only — cost if wrong: larger review surfaces.
Ruling: implementers sonnet; reviewers sonnet except T6 (sync engine) and the final review on opus — cost if wrong: extra fix rounds.
Task 1+2: dispatched (BASE 5d299c3)
Task 1+2: implementer done (efba657, 49370d8); review dispatched (sonnet)
Task 1+2: complete (commits 5d299c3..49370d8, review clean: spec ✅, approved)
Task 1+2: minor (deferred): share-count check before async create can overshoot 50 under concurrent POSTs
Task 1+2: minor (deferred): unauthenticated create with no rate limit/expiry can fill 50 slots; join lockout is service-wide (plan-mandated) — flag to owner
Task 1+2: minor (deferred): notify() "never rejects" lacks try/catch (unhandled rejection is logged, not fatal)
Task 1+2: minor (deferred): corrupt share file at request time could log a JSON snippet via "request failed: <message>"
Task 1+2: minor (deferred): BEARER regex duplicates TOKEN; isToken unused
Task 1+2: minor (deferred): test gaps (malformed bearer, 415, ShareFull 413 via route, 405s, 409 not counted, device notified after join)
Task 1+2: minor (deferred): leftover *.json.tmp after crash never removed
Task 3: dispatched (BASE 49370d8)
Task 1+2: minor (deferred): flaky server test shareRoutes.test.js:212 "huge" body → fetch ECONNRESET once (server answers 413 from Content-Length while client is still sending). Ruling: fix in the final fix wave (server drains/answers with Connection: close, or the test tolerates a reset) — cost if wrong: an occasional red npm test.
Task 3: implementer done (01ab658, 0b81360); review dispatched (sonnet)
Task 3: ⚠️ "restore then leaves each share" — resolved: Task 10 (ImportBackup warns and leaves shares), per plan File Structure.
Task 3: complete (commits 49370d8..0b81360, review clean)
Task 3: minor (deferred): validRow doesn't check id / prototype keys (safe: only spec keys copied)
Task 3: minor (deferred): schema.test V2_STORES hand-copied fixture may drift
Task 4+5: dispatched (BASE 0b81360)
Task 4+5: implementer done (24331bf, c09118b); review dispatched (sonnet)
Task 4+5: ⚠️ buildNotices ≤3/summary has no caller yet — check at Task 6 review.
Task 4+5: complete (commits 0b81360..c09118b, review clean: spec ✅, no Critical/Important)
Task 4+5: minor (deferred): fake share server answers 404 (real: 401) for missing/malformed Bearer; 400/405 paths unmodelled; limits/expiry/429 unmodelled; docstring overclaims "behaves like"
Task 4+5: minor (deferred): fake newCode collisions (0/1→Z mapping)
Task 4+5: minor (deferred): shareApi clears its 30 s timeout once headers arrive; a stalled body hangs res.json()
Task 4+5: minor (deferred): ENTRY_TABLES and byteLength untested
Task 6: dispatched (BASE c09118b)
Task 6: implementer done (9bf1b99); review dispatched (opus)
Task 6: review: Needs fixes — Important: care completions applied before their (later-edited) task are skipped by belongsTo and lost forever as lastSeq advances (reviewer confirmed with a focused test). Plan-mandated code.
Task 6: Ruling: fix it (apply records parents first: stable sort pets → careTasks → rest inside applyRecords) + regression test — spec says every member sees everything; losing completions breaks that — cost if wrong: none beyond a small diff.
Task 6: ⚠️ items for later tasks: Start sharing/Join/restore go through exclusive() (T8–T10); Join must write bases for its own rows so the first round doesn't notify old history (T9); Join's use of applyRecords benefits from the same fix (T9).
Task 6: minor (deferred): duplicate notices after a lost answer (accepted by plan decision 10)
Task 6: minor (deferred): orphan rows if the pet is deleted during a round (skip non-pet records when the pet is gone)
Task 6: minor (deferred): rows >16 KB never sent and remote edits of them skipped; edit-back-to-base during a round leaves a mismatch
Task 6: minor (deferred): intermediate batch answers discarded (bandwidth)
Task 6: minor (deferred): push-device logic duplicated inline
Task 6: minor (deferred): errorText hides non-ShareApi errors with no console detail
Task 6: fix round 1/5 (1 addressed, 0 open — care completions before task; commits 9bf1b99..c835e78)
Task 6: complete (commits c09118b..c835e78, review clean after round 1)
Task 6: minor (deferred): completion and its later-edited task split across pages (more: true, page size 2000) still skips the completion — rare; final review to triage
Task 7: dispatched (BASE c835e78)
Task 7: implementer done (21567c2; 557 = plan 556 + Task 6 regression test; no separate RED run); review dispatched (sonnet)
Task 7: ⚠️ 557 vs 556 — resolved: +1 is Task 6's regression test (552 = 551+1; 552+5 = 557).
Task 7: Ruling: accept the missing RED run (Important, process) — the plan author's validation already ran this task's test file against the pre-task tree and saw it fail (missing module); the code matches the brief verbatim — cost if wrong: a test that can't fail (low; it asserts request bodies and db rows). Future dispatches restate "see it fail first".
Task 7: complete (commits c835e78..21567c2, review approved)
Task 7: minor (deferred): local-change and on-open sync run even when the page is hidden (per brief)
Task 7: minor (deferred): one extra empty round after each upload
Task 7: minor (deferred): timing-sensitive ShareSync test (pause(30) vs delayMs 80; fixed pause(200)) — flake risk
Task 8: dispatched (BASE 21567c2)
Task 8: implementer done (882f3e1; 568 = plan 567 + Task 6 regression test); review dispatched (sonnet)
Task 8: ⚠️ syncShare/stopOrLeave in exclusive() — resolved: syncEngine.ts:148 (syncShare), :155 and :165 (leave/stop) all use exclusive().
Task 8: ⚠️ iOS share sheet / clipboard / 375 px — to checklist 39 and controller preview.
Task 8: review: Needs fixes — Important: unknown pet on #/pets/:id/share renders blank forever (share live query undefined when no petId) instead of "Pet not found". Plan-mandated code; Ruling: fix (check pet === null first) + test — cost if wrong: none.
Task 8: minor (deferred): defaultName uses shares.at(-1) by random id, not most recent
Task 8: minor (deferred): Send invite double-tap → second navigator.share throws → "Invite copied" while sheet open
Task 8: minor (deferred): clipboard fallback after failed share may lose iOS user activation (code is shown anyway)
Task 8: minor (deferred): "Sharing X has stopped." fallback copy not in spec
Task 8: minor (deferred): test gaps (AbortError, clipboard rejection, Leave confirm text)
Task 8: fix round 1/5 (1 addressed, 0 open — unknown pet blank screen; commits 882f3e1..58a5524)
Task 8: complete (commits 21567c2..58a5524, review clean after round 1)
Task 8: minor (deferred): ShareScreen.tsx:42 comment says "before the live queries" (it's before the loading check)
Task 9: dispatched (BASE 58a5524)
Task 9: implementer done (ed703d5; 578 = 575 + T6 + T8 regression + 1 extra syncBase test); review dispatched (sonnet)
Task 9: ⚠️ applyRecords silently skips invalid child rows on join — resolved: by design (Task 6 spec: received rows validated, invalid ones skipped); rows on the server came from phones running the same validation, so a skip means corrupt data, not normal flow.
Task 9: complete (commits 58a5524..ed703d5, review approved)
Task 9: minor (deferred): unmount during "Joining…" queues cancelJoin after completeJoin → local share row left dead (ms window)
Task 9: minor (deferred): test gaps — join rollback on failure, replaced pet's vet photos deleted, leave-on-unmount after Find
Task 9: minor (deferred): rejoin offers a pet with an active local share; joining drops that share row without leaving server membership
Task 10+11: dispatched (BASE ed703d5); T11 steps 1,2,4,5 only
Task 10+11: implementer done (33cc5e0, b12a3e5; app 585 = 582 + 3); review dispatched (sonnet)
Task 10+11: complete (commits ed703d5..b12a3e5, review approved)
Task 10+11: minor (deferred): import warning counts stopped shares too ("also stops sharing" when none active)
Task 10+11: minor (deferred): any stopOrLeave failure (5xx/401 too) shows the offline copy
Final review: dispatched (MERGE_BASE 5d299c3, opus)
Task 11 Step 3 (controller rehearsal, at b12a3e5): real server (throwaway in-memory VAPID keys, scratchpad DATA_DIR) + production build pointed at it, two origins (localhost:4173 = Dad, 127.0.0.1:4173 = Alex). Passed: start sharing (code shown, Shared chip); join by lower-case code without dash in place of "Noods" (replace warning, Noods gone, Dad's feeding arrives); Alex poop → Dad sees it with Alex chip; Dad note → Alex sees it with Dad chip (after reopen, per design); members list; Leave (confirm copy, chip gone, Dad's list shows only You); new code → rejoin offers only "Yes, it's my Noodle"; Stop sharing (confirm copy) → Alex shows "Dad stopped sharing Noodle. Your copy stays on this phone."; server log has no tokens/codes/names; no console errors except the expected 404 that signals the stop. Not covered: photos, push notifications, backup file inspection (no download), real phones. Temp files and keys deleted; launch.json restored.
Final review: With fixes (no Critical). Ruling: one fix wave = I1 skip locally-invalid rows in readSharedRows; I2 refuse joining a share this phone already has (leave new membership, inline error); I3 keep this phone's vet photos for visits that come back on an in-place join; I4 treat 404 as stopped only for error 'share not found'; I5 keep the 30 s timeout over the body read; I6 cap share requests in flight at 4 (503) — cheap, protects reminders; plus cheap minors: flaky huge-body test, cancelJoin early return after a completed join, generic error for corrupt share file at request time, ShareScreen comment, MAX_BATCH_BYTES 1.5 MB → 512 KB (15 s server request timeout on slow uplinks) — cost if wrong: small, reviewed diffs.
Final review: triage closed — T6 completion/task split across pages is not an issue (pull() gathers all pages before applyRecords); T10 import warning already filters active shares.
Final review: parked (owner-facing) — unauthenticated share create / 50-slot fill and service-wide join lockout remain (spec design); ops note to add in memory: prune /var/lib/reptender-push/shares if slots fill; never restore shares/ from an old copy while phones sync.
Final review: fix wave done (b12a3e5..4b23aa3; app 598, server 74); scoped re-review dispatched (sonnet)
Final review: fix wave re-reviewed: 11/11 addressed (+ join refusal for another active share of the same pet: kept).
Final review: parked — share in-flight slot taken before auth; 4 stalled unauthenticated connections can make share routes answer 503 for ~10-45 s (reminders unaffected, self-clearing) — Ruling: accept for a family app — cost if wrong: brief sync delays under a deliberate attack.
Final review: parked — a row already in syncBase that later fails validRow is sent as a delete (same as existing size/id skips) — Ruling: accept (rows are validated on entry) — cost if wrong: an entry disappears on the other phone after a future schema tightening.
Task 12 (controller deploy, 2026-12-13): pre-flight OK (both active, health 200, Caddy block proxies all paths, node v22.23.1). state.json.before-plan6 backup; new code in /opt/reptender-push (old kept as /opt/reptender-push.old); npm ci --omit=dev; restart → "2 devices, 0 shares"; health ok; join probe 404; CORS preflight 204 with Authorization; shares/ dir 0700 reptender-push; StockDash services + Caddy active. App pushed to main (4b23aa3).
