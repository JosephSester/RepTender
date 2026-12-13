# RepTender: Fix Entries (Plan 5) and Shared Pets (Plan 6): Design

Date: 2026-12-12. Approved by the owner in chat. The mockups are on the design board "RepTender: fix entries & shared pets" (claude.ai artifact `fcf3b85f-1c2c-447c-82ce-2977292c540b`).

RepTender is already built and live (https://josephsester.github.io/RepTender/, repo JosephSester/RepTender). These plans extend it; they never rebuild it. Read `2026-11-08-reptender-design.md` (the app) and `2026-11-22-reptender-push-notifications-design.md` (the push service) first.

## Owner decisions (verbatim intent)

- Fixing entries: "build it", as on the board (tap a day → everything that day with Edit / Delete; Edit for every kind of entry including its date; Delete with Undo).
- Sharing: the other person can **view and edit**.
- "If both phones share the same pet, the person sharing the pet has their pet data override the person receiving the pet data's phone."
- "When the other person logs something, my phone should notify me."
- "Photos should not be shared. Each phone can choose which photos to upload." Photos stay on each phone; each phone picks its own pet photo and vet-visit photos.

---

## Part 1: Fix a wrong entry (Plan 5)

Today: feedings have Edit + Delete (Feedings screen). Notes and vet visits have Edit + Delete. Poop, shed, weight/length and habitat readings have **Delete only**. Every delete asks `window.confirm` first.

### 1.1 Edit for every entry

- New repository functions, same validation as their `log…` twins, each sets `updatedAt`:
  - `updatePoop(id, patch: Partial<{at, kind, notes}>)`
  - `updateShed(id, patch: Partial<{date, quality, inBlueDate, notes}>)` (an emptied optional field is removed; `inBlueDate` must stay on/before `date`)
  - `updateMeasurement(id, patch: Partial<{date, weightG, lengthMm}>)` (at least one of weight/length must remain)
  - `updateHabitatReading(id, patch: Partial<{at, warmC, coolC, humidityPct}>)` (at least one value must remain)
- The existing log sheets (`LogPoopSheet`, `LogShedSheet`, `LogMeasurementSheet`, `LogHabitatSheet`) gain an edit mode: given an existing entry they open filled in, are titled "Edit poop" (etc.), save with the update function, and show a **Delete this entry** button. Changing the date/time moves the entry.
- Every history row on the Poop, Sheds, Weight and Habitat screens gets an **Edit** button next to Delete.
- The log sheets also accept an optional starting date (used by the Day sheet's "Add" buttons).

### 1.2 Delete with Undo

- Deleting an entry happens at once, without the "Are you sure?" popup, and a toast shows "<Thing> deleted" with an **Undo** button for 10 seconds (the same `TOAST_MS` as the feeding toast). Undo puts back exactly what was removed.
- Each entry delete function returns a restore function (`type Restore = () => Promise<void>`):
  - Feeding: restores the feeding, its regurgitations, and the pet's `nextFeedingOverride` as it was before.
  - Vet visit: restores the visit and its photos.
  - Others: restore the one row.
  - A restore whose pet no longer exists does nothing.
- Applies to feedings, poops, sheds, measurements, habitat readings, notes and vet visits. Deleting a **pet** or a **care task** keeps its confirm popup (too big to undo by accident).
- One undo toast at a time; a new delete replaces the old toast (the old delete stays done).

### 1.3 Day sheet

- Tapping a day on the pet profile's calendar opens a sheet "Wed, Nov 18" listing everything logged for that pet on that local day, newest first: feedings (with outcome / regurgitated), poops, sheds, weights/lengths, habitat readings, notes and vet visits. Each row: icon, title, detail, **Edit** (opens the matching edit sheet) and **Delete** (with Undo).
- Empty day: "Nothing logged on this day."
- Under the list: "Add to this day" with buttons Feeding, Poop, Shed, Weight that open the log sheet with that date pre-filled.
- The profile calendar shows a small dot under days that have any non-feeding entry, so it's clear which days hold something. Feeding marks stay as they are.

---

## Part 2: Share a pet with another phone (Plan 6)

### 2.1 What the people see

- **Pet profile → Share** (button in the hero's top bar, next to Edit). The Share screen:
  - First time: "Your name" (what the other phone will see, e.g. "Dad"), then **Start sharing**. The phone creates the share on the server.
  - A share code like `NBK4-H7PQ` (see 2.3) valid 24 hours for one phone, with **Send invite** (the phone's share sheet with a text message: "Join Noodle on RepTender. Open RepTender → Pets → Join a shared pet, and enter the code NBK4-H7PQ.") and **Copy code**. **New code** makes a fresh one.
  - "Caring for Noodle": the members by name ("You" for this phone), and who started sharing.
  - The phone that started sharing sees **Stop sharing** (removes the share for everyone; the other phones keep their own copy as a normal pet). Other phones see **Leave** (this phone keeps its copy as a normal pet).
- **Pets home → Join a shared pet** (a button under the pet list). The Join screen: the code and "Your name", **Find pet** → shows "Noodle · Corn Snake, shared by Dad". Then:
  - If this phone has pets, the question "Is this one of your pets?" with a choice of "No, add it as a new pet" and one option per local (unshared, unarchived) pet: "Yes, it's my Noodle". A pet with the same name (case-insensitive) is pre-selected.
  - Choosing a local pet shows: "Your Noodle's records on this phone will be replaced by Dad's. Your pet photo stays." The owner's data wins (owner decision). A backup reminder line: "Make a backup first if you want to keep a copy" with the existing Export backup button.
  - **Join** downloads the pet and its history and opens its profile.
- A shared pet shows a small "Shared" chip on its profile and on the pets list card.
- Each entry of a shared pet logged by **another** phone shows a small chip with that person's name (e.g. "Alex") on the history rows (Feedings, Poop, Sheds, Weight, Habitat, Notes, Vet, and the Day sheet). Entries made on this phone show no chip.
- **Notifications**: when another phone logs something new for a shared pet (feeding, regurgitation, poop, shed, weight, habitat reading, note, vet visit, care task done), every other member's phone that has notifications turned on gets one: "Alex fed Noodle" / "1 Pinky mouse · Ate it". Edits and deletes don't notify. If one sync has more than 3 new entries, one summary is sent instead: "Alex logged 5 things for Noodle". Tapping opens the pet. A phone never notifies itself.
- **Photos are never shared.** Each phone keeps and picks its own pet photo and vet-visit photos. A record arriving from another phone keeps this phone's own photo fields.

### 2.2 What is shared

For one shared pet, these rows are kept equal on all member phones:
- `pets`: that pet's row, except the local-only fields `photoId`, `sire.petId`, `dam.petId`.
- `feedings`, `regurgitations`, `sheds`, `poops`, `measurements`, `habitatReadings`, `notes`: rows with that `petId`.
- `vetVisits`: rows with that `petId`, except the local-only field `photoIds` (a new row from another phone arrives with `photoIds: []`).
- `careTasks` with that `petId` (not "All pets" tasks) and their `careCompletions`.
- Not shared: `photos`, `foodItems`, `settings`, all other pets.

Sending strips local-only fields. Receiving merges: the remote row plus this phone's existing local-only fields.

### 2.3 Server (the existing push service on the Hetzner box)

Same service, same process, same deploy. New state lives in `DATA_DIR/shares/<shareId>.json` (one file per share, atomic write like `state.json`).

- **Share**: `{ id, petName, species, createdAt, seq, members: { [memberId]: { name, tokenHash, role: 'owner'|'member', pushDeviceId?, joinedAt } }, invites: { [codeHash]: { expiresAt } }, records: { ["<table>:<id>"]: { seq, row | null, by: memberId, createdBy: memberId } } }`.
- Ids: `shareId` and `memberId` are 32 lowercase hex. The member **token** is 32 random bytes (base64url, 43 chars), returned once; the server stores only its SHA-256. Every share call sends `Authorization: Bearer <token>`; the server compares hashes in constant time.
- **Invite code**: 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31 symbols, ≈40 bits), shown as 4+4 with a dash, e.g. `NBK4-H7PQ`. Input is case-insensitive and ignores spaces and dashes. Stored hashed, valid 24 h, single use. A new code replaces older unused ones.
- **Join rate limit**: at most 20 failed join attempts per 10 minutes across the whole service; beyond that `429`.
- **Records**: last writer wins by arrival order. Each accepted change gets the next `seq`. `createdBy` is set the first time a key is written and kept on later edits; `by` is the last writer. A delete is stored as `row: null` (a tombstone) so other phones learn about it.
- Limits: 50 shares, 8 members per share, 20 000 records per share, row JSON ≤ 16 KB, ≤ 500 changes per request, request body ≤ 2 MB on share routes (the device routes keep their limit), member name 1–30 chars, petName ≤ 60, species ≤ 60.
- The server does not understand rows beyond: `table` is one of the shared table names, `id` is 1–64 chars `[A-Za-z0-9_-]`, `row` is a JSON object whose `id` equals `id`. The phones validate rows they receive.
- Routes (JSON, CORS as today plus the `Authorization` header):
  - `POST /api/shares` `{ name, petName, species, pushDeviceId? }` → `{ shareId, memberId, token }` (the caller is the owner).
  - `POST /api/shares/:id/invite` (owner or member) → `{ code, expiresAt }`.
  - `POST /api/join` `{ code, name, pushDeviceId? }` → `{ shareId, memberId, token, petName, species, ownerName }`.
  - `GET /api/shares/:id` → `{ shareId, petName, species, seq, members: [{ id, name, role }] }`.
  - `POST /api/shares/:id/sync` `{ since, changes: [{ table, id, row | null }], notices?: [{ title, body }], pushDeviceId? }` → `{ seq, changes: [{ table, id, row | null, by, createdBy, seq }] }`: applies the caller's changes, then returns every record with `seq > since` (including the caller's own just-applied ones, so the phone learns their `createdBy`), oldest first, at most 2000 per answer with `more: true` when cut. `pushDeviceId` updates the member's device link (null removes it). `notices` (≤ 3, title ≤ 80, body ≤ 160) are sent as pushes to every **other** member with a device link to a known device, with url `#/pets/<petId>` taken from the share's pet record id, tag `share-<shareId>`.
  - `DELETE /api/shares/:id/members/me` → leave (owner leaving = stop sharing).
  - `DELETE /api/shares/:id` (owner only) → stop sharing: the share file is removed. Later calls with its tokens get `404`.
- The server logs no names, rows, codes or tokens.

### 2.4 Phone: sync engine

- New Dexie **schema version 3** adds two tables (no change to existing ones):
  - `shares`: `{ id (shareId), petId, memberId, token, role, myName, lastSeq, members: {id,name,role}[], syncedAt?, error? }`, index `petId`.
  - `syncBase`: `{ key: "<shareId>|<table>|<id>", shareId, json (the shared form of the row as last agreed with the server, or null for a tombstone), createdBy? }`, index `shareId`.
- These tables are never in a backup. Restoring a backup clears both (this phone stops sharing; a note says so in the restore confirmation when any share exists) and tries to leave each share on the server (best effort).
- **One sync round for a share**:
  1. Read the share's rows on this phone (2.2), in their shared form (local-only fields stripped), and the `syncBase` rows.
  2. Local changes = rows whose shared JSON differs from the base, rows with no base (new), and base keys (with non-null json) that no longer exist locally (deleted).
  3. Safety: if the pet row itself is missing locally, send nothing; the phone leaves the share instead (the pet was deleted here).
  4. `POST sync` with `since = lastSeq`, the changes (batched by 500), notices for new log entries (2.1), and this phone's `pushDeviceId` when notifications are on (else null).
  5. Apply the answer in one Dexie transaction: for each returned record, if this phone's row changed after step 1 (its shared JSON differs from what step 1 read), skip it this round (it will be sent next round); otherwise write the remote row (merged with local-only fields) or delete it, and set the base to the remote shared JSON with `createdBy`. Rows that fail validation (same rules as backups, plus `petId` equals the shared pet's id, or for `careCompletions` a `taskId` of one of that pet's tasks, or for `pets` the id equals the shared pet's id) are skipped. Deleting a vet visit from remote also deletes its local photos. Set `lastSeq`. Repeat while `more`.
- Sync runs: when the app opens, when it comes back to the foreground, when the phone goes online, 2 s after any change to the database (debounced), and every 60 s while the app is visible. Only one round at a time.
- A `404` from the share means it was stopped: the share and its base rows are removed; the pet stays as a normal pet; the profile shows "Dad stopped sharing Noodle. Your copy stays on this phone." once.
- Deleting a shared pet on a phone first leaves the share (needs the internet; otherwise "Connect to the internet to delete a shared pet"). For the owner this stops sharing for everyone; the delete confirmation says so.
- Joining with "replace my Noodle": the local pet's records are deleted (not its photo), the shared pet is written with the owner's ids, and the kept photo becomes the new pet's `photoId`.
- Joining as a new pet: the shared pet arrives with no photo.

### 2.5 Notifications

Reuses the existing push device of the phone (`settings.pushDeviceId`, only when `pushEnabled`). A phone that never turned notifications on still syncs, it just gets no "Alex fed Noodle" notifications. The service worker already shows any push with `{ title, body, url, tag }`.

### 2.6 Out of scope

Sharing more than one pet at once (each pet is shared separately), view-only members, sharing photos, conflict resolution beyond last-writer-wins, merging two histories.
