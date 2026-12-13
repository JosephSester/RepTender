# RepTender Plan 6: Shared Pets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One pet can be shared between phones. Every member can see and log everything for it, sees who logged each entry, and gets a notification when another member logs something new. Photos are never shared.

**Architecture:** The existing push service on the Hetzner box (`server/`, plain-JS ESM on Node 22, `node:http`, no new dependency) gains share routes. Each share is one JSON file `DATA_DIR/shares/<shareId>.json` that holds the members (token hashes only), a single-use invite code hash and one last-writer-wins record per row (`seq`, `by`, `createdBy`, `row` or `null` for a delete). The phone gets Dexie schema version 3 with two new device-only tables, `shares` and `syncBase` (never in a backup). A sync engine (`src/features/share/syncEngine.ts`) diffs the pet's rows against the last synced copy, sends the changes, and applies everything newer from the server in one transaction, skipping rows changed on the phone meanwhile. A root component `ShareSync` runs it on open, 2 s after a change, on foreground/online and every 60 s while visible. Screens: Share (`#/pets/:id/share`), Join (`#/join`), author chips on the history lists, "Shared" chips, and a delete that leaves the share first.

**Tech Stack:** React 19 + TypeScript + Vite + Dexie 4 (`useLiveQuery`) + Vitest 5 / Testing Library / fake-indexeddb on the phone; Node 22 `node:http` + `node:crypto` + `web-push@3.6.7` on the server. No new dependency anywhere.

**Spec:** `docs/superpowers/specs/2026-12-12-reptender-fix-entries-and-sharing-design.md`, **Part 2 only** (§2.1–§2.6) and the "Owner decisions". Background: `docs/superpowers/specs/2026-11-22-reptender-push-notifications-design.md` (the push service) and `docs/superpowers/plans/2026-11-22-reptender-plan-4-push-notifications.md` (its code and Task 11 runbook).

**Validation (plan author, before hand-off):** Rebased onto main `8e1edef` (Plan 5 merged; code at `e6e7d59`). The author built every task in a clone of `8e1edef` under %TEMP%, generated this document from those commits, then applied this document's text, step by step, to a second fresh clone of `8e1edef` with a script. Every "replace" block matched exactly once; none needs to be applied by meaning. Every "fails first" step failed: missing modules in Tasks 1 and 4–9, and assertions in Tasks 2, 3 and 10. In Task 10, 6 of 7 tests fail; the "unshared pet" test already passes. The Habitat and Day-sheet chip checks sit in the same test as the first-failing feedings check. Every "see them pass" step passed. `npm run typecheck` was clean after every task, and `npm test` was green after every task with exactly the totals stated. App tests went from 518 (90 files) to 582 (98), and server tests from 36 to 72. `npm run build` was clean. The result was byte-identical to the author's tree. The final `npm test` ran 3 times in a row, all green, with no act()/unhandled/warning lines. **Flaky test on main, unrelated to Plan 6:** in an earlier run, `src/features/vet/VetScreen.test.tsx` › "adds a visit with a photo…" failed once under load ("The 'obj' argument must be an instance of Blob") at Task 2, which changes no app code. Its `afterEach` restores the `URL.createObjectURL` spy before Testing Library unmounts the screen; adding `cleanup()` first would fix it. **Local server run** (on the first version of this plan, based on `31a4392`; the server code and the sync engine logic are unchanged since): the real server with throwaway VAPID keys passed every check:
- create, invite, join, single-use code, sync both ways with the right author
- 401 without a token, 404 with a wrong one
- leave, stop
- the join rate limit (429 with `Retry-After: 600`)
- the CORS preflight allowing Authorization
- a share surviving a restart
The real phone code (Vitest against that server) passed start sharing → join in place of a pet → sync → leave → stop. **Not covered:** real push delivery, real phones (checklist 38–49), the browser rehearsal (Task 11 Step 3) and the deploy runbook (Task 12). The temp clones and keys were deleted afterwards.

## Global Constraints

- **No new dependency**: none in `package.json`, none in `server/package.json`. The server stays plain-JS ESM on **Node 22** (`engines: >=22`), using only `node:*` modules and the existing `web-push@3.6.7`.
- **The phones hold real data.** Dexie schema **version 3 adds only the `shares` and `syncBase` tables** (`shares: 'id, petId'`, `syncBase: 'key, shareId'`). Never change, re-index or upgrade an existing store; versions 1 and 2 stay exactly as they are.
- **`shares` and `syncBase` are never exported in a backup** (they hold share tokens). Backups keep `schemaVersion: 2` (`BACKUP_SCHEMA_VERSION`) so a phone still on the old app can import them. A restore clears both tables and then tries to leave each share on the server.
- **Owner decisions (spec, verbatim intent):** other phones can view **and edit**; on join, the sharer's data **overrides** the receiver's copy of the same pet (the receiver's pet photo stays); other members get a **push notification** when someone logs something new; **photos are never shared** (pet `photoId`, parents' `petId` links and vet `photoIds` never leave the phone).
- **Server limits (spec §2.3):** 50 shares; 8 members per share; 20 000 records per share; a row ≤ 16 KB of JSON; ≤ 500 changes per request; share routes accept bodies up to 2 MB (all other routes keep 128 KB); member name 1–30 characters; pet name ≤ 60; species ≤ 60; ≤ 3 notices per request, title ≤ 80, body ≤ 160. Invite codes: 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, shown as `XXXX-XXXX`, single use, 24 h. After 20 failed joins in 10 minutes the whole service answers `429` with `Retry-After: 600`.
- **Tokens:** 32 random bytes, base64url (43 characters), sent as `Authorization: Bearer …`; the server stores only SHA-256 hashes and compares them with `timingSafeEqual`. A wrong token and an unknown share both answer `404` (nobody learns which shares exist). The server never logs tokens, codes, names or rows.
- **Copy:** every user-visible text in this plan is final (spec §2.1); use it exactly. Errors are shown inline in a `role="alert"` element; nothing uses `window.alert`.
- **Tests first:** every task writes its tests, sees them fail, then implements. Before **every** commit run `npm test` (app + server) **and** `npm run typecheck`; both must pass. A test that starts async work waits for it (`findBy…`, `vi.waitFor`, `shareWorkIdle()`) before it ends, and restores what it stubs (`vi.restoreAllMocks()`, `vi.unstubAllGlobals()`).
- **Line endings:** the repo uses `.gitattributes` `* text=auto eol=lf`; write files with LF.
- **Commits:** one per task, exactly the message given, ending with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Personal project: commits as JoeDoe0321, repo JosephSester/RepTender.
- **Implementers never push and never do server work.** Task 12 (deploy) is for the controller only.
- **Plan 6 builds on Plan 5 (merged; main `8e1edef`).** Every "replace" block below matches main `8e1edef` exactly. Plan 6 uses Plan 5's pieces as they are: entry deletes return a `Restore` and show the Undo toast (`src/features/undo/`, `toastStore.ts`); the Day sheet's `DayEntryRow` (`src/features/day/DaySheet.tsx`) and Habitat's Readings list get the author chip. Plan 5's checklist items are 33–37; this plan's are 38–49.

## File Structure

```
server/src/
  http.js                 HttpError, readJson (moved out of app.js, unchanged behaviour)            (Task 2)
  shareValidate.js        SHARE_LIMITS, code/token/id checks, validateCreate/Join/Sync              (Task 1)
  shares.js               openShares(dir): one JSON file per share, per-share queue, atomic saves   (Task 1)
  shareRoutes.js          createShareRoutes(...): the 7 share routes, auth, join rate limit, notices (Task 2)
  app.js, main.js         wire the share routes in; CORS allows the Authorization header              (Task 2)
server/test/              shareValidate, shares, shareRoutes tests; app.test CORS expectation       (Tasks 1–2)

src/domain/types.ts       Share, ShareMember, ShareRole, SyncBase                                   (Task 3)
src/db/db.ts              schema version 3: shares, syncBase                                        (Task 3)
src/db/backupSchema.ts    DEVICE_ONLY_TABLES, validRow (one row checked like a backup row)          (Task 3)
src/db/backup.ts          BACKUP_SCHEMA_VERSION = 2                                                 (Task 3)
src/lib/shareApi.ts       the HTTP client for the share routes, ShareApiError                       (Task 4)
src/test/shareServer.ts   mockShareServer(): an in-memory fake of the share routes for tests        (Tasks 4, 6)
src/domain/shareRows.ts   pure: shared tables, shared form of a row, canonical JSON, notice texts   (Task 5)
src/db/shares.ts          share rows on the phone: changes since the base, applying records         (Task 6)
src/features/share/
  syncEngine.ts           exclusive(), sync rounds, batching, leave/stop                            (Tasks 6, 7, 10)
  ShareSync.tsx           root component: when to sync                                              (Task 7)
  shareActions.ts         start sharing, invite codes, names                                        (Task 8)
  ShareScreen.tsx         #/pets/:id/share                                                          (Task 8)
  share.css               code, member list, chips, radio list                                      (Task 8)
  joinActions.ts          find a shared pet, join (new or in place of a pet), cancel                (Task 9)
  JoinScreen.tsx          #/join                                                                    (Task 9)
  AuthorChip.tsx          useCreatorNames(petId), <AuthorChip name>                                  (Task 10)
src/features/pets/        PetProfile (Share link, Shared chip, stopped note), PetsHome (Join link,
                          Shared chip), PetForm (delete leaves first)                               (Tasks 8–10)
src/features/backup/ImportBackup.tsx   restore warns and leaves shares                              (Task 10)
history screens           FeedingHistory, PoopScreen, ShedsScreen, WeightScreen, NotesScreen,
                          HabitatScreen (Readings), VetScreen get the author chip                   (Task 10)
src/features/day/DaySheet.tsx          DayEntryRow shows the author chip                            (Task 10)
docs/iphone-checklist.md  items 38–49                                                               (Task 11)
```

## Decisions this plan makes where the spec is silent or unsafe

1. **Notification tags:** the spec says tag `share-<shareId>`. With one tag, the 2nd and 3rd notice of a request silently replace the 1st on the phone. Each notice gets `share-<first 8 of shareId>-<seq>-<i>` instead.
2. **Batches:** 500 changes × 16 KB is 8 MB, over the 2 MB body limit. The phone splits by count (500) **and** size (1.5 MB of JSON), sends all batches, and applies only the answer to the last one (it holds everything since `lastSeq`, its own rows included). Rows over 16 KB, or with ids the server would refuse, stay on the phone.
3. **Sync answer:** includes `members` (id, name, role) so every round refreshes the member list; the phone keeps a `names` map so an author chip survives a member leaving.
4. **Server storage:** one file per share, read per request; only ids and the invite-code index stay in memory. A share file is capped at 8 MB (`413`). A corrupt file is moved aside (`*.bad-<time>`) and logged without content.
5. **`since > seq`** (server state lost or restored) → the server answers from 0, so the phone re-reads everything. A share that is gone → `404` → the phone stops sharing and keeps its copy ("… stopped sharing …").
6. **Remote pet deletes are ignored** (a pet is only ever removed from a share by leaving). Remote photo fields are ignored; a remote vet-visit delete also deletes that visit's local photos.
7. **Join is two steps:** Find pet joins on the server and downloads everything without writing; Join writes it in one transaction; Cancel (or leaving the screen) leaves the share again (best effort). If this phone already has the shared pet's id (a rejoin), only that pet can be replaced.
8. **Archive is shared** (the pet row carries `archivedAt`). Care tasks for "All pets" are never shared; completions only for the shared pet's tasks.
9. **A restore leaves every share**; for a share this phone started that stops it for everyone (the others keep their copies).
10. **Duplicate notifications** are possible when an answer is lost after the server sent the notices; accepted.
11. **Undo after a synced delete (Plan 5):** the restored row is sent again, but without a notification: a row whose key already has a `syncBase` entry (a tombstone, `json: null`) is never "new".
12. **Vet-visit photos on a remote delete:** when another phone deletes a vet visit, this phone deletes the visit **and its own photos of it** (keeping them would leave orphan photos nobody can reach). If the other phone then taps Undo, the visit comes back here without those photos. Accepted and documented in the checklist (item 43).


---

### Task 1: Server share store and validation

Spec §2.3. Two pure server modules with no HTTP yet: the input checks for the share routes, and the share store. The store keeps each share in its own file so a big share never sits in memory; only the share ids and the invite-code index are kept in memory. Every change to one share runs through a per-share queue, and saves are atomic (tmp file + rename, mode 0600) like the device store.

**Files:**
- Create: `server/src/shareValidate.js`
- Create: `server/src/shares.js`
- Test (create): `server/test/shareValidate.test.js`
- Test (create): `server/test/shares.test.js`

**Interfaces:**
- Consumes: `isDeviceId` from `server/src/validate.js` (32 lowercase hex).
- Produces (`server/src/shareValidate.js`): `SHARE_LIMITS` (frozen: `maxBodyBytes 2_097_152, maxShares 50, maxMembers 8, maxRecords 20000, maxRowBytes 16384, maxShareBytes 8_388_608, maxChanges 500, maxName 30, maxPetName 60, maxSpecies 60, maxNotices 3, maxNoticeTitle 80, maxNoticeBody 160, pageSize 2000, inviteMs 86_400_000, maxJoinFailures 20, joinWindowMs 600_000`), `SHARE_TABLES`, `CODE_ALPHABET`, `isShareId(v)`, `isToken(v)`, `normalizeCode(v) → string | undefined`, `formatCode(code) → 'XXXX-XXXX'`, `validateCreate(v) → { name, petName, species, pushDeviceId? }`, `validateJoin(v) → { code, name, pushDeviceId? }`, `validateSync(v) → { since, changes: {table,id,row}[], notices: {title,body}[], pushDeviceId: string | null | undefined }`; all throw `ValidationError`.
- Produces (`server/src/shares.js`): `openShares(dir, { log, maxBytes }) → Promise<{ count(), has(id), findInvite(codeHash, nowMs) → id | undefined, create(share), update(id, fn) }>` where `fn(share)` returns `{ value, save?: boolean, remove?: boolean }` and runs one at a time per share; `ShareNotFound`, `ShareFullError`.

- [ ] **Step 1: Write the failing tests**



**Create `server/test/shareValidate.test.js`:**

```js
import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET, formatCode, isShareId, isToken, normalizeCode, SHARE_LIMITS, SHARE_TABLES, validateCreate, validateJoin,
  validateSync,
} from '../src/shareValidate.js';
import { ValidationError } from '../src/validate.js';

const DEVICE = '0123456789abcdef0123456789abcdef';
const row = (id, extra = {}) => ({ id, petId: 'p1', ...extra });

describe('codes, ids and tokens', () => {
  it('has 31 unambiguous symbols', () => {
    expect(CODE_ALPHABET).toHaveLength(31);
    expect(CODE_ALPHABET).not.toMatch(/[01ILO]/);
  });

  it('reads a code case-insensitively, ignoring spaces and dashes', () => {
    expect(normalizeCode('NBK4-H7PQ')).toBe('NBK4H7PQ');
    expect(normalizeCode(' nbk4 h7pq ')).toBe('NBK4H7PQ');
    expect(normalizeCode('nb-k4-h7-pq')).toBe('NBK4H7PQ');
    expect(normalizeCode('NBK4-H7P')).toBeUndefined(); // 7 symbols
    expect(normalizeCode('NBK4-H7PO')).toBeUndefined(); // O is not a code symbol
    expect(normalizeCode(12345678)).toBeUndefined();
    expect(normalizeCode('N'.repeat(33))).toBeUndefined();
    expect(formatCode('NBK4H7PQ')).toBe('NBK4-H7PQ');
  });

  it('checks share ids and tokens strictly', () => {
    expect(isShareId(DEVICE)).toBe(true);
    expect(isShareId('A'.repeat(32))).toBe(false);
    expect(isToken('a'.repeat(43))).toBe(true);
    expect(isToken('a'.repeat(42))).toBe(false);
    expect(isToken(`${'a'.repeat(42)}=`)).toBe(false);
  });
});

describe('validateCreate', () => {
  it('trims the names and keeps a device link', () => {
    expect(validateCreate({ name: ' Dad ', petName: 'Noodle', species: 'Corn Snake', pushDeviceId: DEVICE })).toEqual({
      name: 'Dad', petName: 'Noodle', species: 'Corn Snake', pushDeviceId: DEVICE,
    });
    expect(validateCreate({ name: 'Dad', petName: 'Noodle', pushDeviceId: null })).toEqual({
      name: 'Dad', petName: 'Noodle', species: '', pushDeviceId: undefined,
    });
  });

  it('refuses blank or long names and bad device ids', () => {
    expect(() => validateCreate({ name: ' ', petName: 'Noodle', species: '' })).toThrow(ValidationError);
    expect(() => validateCreate({ name: 'x'.repeat(31), petName: 'Noodle', species: '' })).toThrow('name must be 1 to 30 characters');
    expect(() => validateCreate({ name: 'Dad', petName: 'x'.repeat(61), species: '' })).toThrow(ValidationError);
    expect(() => validateCreate({ name: 'Dad', petName: 'Noodle', species: 'x'.repeat(61) })).toThrow(ValidationError);
    expect(() => validateCreate({ name: 'Dad', petName: 'Noodle', species: '', pushDeviceId: 'nope' })).toThrow('pushDeviceId is not valid');
    expect(() => validateCreate([])).toThrow('body must be a JSON object');
  });
});

it('validateJoin keeps the raw code for the route to check', () => {
  expect(validateJoin({ code: 'nbk4 h7pq', name: 'Alex' })).toEqual({ code: 'nbk4 h7pq', name: 'Alex', pushDeviceId: undefined });
  expect(() => validateJoin({ code: 5, name: 'Alex' })).toThrow('code is not valid');
  expect(() => validateJoin({ code: 'NBK4H7PQ', name: '' })).toThrow(ValidationError);
});

describe('validateSync', () => {
  it('accepts rows, tombstones, notices and a device link', () => {
    const body = {
      since: 3,
      changes: [{ table: 'feedings', id: 'f-1', row: row('f-1') }, { table: 'poops', id: 'p_2', row: null }],
      notices: [{ title: 'Alex fed Noodle', body: '1 Pinky mouse · Ate it' }, { title: 'Alex logged a poop for Noodle' }],
      pushDeviceId: null,
    };
    expect(validateSync(body)).toEqual({
      since: 3,
      changes: body.changes,
      notices: [body.notices[0], { title: 'Alex logged a poop for Noodle', body: '' }],
      pushDeviceId: null,
    });
    expect(validateSync({ since: 0, changes: [] })).toEqual({ since: 0, changes: [], notices: [], pushDeviceId: undefined });
  });

  it('refuses what the server does not understand', () => {
    const ok = { table: 'feedings', id: 'f1', row: row('f1') };
    const bad = (body) => () => validateSync({ since: 0, changes: [], ...body });
    expect(bad({ since: -1 })).toThrow('since is not valid');
    expect(bad({ since: 1.5 })).toThrow('since is not valid');
    expect(bad({ changes: 'x' })).toThrow('changes must be a list');
    expect(bad({ changes: [{ ...ok, table: 'photos' }] })).toThrow('changes[0].table is not valid');
    expect(bad({ changes: [{ ...ok, table: 'settings' }] })).toThrow('changes[0].table is not valid');
    expect(bad({ changes: [{ ...ok, id: 'a b' }] })).toThrow('changes[0].id is not valid');
    expect(bad({ changes: [{ ...ok, id: 'x'.repeat(65) }] })).toThrow('changes[0].id is not valid');
    expect(bad({ changes: [{ ...ok, row: row('other') }] })).toThrow('changes[0].row is not valid');
    expect(bad({ changes: [{ ...ok, row: [] }] })).toThrow('changes[0].row is not valid');
    expect(bad({ changes: [{ ...ok, row: row('f1', { notes: 'x'.repeat(SHARE_LIMITS.maxRowBytes) }) }] })).toThrow('changes[0].row is too large');
    expect(bad({ changes: Array.from({ length: 501 }, () => ok) })).toThrow('at most 500 changes');
    expect(bad({ notices: [{ title: ' ' }] })).toThrow('notices[0].title is not valid');
    expect(bad({ notices: [{ title: 'x'.repeat(81) }] })).toThrow('notices[0].title is not valid');
    expect(bad({ notices: [{ title: 'Hi', body: 'x'.repeat(161) }] })).toThrow('notices[0].body is not valid');
    expect(bad({ notices: Array.from({ length: 4 }, () => ({ title: 'Hi' })) })).toThrow('at most 3 notices');
    expect(bad({ pushDeviceId: 'x' })).toThrow('pushDeviceId is not valid');
  });

  it('knows the shared tables', () => {
    expect(SHARE_TABLES).toEqual([
      'pets', 'feedings', 'regurgitations', 'sheds', 'poops', 'measurements', 'habitatReadings', 'notes', 'vetVisits',
      'careTasks', 'careCompletions',
    ]);
  });
});
```

**Create `server/test/shares.test.js`:**

```js
import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openShares, ShareFullError, ShareNotFound } from '../src/shares.js';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const NOW = Date.parse('2026-12-12T18:00:00.000Z');

let root;
let dir;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'reptender-shares-'));
  dir = path.join(root, 'data', 'shares');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const share = (id, invites = {}) => ({
  version: 1, id, petName: 'Noodle', species: 'Corn Snake', createdAt: '2026-12-12T18:00:00.000Z', seq: 0,
  members: { ['m'.repeat(32)]: { name: 'Dad', tokenHash: 'h', role: 'owner', joinedAt: '2026-12-12T18:00:00.000Z' } },
  invites, records: {},
});

it('starts empty, creating the folder', async () => {
  const shares = await openShares(dir);
  expect(shares.count()).toBe(0);
  expect(await readdir(dir)).toEqual([]);
});

it('keeps shares and their invites across a restart, one 0600 file each', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A, { hashA: { expiresAt: NOW + 1000 } }));
  await shares.create(share(B));
  expect(shares.count()).toBe(2);
  expect(shares.has(A)).toBe(true);

  const again = await openShares(dir);
  expect(again.count()).toBe(2);
  expect(again.findInvite('hashA', NOW)).toBe(A);
  expect(again.findInvite('hashA', NOW + 1000)).toBeUndefined(); // expired
  expect(again.findInvite('nope', NOW)).toBeUndefined();
  expect((await readdir(dir)).sort()).toEqual([`${A}.json`, `${B}.json`]);
  if (process.platform !== 'win32') expect((await stat(path.join(dir, `${A}.json`))).mode & 0o777).toBe(0o600);
});

it('update saves changes, keeps the invite index current and returns the value', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A, { old: { expiresAt: NOW + 1000 } }));
  const value = await shares.update(A, (s) => {
    s.seq = 5;
    s.invites = { fresh: { expiresAt: NOW + 2000 } };
    return { value: 'done', save: true };
  });
  expect(value).toBe('done');
  expect(shares.findInvite('old', NOW)).toBeUndefined(); // a new code replaces the old one
  expect(shares.findInvite('fresh', NOW)).toBe(A);
  expect(JSON.parse(await readFile(path.join(dir, `${A}.json`), 'utf8')).seq).toBe(5);

  // Without save, changes stay in the caller's copy only.
  await shares.update(A, (s) => {
    s.seq = 99;
    return { value: undefined };
  });
  expect(await shares.update(A, (s) => ({ value: s.seq }))).toBe(5);
});

it('remove deletes the file and forgets the share and its invites', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A, { code: { expiresAt: NOW + 1000 } }));
  await shares.update(A, () => ({ value: undefined, remove: true }));
  expect(shares.has(A)).toBe(false);
  expect(shares.count()).toBe(0);
  expect(shares.findInvite('code', NOW)).toBeUndefined();
  expect(await readdir(dir)).toEqual([]);
  await expect(shares.update(A, () => ({ value: 1 }))).rejects.toBeInstanceOf(ShareNotFound);
});

it('runs updates of one share one at a time, so none is lost', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A));
  await Promise.all(
    Array.from({ length: 10 }, () =>
      shares.update(A, async (s) => {
        const seq = s.seq;
        await new Promise((r) => setTimeout(r, 2));
        s.seq = seq + 1;
        return { value: undefined, save: true };
      }),
    ),
  );
  expect(await shares.update(A, (s) => ({ value: s.seq }))).toBe(10);
  expect(await readdir(dir)).toEqual([`${A}.json`]); // no temp file left behind
});

it('refuses to save a share over the size limit and keeps the old file', async () => {
  const shares = await openShares(dir, { maxBytes: 2000 });
  await shares.create(share(A));
  await expect(
    shares.update(A, (s) => {
      s.records['notes:n1'] = { seq: 1, row: { id: 'n1', text: 'x'.repeat(3000) }, by: 'm', createdBy: 'm' };
      return { value: undefined, save: true };
    }),
  ).rejects.toBeInstanceOf(ShareFullError);
  expect(await shares.update(A, (s) => ({ value: Object.keys(s.records).length }))).toBe(0);
});

it('moves an unreadable share file aside and ignores leftover temp files', async () => {
  const shares = await openShares(dir);
  await shares.create(share(A));
  await shares.create(share(B));
  await writeFile(path.join(dir, `${B}.json`), '{ not json');
  await writeFile(path.join(dir, `${A}.json.tmp`), 'half');
  const logs = [];
  const again = await openShares(dir, { log: (line) => logs.push(line) });
  expect(again.count()).toBe(1);
  expect(again.has(A)).toBe(true);
  expect(logs).toEqual(['share bbbbbb… unreadable, moved aside']);
  const names = (await readdir(dir)).sort();
  expect(names).toHaveLength(3);
  expect(names[2]).toMatch(/^b{32}\.json\.corrupt-\d+$/);
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npm run test:server -- shareValidate shares`
Expected: FAIL. Both files fail to import `../src/shareValidate.js` / `../src/shares.js` ("Failed to load url" / "Cannot find module").

- [ ] **Step 3: Implement**



**Create `server/src/shareValidate.js`:**

```js
/** Input checks for the share API (shared pets). Each validator returns a clean copy of the input or throws ValidationError. */
import { isDeviceId, ValidationError } from './validate.js';

export const SHARE_LIMITS = Object.freeze({
  /** Share routes only; the device routes keep LIMITS.maxBodyBytes. */
  maxBodyBytes: 2 * 1024 * 1024,
  maxShares: 50,
  maxMembers: 8,
  maxRecords: 20_000,
  maxRowBytes: 16 * 1024,
  /** One share file, so a stranger can't fill the disk or the memory of a request (8 MB is years of logs). */
  maxShareBytes: 8 * 1024 * 1024,
  maxChanges: 500,
  maxName: 30,
  maxPetName: 60,
  maxSpecies: 60,
  maxNotices: 3,
  maxNoticeTitle: 80,
  maxNoticeBody: 160,
  /** Records in one sync answer; the rest follow with `more: true`. */
  pageSize: 2000,
  inviteMs: 24 * 60 * 60 * 1000,
  maxJoinFailures: 20,
  joinWindowMs: 10 * 60 * 1000,
});

/** The Dexie tables a shared pet's rows come from (spec Part 2 §2.2). */
export const SHARE_TABLES = Object.freeze([
  'pets', 'feedings', 'regurgitations', 'sheds', 'poops', 'measurements', 'habitatReadings', 'notes', 'vetVisits',
  'careTasks', 'careCompletions',
]);

/** Invite code symbols: no 0/O, 1/I/L. 31 symbols, 8 of them ≈ 40 bits. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

const RECORD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const CODE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Share and member ids look like device ids: 128 random bits as 32 lowercase hex digits. */
export const isShareId = isDeviceId;

/** A member token: 32 random bytes as base64url (43 characters). */
export const isToken = (v) => typeof v === 'string' && TOKEN.test(v);

/** "nbk4 h7pq", "NBK4-H7PQ" → "NBK4H7PQ"; undefined when it can't be a code. */
export function normalizeCode(v) {
  if (typeof v !== 'string' || v.length > 32) return undefined;
  const code = v.replace(/[\s-]/g, '').toUpperCase();
  return CODE.test(code) ? code : undefined;
}

/** "NBK4H7PQ" → "NBK4-H7PQ" */
export const formatCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

function text(v, field, min, max) {
  if (typeof v !== 'string') throw new ValidationError(`${field} is not valid`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw new ValidationError(`${field} must be ${min} to ${max} characters`);
  return t;
}

/** undefined (no change), null (remove the link) or a device id. */
function pushDevice(v) {
  if (v === undefined || v === null) return v;
  if (!isDeviceId(v)) throw new ValidationError('pushDeviceId is not valid');
  return v;
}

/** POST /api/shares body: { name, petName, species, pushDeviceId? }. */
export function validateCreate(v) {
  if (!isObject(v)) throw new ValidationError('body must be a JSON object');
  return {
    name: text(v.name, 'name', 1, SHARE_LIMITS.maxName),
    petName: text(v.petName, 'petName', 1, SHARE_LIMITS.maxPetName),
    species: text(v.species ?? '', 'species', 0, SHARE_LIMITS.maxSpecies),
    pushDeviceId: pushDevice(v.pushDeviceId) ?? undefined,
  };
}

/** POST /api/join body: { code, name, pushDeviceId? }. The code is checked against the invites by the route. */
export function validateJoin(v) {
  if (!isObject(v)) throw new ValidationError('body must be a JSON object');
  if (typeof v.code !== 'string' || v.code.length > 32) throw new ValidationError('code is not valid');
  return { code: v.code, name: text(v.name, 'name', 1, SHARE_LIMITS.maxName), pushDeviceId: pushDevice(v.pushDeviceId) ?? undefined };
}

function validateChange(v, i) {
  const where = `changes[${i}]`;
  if (!isObject(v)) throw new ValidationError(`${where} is not an object`);
  const { table, id, row } = v;
  if (!SHARE_TABLES.includes(table)) throw new ValidationError(`${where}.table is not valid`);
  if (typeof id !== 'string' || !RECORD_ID.test(id)) throw new ValidationError(`${where}.id is not valid`);
  if (row !== null) {
    if (!isObject(row) || row.id !== id) throw new ValidationError(`${where}.row is not valid`);
    if (Buffer.byteLength(JSON.stringify(row)) > SHARE_LIMITS.maxRowBytes) throw new ValidationError(`${where}.row is too large`);
  }
  return { table, id, row };
}

function validateNotice(v, i) {
  const where = `notices[${i}]`;
  if (!isObject(v)) throw new ValidationError(`${where} is not an object`);
  const { title, body = '' } = v;
  if (typeof title !== 'string' || title.trim() === '' || title.length > SHARE_LIMITS.maxNoticeTitle) {
    throw new ValidationError(`${where}.title is not valid`);
  }
  if (typeof body !== 'string' || body.length > SHARE_LIMITS.maxNoticeBody) throw new ValidationError(`${where}.body is not valid`);
  return { title, body };
}

/** POST /api/shares/:id/sync body: { since, changes, notices?, pushDeviceId? }. */
export function validateSync(v) {
  if (!isObject(v)) throw new ValidationError('body must be a JSON object');
  if (!Number.isSafeInteger(v.since) || v.since < 0) throw new ValidationError('since is not valid');
  if (!Array.isArray(v.changes)) throw new ValidationError('changes must be a list');
  if (v.changes.length > SHARE_LIMITS.maxChanges) throw new ValidationError(`at most ${SHARE_LIMITS.maxChanges} changes`);
  const notices = v.notices ?? [];
  if (!Array.isArray(notices)) throw new ValidationError('notices must be a list');
  if (notices.length > SHARE_LIMITS.maxNotices) throw new ValidationError(`at most ${SHARE_LIMITS.maxNotices} notices`);
  return {
    since: v.since,
    changes: v.changes.map(validateChange),
    notices: notices.map(validateNotice),
    pushDeviceId: pushDevice(v.pushDeviceId),
  };
}
```

**Create `server/src/shares.js`:**

```js
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SHARE_LIMITS } from './shareValidate.js';

/** No share with that id (never created, or stopped). */
export class ShareNotFound extends Error {
  constructor() {
    super('share not found');
    this.name = 'ShareNotFound';
  }
}

/** Saving would make the share's file larger than the limit. Nothing was saved. */
export class ShareFullError extends Error {
  constructor() {
    super('share is full');
    this.name = 'ShareFullError';
  }
}

const FILE = /^([0-9a-f]{32})\.json$/;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isShare = (v) =>
  isObject(v) && typeof v.id === 'string' && Number.isSafeInteger(v.seq) && isObject(v.members) && isObject(v.invites) && isObject(v.records);

/**
 * One JSON file per shared pet: DATA_DIR/shares/<shareId>.json, holding
 * { version: 1, id, petName, species, createdAt, seq, members: { [memberId]: Member }, invites: { [codeHash]: { expiresAt } },
 *   records: { ["<table>:<id>"]: { seq, row | null, by, createdBy } } }.
 * Only the share ids and the invite index stay in memory: every call reads the share's file, so memory stays small however
 * much a share holds. Calls for one share run one at a time, in call order. A save writes a temp file and renames it over
 * the old one, so a crash never leaves half a file. An unreadable file is moved aside at start.
 */
export async function openShares(dir, { log = () => {}, maxBytes = SHARE_LIMITS.maxShareBytes } = {}) {
  await mkdir(dir, { recursive: true });
  const ids = new Set();
  /** codeHash → { shareId, expiresAt } */
  const invites = new Map();
  const file = (id) => path.join(dir, `${id}.json`);

  function index(share) {
    for (const [hash, entry] of invites) if (entry.shareId === share.id) invites.delete(hash);
    for (const [hash, invite] of Object.entries(share.invites)) invites.set(hash, { shareId: share.id, expiresAt: invite.expiresAt });
  }

  function forget(id) {
    ids.delete(id);
    for (const [hash, entry] of invites) if (entry.shareId === id) invites.delete(hash);
  }

  for (const name of await readdir(dir)) {
    const match = FILE.exec(name);
    if (!match) continue; // temp files from a crash, files moved aside
    try {
      const share = JSON.parse(await readFile(path.join(dir, name), 'utf8'));
      if (!isShare(share) || share.id !== match[1]) throw new Error('not a share');
      ids.add(share.id);
      index(share);
    } catch {
      await rename(path.join(dir, name), path.join(dir, `${name}.corrupt-${Date.now()}`));
      log(`share ${match[1].slice(0, 6)}… unreadable, moved aside`);
    }
  }

  const queues = new Map();
  /** Runs fn after every earlier call for the same share has finished. */
  function exclusive(id, fn) {
    const run = (queues.get(id) ?? Promise.resolve()).then(fn);
    const tail = run.catch(() => {});
    queues.set(id, tail);
    void tail.then(() => {
      if (queues.get(id) === tail) queues.delete(id);
    });
    return run;
  }

  async function write(share) {
    const data = JSON.stringify(share);
    if (Buffer.byteLength(data) > maxBytes) throw new ShareFullError();
    const tmp = `${file(share.id)}.tmp`;
    await writeFile(tmp, data, { mode: 0o600 });
    await rename(tmp, file(share.id));
  }

  return {
    count: () => ids.size,
    has: (id) => ids.has(id),

    /** The id of the share an unexpired invite belongs to (by the code's hash), or undefined. */
    findInvite(codeHash, nowMs) {
      const entry = invites.get(codeHash);
      return entry && entry.expiresAt > nowMs ? entry.shareId : undefined;
    },

    /** Saves a new share. */
    create(share) {
      return exclusive(share.id, async () => {
        await write(share);
        ids.add(share.id);
        index(share);
      });
    },

    /**
     * Reads the share and calls fn(share). fn may change it and returns { value, save?, remove? }: save writes the
     * changed share, remove deletes its file. Resolves to value. Throws ShareNotFound, or ShareFullError (nothing saved).
     */
    update(id, fn) {
      return exclusive(id, async () => {
        if (!ids.has(id)) throw new ShareNotFound();
        const share = JSON.parse(await readFile(file(id), 'utf8'));
        const { value, save = false, remove = false } = await fn(share);
        if (remove) {
          await rm(file(id), { force: true });
          forget(id);
        } else if (save) {
          await write(share);
          index(share);
        }
        return value;
      });
    },
  };
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm run test:server -- shareValidate shares`
Expected: PASS (2 files, 16 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 518 tests (90 files), server 52 tests (7 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add server/src/shareValidate.js server/src/shares.js server/test/shareValidate.test.js server/test/shares.test.js
git commit -m "feat(server): store and validate shared pets" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 2: Server share routes, auth, join rate limit and notices

Spec §2.3 and §2.5. The seven share routes, wired into the existing app after the VAPID route. `HttpError` and `readJson` move to `server/src/http.js` so both route files use them (no behaviour change). Share routes accept 2 MB bodies; the device routes keep 128 KB. CORS now allows the `Authorization` header. Notices are sent to the other members' registered push devices without delaying the answer; a device that answers "gone" is removed (only if its endpoint is unchanged, as the scheduler does).

**Files:**
- Create: `server/src/http.js`
- Create: `server/src/shareRoutes.js`
- Modify: `server/src/app.js`
- Modify: `server/src/main.js`
- Test (modify): `server/test/app.test.js`
- Test (create): `server/test/shareRoutes.test.js`

**Interfaces:**
- Consumes: Task 1's `openShares`, `SHARE_LIMITS`, validators; the device store (`store.get(id)`, `store.remove(id)`, `store.save()`), `send(subscription, payload) → 'ok' | 'gone' | 'retry' | 'failed'`.
- Produces: `server/src/http.js` `HttpError(status, message, headers?)`, `readJson(req, limit)`; `server/src/shareRoutes.js` `createShareRoutes({ shares, store, send, now?, limits? }) → route(req, pathname) → Promise<{ status, body?, headers? } | undefined>`; `createApp({ …, shares, shareLimits? })`.
- HTTP (all JSON; auth = `Authorization: Bearer <token>`):
  - `POST /api/shares` `{name, petName, species, pushDeviceId?}` → `200 {shareId, memberId, token}`; `503` at 50 shares.
  - `POST /api/shares/:id/invite` (auth) → `200 {code: 'XXXX-XXXX', expiresAt}`; replaces an older code.
  - `POST /api/join` `{code, name, pushDeviceId?}` → `200 {shareId, memberId, token, petName, species, ownerName}`; `404` wrong/used/expired code; `409` 8 members; `429` + `Retry-After: 600`.
  - `GET /api/shares/:id` (auth) → `200 {shareId, petName, species, seq, members}`.
  - `POST /api/shares/:id/sync` (auth) `{since, changes, notices?, pushDeviceId?}` → `200 {seq, changes: [{table,id,row,seq,by,createdBy}], more, members}`; `413` too many records / too much data.
  - `DELETE /api/shares/:id/members/me` (auth) → `204` (the owner leaving removes the share).
  - `DELETE /api/shares/:id` (auth, owner) → `204`; a member gets `403`.
  - No token `401`; bad id `400`; unknown share or wrong token `404`; wrong method `405` + `Allow`.

- [ ] **Step 1: Write the failing tests**

The existing CORS test now expects the `Authorization` header too.

**In `server/test/app.test.js`, replace:**

```js
      expect(res.headers.get('access-control-allow-methods')).toBe('GET, PUT, POST, DELETE');
      expect(res.headers.get('access-control-allow-headers')).toBe('Content-Type');
    }
```

**with:**

```js
      expect(res.headers.get('access-control-allow-methods')).toBe('GET, PUT, POST, DELETE');
      expect(res.headers.get('access-control-allow-headers')).toBe('Content-Type, Authorization');
    }
```

**Create `server/test/shareRoutes.test.js`:**

```js
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';
import { openShares } from '../src/shares.js';
import { createApp } from '../src/app.js';
import { SHARE_LIMITS } from '../src/shareValidate.js';

const APP = 'https://josephsester.github.io';
const DEVICE_A = 'a'.repeat(32);
const DEVICE_B = 'b'.repeat(32);
const subscription = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } });
const T0 = Date.parse('2026-12-12T18:00:00.000Z');

let dir;
let store;
let shares;
let server;
let base;
let sent;
let sendResult;
let logs;
let clock;

async function start(limits) {
  const handler = createApp({
    store, send: async (sub, payload) => {
      sent.push({ endpoint: sub.endpoint, payload });
      return sendResult;
    },
    publicKey: 'PUBLIC-KEY', allowedOrigins: [APP], now: () => clock, log: (l) => logs.push(l), shares,
    shareLimits: limits ? { ...SHARE_LIMITS, ...limits } : undefined,
  });
  server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'reptender-share-api-'));
  store = await openStore(path.join(dir, 'state.json'));
  shares = await openShares(path.join(dir, 'shares'));
  sent = [];
  sendResult = 'ok';
  logs = [];
  clock = T0;
  await start();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

async function restart(limits) {
  await new Promise((resolve) => server.close(resolve));
  await start(limits);
}

const call = async (pathname, { method = 'GET', body, token, origin = APP } = {}) => {
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: {
      ...(origin ? { Origin: origin } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : undefined };
};

const pet = { id: 'pet-1', name: 'Noodle', species: 'Corn Snake' };
const feeding = (id, extra = {}) => ({ id, petId: 'pet-1', foodItem: 'Pinky mouse', ...extra });

/** Dad shares Noodle, Alex joins. */
async function sharedPet({ alexDevice } = {}) {
  const dad = (await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: 'Corn Snake', pushDeviceId: DEVICE_A } })).json;
  const sync = (who, body) => call(`/api/shares/${dad.shareId}/sync`, { method: 'POST', token: who.token, body });
  await sync(dad, { since: 0, changes: [{ table: 'pets', id: 'pet-1', row: pet }] });
  const { code } = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
  const alex = (await call('/api/join', { method: 'POST', body: { code, name: 'Alex', ...(alexDevice ? { pushDeviceId: alexDevice } : {}) } })).json;
  return { dad, alex, sync, code, shareId: dad.shareId };
}

describe('create, invite and join', () => {
  it('creates a share with the caller as owner and returns a 43-character token once', async () => {
    const res = await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: 'Corn Snake' } });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ shareId: expect.stringMatching(/^[0-9a-f]{32}$/), memberId: expect.stringMatching(/^[0-9a-f]{32}$/), token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    const file = await readFile(path.join(dir, 'shares', `${res.json.shareId}.json`), 'utf8');
    expect(file).not.toContain(res.json.token); // only its SHA-256 is stored
    const info = await call(`/api/shares/${res.json.shareId}`, { token: res.json.token });
    expect(info.json).toEqual({ shareId: res.json.shareId, petName: 'Noodle', species: 'Corn Snake', seq: 0, members: [{ id: res.json.memberId, name: 'Dad', role: 'owner' }] });
  });

  it('makes an 8-symbol code valid 24 hours, for one phone', async () => {
    const { dad, alex, code, shareId } = await sharedPet();
    expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
    expect(alex).toEqual({
      shareId, memberId: expect.stringMatching(/^[0-9a-f]{32}$/), token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      petName: 'Noodle', species: 'Corn Snake', ownerName: 'Dad',
    });
    expect((await call('/api/join', { method: 'POST', body: { code, name: 'Sam' } })).status).toBe(404); // single use
    const info = await call(`/api/shares/${shareId}`, { token: dad.token });
    expect(info.json.members.map((m) => [m.name, m.role])).toEqual([['Dad', 'owner'], ['Alex', 'member']]);
    const file = await readFile(path.join(dir, 'shares', `${shareId}.json`), 'utf8');
    expect(file).not.toContain(code.replace('-', ''));
  });

  it('reads the code case-insensitively without spaces or dashes', async () => {
    const dad = (await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: '' } })).json;
    const { code } = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
    const typed = ` ${code.toLowerCase().replace('-', ' ')} `;
    expect((await call('/api/join', { method: 'POST', body: { code: typed, name: 'Alex' } })).status).toBe(200);
  });

  it('expires a code after 24 hours, and a new code replaces the old one', async () => {
    const dad = (await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: '' } })).json;
    const first = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
    expect(first.expiresAt).toBe(new Date(T0 + 24 * 60 * 60 * 1000).toISOString());
    const second = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
    expect((await call('/api/join', { method: 'POST', body: { code: first.code, name: 'Alex' } })).status).toBe(404);
    clock = T0 + 24 * 60 * 60 * 1000;
    expect((await call('/api/join', { method: 'POST', body: { code: second.code, name: 'Alex' } })).status).toBe(404);
  });

  it('lets a member make a code too, up to 8 members', async () => {
    const { alex, shareId } = await sharedPet();
    for (let i = 3; i <= 8; i++) {
      const { code } = (await call(`/api/shares/${shareId}/invite`, { method: 'POST', token: alex.token })).json;
      expect((await call('/api/join', { method: 'POST', body: { code, name: `Kid ${i}` } })).status).toBe(200);
    }
    const { code } = (await call(`/api/shares/${shareId}/invite`, { method: 'POST', token: alex.token })).json;
    const ninth = await call('/api/join', { method: 'POST', body: { code, name: 'Kid 9' } });
    expect(ninth.status).toBe(409);
    expect(ninth.json).toEqual({ error: 'this pet is shared with too many phones' });
  });

  it('allows at most 20 failed join attempts per 10 minutes across the service', async () => {
    const dad = (await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'Noodle', species: '' } })).json;
    const { code } = (await call(`/api/shares/${dad.shareId}/invite`, { method: 'POST', token: dad.token })).json;
    for (let i = 0; i < 20; i++) expect((await call('/api/join', { method: 'POST', body: { code: 'ZZZZ-ZZZZ', name: 'Eve' } })).status).toBe(404);
    const refused = await call('/api/join', { method: 'POST', body: { code, name: 'Alex' } }); // even the right code
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('600');
    clock = T0 + 10 * 60 * 1000;
    expect((await call('/api/join', { method: 'POST', body: { code, name: 'Alex' } })).status).toBe(200);
  });

  it('caps the number of shares', async () => {
    await restart({ maxShares: 2 });
    for (let i = 0; i < 2; i++) expect((await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: `Pet ${i}`, species: '' } })).status).toBe(200);
    expect((await call('/api/shares', { method: 'POST', body: { name: 'Dad', petName: 'One more', species: '' } })).status).toBe(503);
  });
});

describe('sync', () => {
  it('returns every newer record oldest first, with who made and who last changed it', async () => {
    const { dad, alex, sync } = await sharedPet();
    const first = await sync(alex, { since: 0, changes: [{ table: 'feedings', id: 'f1', row: feeding('f1') }] });
    expect(first.status).toBe(200);
    expect(first.json).toEqual({
      seq: 2,
      more: false,
      members: [{ id: dad.memberId, name: 'Dad', role: 'owner' }, { id: alex.memberId, name: 'Alex', role: 'member' }],
      changes: [
        { table: 'pets', id: 'pet-1', row: pet, by: dad.memberId, createdBy: dad.memberId, seq: 1 },
        { table: 'feedings', id: 'f1', row: feeding('f1'), by: alex.memberId, createdBy: alex.memberId, seq: 2 },
      ],
    });
    // Dad edits Alex's feeding, then deletes it: createdBy stays Alex, and a tombstone tells the others.
    const edit = await sync(dad, { since: 1, changes: [{ table: 'feedings', id: 'f1', row: feeding('f1', { quantity: 2 }) }] });
    expect(edit.json.changes).toEqual([{ table: 'feedings', id: 'f1', row: feeding('f1', { quantity: 2 }), by: dad.memberId, createdBy: alex.memberId, seq: 3 }]);
    await sync(dad, { since: 3, changes: [{ table: 'feedings', id: 'f1', row: null }] });
    const pulled = await sync(alex, { since: 2, changes: [] });
    expect(pulled.json).toMatchObject({ seq: 4, changes: [{ table: 'feedings', id: 'f1', row: null, by: dad.memberId, createdBy: alex.memberId, seq: 4 }] });
    // Deleting something the server never had stores nothing.
    expect((await sync(alex, { since: 4, changes: [{ table: 'poops', id: 'nope', row: null }] })).json).toMatchObject({ seq: 4, changes: [] });
  });

  it('pages long answers with more: true', async () => {
    await restart({ pageSize: 2 });
    const { alex, sync } = await sharedPet();
    await sync(alex, { since: 0, changes: ['a', 'b', 'c'].map((id) => ({ table: 'notes', id, row: { id, petId: 'pet-1', text: id } })) });
    const page1 = await sync(alex, { since: 0, changes: [] });
    expect(page1.json).toMatchObject({ seq: 2, more: true });
    expect(page1.json.changes.map((c) => c.id)).toEqual(['pet-1', 'a']);
    const page2 = await sync(alex, { since: 2, changes: [] });
    expect(page2.json).toMatchObject({ seq: 4, more: false });
    expect(page2.json.changes.map((c) => c.id)).toEqual(['b', 'c']);
  });

  it('sends everything again when the phone is ahead of the server', async () => {
    const { alex, sync } = await sharedPet();
    const res = await sync(alex, { since: 99, changes: [] });
    expect(res.json).toMatchObject({ seq: 1, changes: [{ id: 'pet-1' }] });
  });

  it('enforces the record and size limits without saving part of a request', async () => {
    await restart({ maxRecords: 3 });
    const { alex, sync } = await sharedPet();
    const notes = (ids) => ids.map((id) => ({ table: 'notes', id, row: { id, petId: 'pet-1', text: id } }));
    expect((await sync(alex, { since: 0, changes: notes(['a', 'b']) })).status).toBe(200);
    const full = await sync(alex, { since: 0, changes: notes(['a', 'c', 'd']) });
    expect(full.status).toBe(413);
    expect(full.json).toEqual({ error: 'this shared pet has too many records' });
    expect((await sync(alex, { since: 0, changes: [] })).json.seq).toBe(3); // nothing of the refused request was kept
    const huge = await call('/api/shares/' + 'f'.repeat(32) + '/sync', { method: 'POST', token: alex.token, body: { since: 0, changes: [], pad: 'x'.repeat(SHARE_LIMITS.maxBodyBytes) } });
    expect(huge.status).toBe(413);
  });

  it('accepts bodies over the device limit (128 KB) up to 2 MB', async () => {
    const { alex, sync } = await sharedPet();
    const changes = Array.from({ length: 20 }, (_, i) => ({ table: 'notes', id: `n${i}`, row: { id: `n${i}`, petId: 'pet-1', text: 'x'.repeat(15_000) } }));
    expect((await sync(alex, { since: 0, changes })).status).toBe(200);
  });

  it('notifies every other member with a known device, not the sender, one tag per notice', async () => {
    await store.put(DEVICE_A, { subscription: subscription('dad'), reminders: [], sent: {}, createdAt: T0, updatedAt: T0 });
    await store.put(DEVICE_B, { subscription: subscription('alex'), reminders: [], sent: {}, createdAt: T0, updatedAt: T0 });
    const { alex, sync, shareId } = await sharedPet({ alexDevice: DEVICE_B });
    const notices = [{ title: 'Alex fed Noodle', body: '1 Pinky mouse · Ate it' }, { title: 'Alex logged a poop for Noodle', body: 'Normal' }];
    await sync(alex, { since: 0, changes: [{ table: 'feedings', id: 'f1', row: feeding('f1') }], notices });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent).toEqual([
      { endpoint: subscription('dad').endpoint, payload: { title: 'Alex fed Noodle', body: '1 Pinky mouse · Ate it', url: '#/pets/pet-1', tag: `share-${shareId.slice(0, 8)}-2-0` } },
      { endpoint: subscription('dad').endpoint, payload: { title: 'Alex logged a poop for Noodle', body: 'Normal', url: '#/pets/pet-1', tag: `share-${shareId.slice(0, 8)}-2-1` } },
    ]);
    expect(logs).toEqual([]);
  });

  it('updates the device link, and forgets a device whose subscription is gone', async () => {
    await store.put(DEVICE_A, { subscription: subscription('dad'), reminders: [], sent: {}, createdAt: T0, updatedAt: T0 });
    const { dad, alex, sync } = await sharedPet();
    await sync(dad, { since: 0, changes: [], pushDeviceId: null }); // Dad turned notifications off
    await sync(alex, { since: 0, changes: [], notices: [{ title: 'Alex fed Noodle' }] });
    expect(sent).toEqual([]);
    await sync(dad, { since: 0, changes: [], pushDeviceId: DEVICE_A });
    sendResult = 'gone';
    await sync(alex, { since: 0, changes: [], notices: [{ title: 'Alex fed Noodle' }, { title: 'Alex fed Noodle again' }] });
    await vi.waitFor(() => expect(store.get(DEVICE_A)).toBeUndefined());
    await store.save(); // saves run in order: this one ends after the service's own
    expect(sent).toHaveLength(1); // the second notice isn't tried on a dead subscription
  });
});

describe('leave and stop', () => {
  it('a member leaves; the others keep sharing', async () => {
    const { dad, alex, sync, shareId } = await sharedPet();
    expect((await call(`/api/shares/${shareId}/members/me`, { method: 'DELETE', token: alex.token })).status).toBe(204);
    expect((await sync(alex, { since: 0, changes: [] })).status).toBe(404);
    expect((await call(`/api/shares/${shareId}`, { token: dad.token })).json.members.map((m) => m.name)).toEqual(['Dad']);
  });

  it('only the owner can stop sharing; afterwards every token gets 404', async () => {
    const { dad, alex, sync, shareId } = await sharedPet();
    const refused = await call(`/api/shares/${shareId}`, { method: 'DELETE', token: alex.token });
    expect(refused.status).toBe(403);
    expect((await call(`/api/shares/${shareId}`, { method: 'DELETE', token: dad.token })).status).toBe(204);
    expect(await readdir(path.join(dir, 'shares'))).toEqual([]);
    expect((await sync(alex, { since: 0, changes: [] })).status).toBe(404);
    expect((await sync(dad, { since: 0, changes: [] })).status).toBe(404);
  });

  it('the owner leaving stops sharing for everyone', async () => {
    const { dad, alex, sync, shareId } = await sharedPet();
    expect((await call(`/api/shares/${shareId}/members/me`, { method: 'DELETE', token: dad.token })).status).toBe(204);
    expect((await sync(alex, { since: 0, changes: [] })).status).toBe(404);
  });
});

describe('requests', () => {
  it('allows the Authorization header in the preflight', async () => {
    const res = await call(`/api/shares/${'a'.repeat(32)}/sync`, { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-headers')).toBe('Content-Type, Authorization');
  });

  it('401 without a token, 404 with a wrong one, 400 for a bad id, 405 for other methods', async () => {
    const { shareId } = await sharedPet();
    expect((await call(`/api/shares/${shareId}`)).status).toBe(401);
    expect((await call(`/api/shares/${shareId}`, { token: 'x'.repeat(43) })).status).toBe(404);
    expect((await call(`/api/shares/${'c'.repeat(32)}`, { token: 'x'.repeat(43) })).status).toBe(404);
    expect((await call('/api/shares/NOT-AN-ID', { token: 'x'.repeat(43) })).status).toBe(400);
    const wrong = await call(`/api/shares/${shareId}/sync`, { token: 'x'.repeat(43) });
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get('allow')).toBe('POST');
    expect((await call('/api/shares')).status).toBe(405);
    expect((await call('/api/join')).status).toBe(405);
    expect((await call('/api/shares', { method: 'POST', body: { name: '', petName: 'Noodle' } })).json).toEqual({ error: 'name must be 1 to 30 characters' });
    expect(logs).toEqual([]);
  });

  it('keeps shares across a restart of the service', async () => {
    const { alex, sync } = await sharedPet();
    shares = await openShares(path.join(dir, 'shares'));
    await restart();
    expect((await sync(alex, { since: 0, changes: [] })).json.changes.map((c) => c.id)).toEqual(['pet-1']);
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npm run test:server -- shareRoutes app`
Expected: FAIL. `shareRoutes.test.js` cannot import `../src/shareRoutes.js`; the CORS test in `app.test.js` gets `Content-Type` without `Authorization`.

- [ ] **Step 3: Implement**



**Create `server/src/http.js`:**

```js
/** A request the API refuses: `status` and a short `message` for the JSON answer. */
export class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

/** The request body as text, refusing more than `limit` bytes. */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (declared > limit) {
      reject(new HttpError(413, 'body too large'));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.removeAllListeners('data');
        req.resume();
        reject(new HttpError(413, 'body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** The JSON body (Content-Type application/json, at most `limit` bytes). */
export async function readJson(req, limit) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new HttpError(415, 'send application/json');
  }
  const text = await readBody(req, limit);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'body is not valid JSON');
  }
}
```

**Create `server/src/shareRoutes.js`:**

```js
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpError, readJson } from './http.js';
import { ShareFullError, ShareNotFound } from './shares.js';
import {
  CODE_ALPHABET, formatCode, isShareId, normalizeCode, SHARE_LIMITS, validateCreate, validateJoin, validateSync,
} from './shareValidate.js';

const SHARE_PATH = /^\/api\/shares\/([^/]+)(\/invite|\/sync|\/members\/me)?$/;
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const newId = () => randomBytes(16).toString('hex');
const newToken = () => randomBytes(32).toString('base64url');
const newCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

const memberList = (share) => Object.entries(share.members).map(([id, m]) => ({ id, name: m.name, role: m.role }));
const ownerName = (share) => Object.values(share.members).find((m) => m.role === 'owner')?.name ?? '';

/** The shared pet's id, from its pets record (for the notification's url). */
function sharedPetId(share) {
  for (const [key, record] of Object.entries(share.records)) {
    if (key.startsWith('pets:') && record.row !== null) return key.slice('pets:'.length);
  }
  return undefined;
}

/** The member whose token this is, compared by hash in constant time; 404 when none (wrong token, or the member left). */
function authenticate(share, token) {
  const presented = Buffer.from(sha256(token), 'hex');
  let found;
  for (const [id, member] of Object.entries(share.members)) {
    const stored = Buffer.from(String(member.tokenHash), 'hex');
    if (stored.length === presented.length && timingSafeEqual(stored, presented)) found = id;
  }
  if (!found) throw new HttpError(404, 'share not found');
  return found;
}

/**
 * The shared-pet routes (spec Part 2 §2.3). `route(req, pathname)` answers { status, body?, headers? }, or undefined for
 * any other path. Nothing is logged: names, rows, codes and tokens never reach the journal.
 */
export function createShareRoutes({ shares, store, send, now = Date.now, limits = SHARE_LIMITS }) {
  /** Times of failed join attempts in the last joinWindowMs, across the whole service. */
  let failures = [];

  const body = (req) => readJson(req, limits.maxBodyBytes);

  async function update(id, fn) {
    try {
      return await shares.update(id, fn);
    } catch (err) {
      if (err instanceof ShareNotFound) throw new HttpError(404, 'share not found');
      if (err instanceof ShareFullError) throw new HttpError(413, 'this shared pet holds too much data');
      throw err;
    }
  }

  /** Sends the notices to every other member whose device link points at a known device. Never rejects. */
  async function notify(deviceIds, notices, url, tag) {
    for (const deviceId of deviceIds) {
      const device = store.get(deviceId);
      if (!device) continue;
      for (const [i, n] of notices.entries()) {
        const result = await send(device.subscription, { title: n.title, body: n.body, url, tag: `${tag}-${i}` });
        if (result !== 'gone') continue;
        // A re-PUT during the send may have replaced the subscription: only forget the one that failed.
        if (store.get(deviceId)?.subscription.endpoint === device.subscription.endpoint) {
          store.remove(deviceId);
          await store.save().catch(() => {});
        }
        break;
      }
    }
  }

  async function create(req) {
    const input = validateCreate(await body(req));
    if (shares.count() >= limits.maxShares) throw new HttpError(503, 'too many shares');
    const t = new Date(now()).toISOString();
    const shareId = newId();
    const memberId = newId();
    const token = newToken();
    await shares.create({
      version: 1, id: shareId, petName: input.petName, species: input.species, createdAt: t, seq: 0,
      members: {
        [memberId]: { name: input.name, tokenHash: sha256(token), role: 'owner', ...(input.pushDeviceId ? { pushDeviceId: input.pushDeviceId } : {}), joinedAt: t },
      },
      invites: {},
      records: {},
    });
    return { status: 200, body: { shareId, memberId, token } };
  }

  async function join(req) {
    const input = validateJoin(await body(req));
    const t = now();
    failures = failures.filter((at) => t - at < limits.joinWindowMs);
    if (failures.length >= limits.maxJoinFailures) {
      throw new HttpError(429, 'too many tries, wait a few minutes', { 'Retry-After': String(Math.ceil(limits.joinWindowMs / 1000)) });
    }
    const fail = () => {
      failures.push(t);
      return new HttpError(404, 'code not found or expired');
    };
    const code = normalizeCode(input.code);
    const hash = code && sha256(code);
    const shareId = hash && shares.findInvite(hash, t);
    if (!shareId) throw fail();
    const answer = await update(shareId, (share) => {
      const invite = Object.hasOwn(share.invites, hash) ? share.invites[hash] : undefined;
      if (!invite || invite.expiresAt <= t) return { value: undefined };
      if (Object.keys(share.members).length >= limits.maxMembers) throw new HttpError(409, 'this pet is shared with too many phones');
      delete share.invites[hash]; // single use
      const memberId = newId();
      const token = newToken();
      share.members[memberId] = {
        name: input.name, tokenHash: sha256(token), role: 'member', ...(input.pushDeviceId ? { pushDeviceId: input.pushDeviceId } : {}),
        joinedAt: new Date(t).toISOString(),
      };
      return {
        value: { shareId, memberId, token, petName: share.petName, species: share.species, ownerName: ownerName(share) },
        save: true,
      };
    }).catch((err) => {
      if (err instanceof HttpError && err.status === 404) return undefined; // stopped meanwhile
      throw err;
    });
    if (!answer) throw fail();
    return { status: 200, body: answer };
  }

  async function invite(id, token) {
    const answer = await update(id, (share) => {
      authenticate(share, token);
      const code = newCode();
      const expiresAt = now() + limits.inviteMs;
      share.invites = { [sha256(code)]: { expiresAt } }; // a new code replaces older unused ones
      return { value: { code: formatCode(code), expiresAt: new Date(expiresAt).toISOString() }, save: true };
    });
    return { status: 200, body: answer };
  }

  async function info(id, token) {
    const answer = await update(id, (share) => {
      authenticate(share, token);
      return { value: { shareId: id, petName: share.petName, species: share.species, seq: share.seq, members: memberList(share) } };
    });
    return { status: 200, body: answer };
  }

  async function sync(req, id, token) {
    const input = validateSync(await body(req));
    const { answer, targets, petId, last } = await update(id, (share) => {
      const memberId = authenticate(share, token);
      const member = share.members[memberId];
      let save = false;
      if (input.pushDeviceId === null && member.pushDeviceId) {
        delete member.pushDeviceId;
        save = true;
      } else if (typeof input.pushDeviceId === 'string' && member.pushDeviceId !== input.pushDeviceId) {
        member.pushDeviceId = input.pushDeviceId;
        save = true;
      }
      let count = Object.keys(share.records).length;
      for (const change of input.changes) {
        const key = `${change.table}:${change.id}`;
        const old = Object.hasOwn(share.records, key) ? share.records[key] : undefined;
        if (!old && change.row === null) continue; // deleting something the others never had
        if (!old) {
          if (count >= limits.maxRecords) throw new HttpError(413, 'this shared pet has too many records');
          count += 1;
        }
        share.seq += 1;
        share.records[key] = { seq: share.seq, row: change.row, by: memberId, createdBy: old?.createdBy ?? memberId };
        save = true;
      }
      // A since beyond the share's seq means the server's copy went back in time: send everything again.
      const since = input.since > share.seq ? 0 : input.since;
      const newer = Object.entries(share.records)
        .filter(([, r]) => r.seq > since)
        .sort((a, b) => a[1].seq - b[1].seq);
      const page = newer.slice(0, limits.pageSize);
      const more = newer.length > page.length;
      const changes = page.map(([key, r]) => {
        const at = key.indexOf(':');
        return { table: key.slice(0, at), id: key.slice(at + 1), row: r.row, by: r.by, createdBy: r.createdBy, seq: r.seq };
      });
      const seq = more ? page[page.length - 1][1].seq : share.seq;
      const targets = input.notices.length === 0
        ? []
        : Object.entries(share.members).filter(([mid, m]) => mid !== memberId && m.pushDeviceId).map(([, m]) => m.pushDeviceId);
      return {
        value: { answer: { seq, changes, more, members: memberList(share) }, targets, petId: sharedPetId(share), last: share.seq },
        save,
      };
    });
    if (targets.length > 0) {
      // Each notice gets its own tag, so a second one doesn't silently replace the first on the phone.
      const url = petId ? `#/pets/${petId}` : '#/';
      void notify(targets, input.notices, url, `share-${id.slice(0, 8)}-${last}`);
    }
    return { status: 200, body: answer };
  }

  async function leave(id, token) {
    await update(id, (share) => {
      const memberId = authenticate(share, token);
      if (share.members[memberId].role === 'owner') return { value: undefined, remove: true }; // owner leaving = stop sharing
      delete share.members[memberId];
      return { value: undefined, save: true };
    });
    return { status: 204 };
  }

  async function stop(id, token) {
    await update(id, (share) => {
      const memberId = authenticate(share, token);
      if (share.members[memberId].role !== 'owner') throw new HttpError(403, 'only the phone that started sharing can stop it');
      return { value: undefined, remove: true };
    });
    return { status: 204 };
  }

  return async function route(req, pathname) {
    if (pathname === '/api/shares') {
      if (req.method !== 'POST') throw new HttpError(405, 'use POST', { Allow: 'POST' });
      return create(req);
    }
    if (pathname === '/api/join') {
      if (req.method !== 'POST') throw new HttpError(405, 'use POST', { Allow: 'POST' });
      return join(req);
    }
    const match = SHARE_PATH.exec(pathname);
    if (!match) return undefined;
    const [, id, sub = ''] = match;
    const allow = { '': 'GET, DELETE', '/invite': 'POST', '/sync': 'POST', '/members/me': 'DELETE' }[sub];
    if (!allow.split(', ').includes(req.method)) throw new HttpError(405, `use ${allow}`, { Allow: allow });
    if (!isShareId(id)) throw new HttpError(400, 'share id is not valid');
    const token = BEARER.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new HttpError(401, 'send the share token');
    if (sub === '/invite') return invite(id, token);
    if (sub === '/sync') return sync(req, id, token);
    if (sub === '/members/me') return leave(id, token);
    return req.method === 'GET' ? info(id, token) : stop(id, token);
  };
}
```

**In `server/src/app.js`, replace:**

```js
import { upsertDevice } from './scheduler.js';

```

**with:**

```js
import { upsertDevice } from './scheduler.js';
import { HttpError, readJson } from './http.js';
import { createShareRoutes } from './shareRoutes.js';

```

**In `server/src/app.js`, replace:**

```js

class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

/** The request body as text, refusing more than LIMITS.maxBodyBytes. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (declared > LIMITS.maxBodyBytes) {
      reject(new HttpError(413, 'body too large'));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > LIMITS.maxBodyBytes) {
        req.removeAllListeners('data');
        req.resume();
        reject(new HttpError(413, 'body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new HttpError(415, 'send application/json');
  }
  const text = await readBody(req);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'body is not valid JSON');
  }
}

const DEVICE_PATH = /^\/api\/devices\/([^/]+)(\/test)?$/;
```

**with:**

```js

const DEVICE_PATH = /^\/api\/devices\/([^/]+)(\/test)?$/;
```

**In `server/src/app.js`, replace:**

```js
 * The HTTP API (node:http request handler). Browsers may only call it from `allowedOrigins`;
 * requests without an Origin header (curl on the server) are allowed.
 */
export function createApp({ store, send, publicKey, allowedOrigins, now = Date.now, log = () => {} }) {
  return async function handle(req, res) {
```

**with:**

```js
 * The HTTP API (node:http request handler). Browsers may only call it from `allowedOrigins`;
 * requests without an Origin header (curl on the server) are allowed. `shares` (openShares) turns on the shared-pet routes.
 */
export function createApp({ store, send, publicKey, allowedOrigins, now = Date.now, log = () => {}, shares, shareLimits }) {
  const shareRoute = shares ? createShareRoutes({ shares, store, send, now, limits: shareLimits }) : undefined;
  return async function handle(req, res) {
```

**In `server/src/app.js`, replace:**

```js
          'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
```

**with:**

```js
          'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Max-Age': '86400',
```

**In `server/src/app.js`, replace:**

```js
        reply(200, { publicKey });
        return;
```

**with:**

```js
        reply(200, { publicKey });
        return;
      }
      const shared = await shareRoute?.(req, pathname);
      if (shared) {
        reply(shared.status, shared.body, shared.headers);
        return;
```

**In `server/src/app.js`, replace:**

```js
      if (req.method === 'PUT') {
        const input = validateDevicePut(await readJson(req));
        if (!store.get(id) && store.size() >= MAX_DEVICES) throw new HttpError(503, 'too many devices');
```

**with:**

```js
      if (req.method === 'PUT') {
        const input = validateDevicePut(await readJson(req, LIMITS.maxBodyBytes));
        if (!store.get(id) && store.size() >= MAX_DEVICES) throw new HttpError(503, 'too many devices');
```

**In `server/src/main.js`, replace:**

```js
import { openStore } from './store.js';
import { createScheduler, TICK_MS } from './scheduler.js';
```

**with:**

```js
import { openStore } from './store.js';
import { openShares } from './shares.js';
import { createScheduler, TICK_MS } from './scheduler.js';
```

**In `server/src/main.js`, replace:**

```js
const store = await openStore(path.join(dataDir, 'state.json'), log);
const send = createSender(webpush, { publicKey, privateKey, subject });
const scheduler = createScheduler({ store, send, log });
const handler = createApp({ store, send, publicKey, allowedOrigins, log });
const server = http.createServer((req, res) => {
```

**with:**

```js
const store = await openStore(path.join(dataDir, 'state.json'), log);
const shares = await openShares(path.join(dataDir, 'shares'), { log });
const send = createSender(webpush, { publicKey, privateKey, subject });
const scheduler = createScheduler({ store, send, log });
const handler = createApp({ store, send, publicKey, allowedOrigins, log, shares });
const server = http.createServer((req, res) => {
```

**In `server/src/main.js`, replace:**

```js
server.listen(port, host, () => {
  log(`reptender-push listening on http://${host}:${port} (${store.size()} devices)`);
  void tick();
```

**with:**

```js
server.listen(port, host, () => {
  log(`reptender-push listening on http://${host}:${port} (${store.size()} devices, ${shares.count()} shares)`);
  void tick();
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm run test:server -- shareRoutes app`
Expected: PASS (2 files; shareRoutes 20 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 518 tests (90 files), server 72 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add server/src/app.js server/src/http.js server/src/main.js server/src/shareRoutes.js server/test/app.test.js server/test/shareRoutes.test.js
git commit -m "feat(server): share routes with tokens, invites and notices" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 3: Phone schema version 3, kept out of backups

Spec §2.4 "Phone". Dexie schema version 3 adds exactly two tables and touches nothing else. `shares` holds this phone's membership of each share (token included), `syncBase` the last synced shared JSON of each row (`key = "<shareId>|<table>|<id>"`) and who first wrote it. Backups never contain them: `readAllTables` only reads `TABLE_NAMES`, and `restoreBackup` already clears every Dexie table, so a restore leaves no share behind. Backups stay at `schemaVersion: 2` (`BACKUP_SCHEMA_VERSION`) so a phone still on the old app can import them. `validRow(table, row)` checks one row exactly like a backup row; the sync engine uses it for every row that arrives from the server.

**Files:**
- Modify: `src/domain/types.ts`
- Modify: `src/db/db.ts`
- Modify: `src/db/backupSchema.ts`
- Modify: `src/db/backup.ts`
- Test (modify): `src/db/backup.test.ts`
- Test (modify): `src/db/schema.test.ts`
- Test (create): `src/db/shareTables.test.ts`

**Interfaces:**
- Produces (`src/domain/types.ts`): `ShareRole = 'owner' | 'member'`; `ShareMember { id; name; role }`; `Share { id; petId; memberId; token; role; myName; lastSeq; members: ShareMember[]; names: Record<string,string>; syncedAt?; error?; stoppedAt?; stoppedBy? }`; `SyncBase { key; shareId; json: string | null; createdBy? }`.
- Produces (`src/db/db.ts`): `SCHEMA_VERSION = 3`, `db.shares: EntityTable<Share,'id'>`, `db.syncBase: EntityTable<SyncBase,'key'>`.
- Produces (`src/db/backupSchema.ts`): `DEVICE_ONLY_TABLES = ['shares','syncBase'] as const`, `validRow(name: TableName, row: unknown) → Record<string, unknown> | undefined` (known fields only, `null`s dropped; undefined when invalid).
- Produces (`src/db/backup.ts`): `BACKUP_SCHEMA_VERSION = 2` (export and the "newer version" check use it instead of `SCHEMA_VERSION`).

- [ ] **Step 1: Write the failing tests**



**In `src/db/backup.test.ts`, replace:**

```ts
import { Blob as NodeBlob } from 'node:buffer';
import { db, resetDb, SCHEMA_VERSION } from './db';
import { createPet, getPet } from './pets';
```

**with:**

```ts
import { Blob as NodeBlob } from 'node:buffer';
import { db, resetDb } from './db';
import { createPet, getPet } from './pets';
```

**In `src/db/backup.test.ts`, replace:**

```ts
import {
  backupFileName, buildBackup, createBackup, createBackupFile, markBackedUp, parseBackup, readAllTables, restoreBackup,
  summarizeBackup, summaryText, type BackupJson,
} from './backup';
import { BackupError, TABLE_NAMES } from './backupSchema';
import { loadSampleData } from '../dev/sampleData';
```

**with:**

```ts
import {
  BACKUP_SCHEMA_VERSION, backupFileName, buildBackup, createBackup, createBackupFile, markBackedUp, parseBackup, readAllTables,
  restoreBackup, summarizeBackup, summaryText, type BackupJson,
} from './backup';
import { BackupError, DEVICE_ONLY_TABLES, TABLE_NAMES } from './backupSchema';
import { loadSampleData } from '../dev/sampleData';
```

**In `src/db/backup.test.ts`, replace:**

```ts
    const backup = await createBackup(now);
    expect(backup).toMatchObject({ app: 'RepTender', schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString() });
    expect(Object.keys(backup.tables).sort()).toEqual([...TABLE_NAMES].sort());
```

**with:**

```ts
    const backup = await createBackup(now);
    expect(backup).toMatchObject({ app: 'RepTender', schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: now.toISOString() });
    expect(Object.keys(backup.tables).sort()).toEqual([...TABLE_NAMES].sort());
```

**In `src/db/backup.test.ts`, replace:**

```ts
    expect(file.type).toBe('application/json');
    expect(JSON.parse(await file.text())).toMatchObject({ app: 'RepTender', schemaVersion: SCHEMA_VERSION });
    expect((await getSettings()).lastBackupAt).toBeUndefined(); // only after the file was handed over
```

**with:**

```ts
    expect(file.type).toBe('application/json');
    expect(JSON.parse(await file.text())).toMatchObject({ app: 'RepTender', schemaVersion: BACKUP_SCHEMA_VERSION });
    expect((await getSettings()).lastBackupAt).toBeUndefined(); // only after the file was handed over
```

**In `src/db/backup.test.ts`, replace:**

```ts
    ['another app', (b) => ({ ...b, app: 'SnakeKeeper' }), "isn't a RepTender backup"],
    ['a newer schema', (b) => ({ ...b, schemaVersion: SCHEMA_VERSION + 1 }), 'newer version of RepTender'],
    ['an unknown schema', (b) => ({ ...b, schemaVersion: 0 }), 'unknown schema version'],
```

**with:**

```ts
    ['another app', (b) => ({ ...b, app: 'SnakeKeeper' }), "isn't a RepTender backup"],
    ['a newer schema', (b) => ({ ...b, schemaVersion: BACKUP_SCHEMA_VERSION + 1 }), 'newer version of RepTender'],
    ['an unknown schema', (b) => ({ ...b, schemaVersion: 0 }), 'unknown schema version'],
```

**In `src/db/backup.test.ts`, replace:**

```ts
  it('knows every Dexie table, so a new table cannot be skipped by export and wiped by restore', () => {
    expect(db.tables.map((t) => t.name).sort()).toEqual([...TABLE_NAMES].sort());
  });
```

**with:**

```ts
  it('knows every Dexie table, so a new table cannot be skipped by export and wiped by restore', () => {
    expect(db.tables.map((t) => t.name).sort()).toEqual([...TABLE_NAMES, ...DEVICE_ONLY_TABLES].sort());
  });
```

**In `src/db/schema.test.ts`, replace:**

```ts
      'careCompletions', 'careTasks', 'feedings', 'foodItems', 'habitatReadings', 'measurements',
      'notes', 'pets', 'photos', 'poops', 'regurgitations', 'settings', 'sheds', 'vetVisits',
    ]);
    expect(await db.foodItems.count()).toBe(11);
  });
```

**with:**

```ts
      'careCompletions', 'careTasks', 'feedings', 'foodItems', 'habitatReadings', 'measurements',
      'notes', 'pets', 'photos', 'poops', 'regurgitations', 'settings', 'shares', 'sheds', 'syncBase', 'vetVisits',
    ]);
    expect(await db.foodItems.count()).toBe(11);
  });
});

describe('schema version 3 (Plan 6: shared pets)', () => {
  const V2_DB = 'reptender-upgrade-v2-test';
  const V2_STORES = {
    ...V1_STORES,
    sheds: 'id, petId, [petId+date]',
    poops: 'id, petId, [petId+at]',
    measurements: 'id, petId, [petId+date]',
    habitatReadings: 'id, petId, [petId+at]',
    careTasks: 'id, petId',
    careCompletions: 'id, taskId, [taskId+at]',
    vetVisits: 'id, petId, [petId+date]',
    notes: 'id, petId, [petId+at]',
  };

  afterEach(async () => {
    await Dexie.delete(V2_DB);
  });

  it('upgrades a version 2 database: every row stays, the share tables start empty', async () => {
    const ts = '2026-12-01T12:00:00.000Z';
    const v2 = new Dexie(V2_DB);
    v2.version(1).stores(V1_STORES);
    v2.version(2).stores(V2_STORES);
    await v2.table('pets').add({
      id: 'p1', name: 'Noodle', species: 'Corn Snake', sex: 'female', origin: 'captive_bred', birthDateApprox: false,
      feedingIntervalDays: 5, usualQuantity: 1, habitatTargets: { warmMinC: 30 }, photoId: 'ph1', createdAt: ts, updatedAt: ts,
    });
    await v2.table('feedings').add({ id: 'f1', petId: 'p1', at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate', createdAt: ts, updatedAt: ts });
    await v2.table('sheds').add({ id: 's1', petId: 'p1', date: '2026-11-30', quality: 'complete', createdAt: ts, updatedAt: ts });
    await v2.table('notes').add({ id: 'n1', petId: 'p1', at: ts, text: 'Shed soon', createdAt: ts, updatedAt: ts });
    await v2.table('settings').add({ id: 'settings', theme: 'dark', tempUnit: 'C', weightUnit: 'g', lengthUnit: 'cm', pushEnabled: true, pushDeviceId: 'd'.repeat(32) });
    v2.close();

    const v3 = new RepTenderDB(V2_DB);
    await v3.open();
    expect(v3.verno).toBe(3);
    expect(await v3.pets.get('p1')).toMatchObject({ name: 'Noodle', photoId: 'ph1', habitatTargets: { warmMinC: 30 } });
    expect(await v3.feedings.get('f1')).toMatchObject({ outcome: 'ate' });
    expect(await v3.sheds.get('s1')).toMatchObject({ quality: 'complete' });
    expect(await v3.notes.get('n1')).toMatchObject({ text: 'Shed soon' });
    expect(await v3.settings.get('settings')).toMatchObject({ theme: 'dark', pushEnabled: true });
    expect(await v3.shares.count()).toBe(0);
    expect(await v3.syncBase.count()).toBe(0);
    await v3.shares.add({ id: 's'.repeat(32), petId: 'p1', memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'owner', myName: 'Dad', lastSeq: 0, members: [], names: {} });
    await v3.syncBase.add({ key: `${'s'.repeat(32)}|feedings|f1`, shareId: 's'.repeat(32), json: '{}' });
    expect(await v3.shares.where('petId').equals('p1').count()).toBe(1);
    expect(await v3.syncBase.where('shareId').equals('s'.repeat(32)).count()).toBe(1);
    v3.close();
  });
```

**Create `src/db/shareTables.test.ts`:**

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { db, resetDb } from './db';
import { createPet } from './pets';
import { logFeeding } from './feedings';
import { createBackup, parseBackup, restoreBackup } from './backup';
import { validRow } from './backupSchema';

const SHARE_ID = 's'.repeat(32);
const TOKEN = 'SECRET-TOKEN-abcdefghijklmnopqrstuvwxyz0123';

beforeEach(async () => {
  await resetDb();
});

async function seedShared() {
  const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
  const meal = await logFeeding({ petId: noodle.id, at: '2026-12-01T18:00:00.000Z', foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await db.shares.add({
    id: SHARE_ID, petId: noodle.id, memberId: 'm'.repeat(32), token: TOKEN, role: 'owner', myName: 'Dad', lastSeq: 2,
    members: [{ id: 'm'.repeat(32), name: 'Dad', role: 'owner' }], names: { ['m'.repeat(32)]: 'Dad' },
  });
  await db.syncBase.add({ key: `${SHARE_ID}|feedings|${meal.id}`, shareId: SHARE_ID, json: '{"id":"x"}', createdBy: 'm'.repeat(32) });
  return noodle;
}

describe('share tables and backups', () => {
  it('a backup never holds the share tables or a token', async () => {
    await seedShared();
    const backup = await createBackup(new Date(2026, 11, 12));
    expect(Object.keys(backup.tables)).not.toContain('shares');
    expect(Object.keys(backup.tables)).not.toContain('syncBase');
    expect(JSON.stringify(backup)).not.toContain(TOKEN);
    expect(backup.tables.feedings).toHaveLength(1);
  });

  it('restoring a backup clears both share tables (this phone stops sharing)', async () => {
    await seedShared();
    const parsed = parseBackup(JSON.stringify(await createBackup(new Date(2026, 11, 12))));
    await restoreBackup(parsed);
    expect(await db.shares.count()).toBe(0);
    expect(await db.syncBase.count()).toBe(0);
    expect(await db.pets.count()).toBe(1);
    expect(await db.feedings.count()).toBe(1);
  });
});

describe('validRow', () => {
  const ts = '2026-12-01T18:00:00.000Z';

  it('checks a row like a backup row and drops null and unknown fields', () => {
    expect(validRow('poops', { id: 'p1', petId: 'pet', at: ts, kind: 'runny', notes: null, extra: 'x', createdAt: ts, updatedAt: ts })).toEqual({
      id: 'p1', petId: 'pet', at: ts, kind: 'runny', createdAt: ts, updatedAt: ts,
    });
    expect(validRow('poops', { id: 'p1', petId: 'pet', at: ts, kind: 'green', createdAt: ts, updatedAt: ts })).toBeUndefined();
    expect(validRow('poops', { id: 'p1', petId: 'pet', at: 'yesterday', kind: 'normal', createdAt: ts, updatedAt: ts })).toBeUndefined();
    expect(validRow('poops', 'nope')).toBeUndefined();
  });

  it('keeps the "at least one value" rule and nested objects', () => {
    expect(validRow('measurements', { id: 'm1', petId: 'pet', date: '2026-12-01', createdAt: ts, updatedAt: ts })).toBeUndefined();
    expect(validRow('measurements', { id: 'm1', petId: 'pet', date: '2026-12-01', weightG: 42, createdAt: ts, updatedAt: ts })).toMatchObject({ weightG: 42 });
    const pet = {
      id: 'pet', name: 'Noodle', species: 'Corn Snake', sex: 'female', birthDateApprox: false, origin: 'unknown', feedingIntervalDays: 5,
      usualQuantity: 1, habitatTargets: { warmMinC: 30, coolMinC: null }, sire: { name: 'Big Red', petId: null }, createdAt: ts, updatedAt: ts,
    };
    expect(validRow('pets', pet)).toEqual({ ...pet, habitatTargets: { warmMinC: 30 }, sire: { name: 'Big Red' } });
    expect(validRow('vetVisits', { id: 'v1', petId: 'pet', date: '2026-12-01', photoIds: [], createdAt: ts, updatedAt: ts })).toBeDefined();
    expect(validRow('vetVisits', { id: 'v1', petId: 'pet', date: '2026-12-01', createdAt: ts, updatedAt: ts })).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/db/schema.test.ts src/db/shareTables.test.ts src/db/backup.test.ts`
Expected: FAIL. `shareTables.test.ts` fails on the missing `db.shares` / `DEVICE_ONLY_TABLES` / `validRow`; the schema tests miss the two tables and version 3; `backup.test.ts` imports `BACKUP_SCHEMA_VERSION`, which is still undefined.

- [ ] **Step 3: Implement**



**In `src/domain/types.ts`, replace:**

```ts
  pushEnabled?: boolean;
}
```

**with:**

```ts
  pushEnabled?: boolean;
}

export type ShareRole = 'owner' | 'member';

export interface ShareMember {
  id: string;
  name: string;
  role: ShareRole;
}

/** This phone's membership of a shared pet (Plan 6). Holds the member token: never in a backup. */
export interface Share {
  /** The share's id on the server: 32 hex digits. */
  id: string;
  petId: string;
  memberId: string;
  /** The secret the server knows this phone by (43 characters). */
  token: string;
  role: ShareRole;
  myName: string;
  /** The server's seq this phone has seen everything up to. */
  lastSeq: number;
  members: ShareMember[];
  /** Every member name seen, also of phones that left, by member id (for the author chips). */
  names: Record<string, string>;
  syncedAt?: string;
  /** Why the last sync failed (cleared by the next good one). */
  error?: string;
  /** Another phone stopped sharing: the profile shows a note until it is dismissed, then the row is deleted. */
  stoppedAt?: string;
  /** The name of the phone that stopped sharing, when it wasn't this one. */
  stoppedBy?: string;
}

/** A shared row as last agreed with the server (Plan 6). Never in a backup. */
export interface SyncBase {
  /** "<shareId>|<table>|<id>" */
  key: string;
  shareId: string;
  /** The row's shared form as canonical JSON, or null for a deleted row. */
  json: string | null;
  /** The member id of the phone that first logged it. */
  createdBy?: string;
}
```

**In `src/db/db.ts`, replace:**

```ts
  CareCompletion, CareTask, Feeding, FoodItem, HabitatReading, Measurement, Note, Pet, Photo, Poop,
  Regurgitation, Settings, Shed, VetVisit,
} from '../domain/types';
import { newId, nowIso } from './ids';

export const SCHEMA_VERSION = 2;

```

**with:**

```ts
  CareCompletion, CareTask, Feeding, FoodItem, HabitatReading, Measurement, Note, Pet, Photo, Poop,
  Regurgitation, Settings, Share, Shed, SyncBase, VetVisit,
} from '../domain/types';
import { newId, nowIso } from './ids';

export const SCHEMA_VERSION = 3;

```

**In `src/db/db.ts`, replace:**

```ts
  notes!: EntityTable<Note, 'id'>;

```

**with:**

```ts
  notes!: EntityTable<Note, 'id'>;
  shares!: EntityTable<Share, 'id'>;
  syncBase!: EntityTable<SyncBase, 'key'>;

```

**In `src/db/db.ts`, replace:**

```ts
      });
    this.on('populate', (tx) => {
```

**with:**

```ts
      });
    // Plan 6: shared pets. Two new tables only; every existing table and row stays as it is.
    this.version(3).stores({
      shares: 'id, petId',
      syncBase: 'key, shareId',
    });
    this.on('populate', (tx) => {
```

**In `src/db/backupSchema.ts`, replace:**

```ts

/** Every Dexie table (schema version 2). */
export const TABLE_NAMES: readonly TableName[] = [
```

**with:**

```ts

/**
 * Every table a backup holds: all Dexie tables except `shares` and `syncBase` (schema version 3), which hold this phone's
 * share tokens and are never exported. A restore clears them (the phone stops sharing).
 */
export const TABLE_NAMES: readonly TableName[] = [
```

**In `src/db/backupSchema.ts`, replace:**

```ts
  'measurements', 'habitatReadings', 'careTasks', 'careCompletions', 'vetVisits', 'notes',
];

/** The tables a schema version 1 (Plan 1) backup has. */
```

**with:**

```ts
  'measurements', 'habitatReadings', 'careTasks', 'careCompletions', 'vetVisits', 'notes',
];

/** The Dexie tables that belong to this phone only and are never in a backup (Plan 6). */
export const DEVICE_ONLY_TABLES = ['shares', 'syncBase'] as const;

/** The tables a schema version 1 (Plan 1) backup has. */
```

**In `src/db/backupSchema.ts`, replace:**

```ts

/** Checks one table's rows and returns them with null optional fields removed. */
```

**with:**

```ts

/** What is wrong with `row` as a record of the table (the end of an error message), or undefined when it is valid. */
function rowProblem(spec: TableSpec, row: unknown): string | undefined {
  if (!isObject(row)) return ' is not a record.';
  for (const [key, field] of Object.entries(spec.fields)) {
    if (!fieldOk(row[key], field)) return `: "${key}" is missing or not valid.`;
  }
  if (spec.atLeastOne && spec.atLeastOne.every((k) => row[k] === undefined || row[k] === null)) {
    return ` needs at least one of ${spec.atLeastOne.join(', ')}.`;
  }
  return undefined;
}

/** Checks one table's rows and returns them with null optional fields removed. */
```

**In `src/db/backupSchema.ts`, replace:**

```ts
  return rows.map((row, i) => {
    if (!isObject(row)) return fail(name, i, ' is not a record.');
    for (const [key, field] of Object.entries(spec.fields)) {
      if (!fieldOk(row[key], field)) fail(name, i, `: "${key}" is missing or not valid.`);
    }
    if (spec.atLeastOne && spec.atLeastOne.every((k) => row[k] === undefined || row[k] === null)) {
      fail(name, i, ` needs at least one of ${spec.atLeastOne.join(', ')}.`);
    }
    const id = String(row.id);
    if (ids.has(id)) fail(name, i, ': "id" is used twice.');
    ids.add(id);
    return cleanFields(row, spec.fields);
  });
}
```

**with:**

```ts
  return rows.map((row, i) => {
    const problem = rowProblem(spec, row);
    if (problem) fail(name, i, problem);
    const record = row as Record<string, unknown>;
    const id = String(record.id);
    if (ids.has(id)) fail(name, i, ': "id" is used twice.');
    ids.add(id);
    return cleanFields(record, spec.fields);
  });
}

/**
 * One row checked by the same rules as a backup row (field types, required fields, "at least one of"), returned with
 * null and unknown fields removed; undefined when it isn't valid. Used for rows that arrive from another phone.
 */
export function validRow(name: TableName, row: unknown): Record<string, unknown> | undefined {
  const spec = SPECS[name];
  if (rowProblem(spec, row) !== undefined) return undefined;
  const source = row as Record<string, unknown>;
  const known: Record<string, unknown> = {};
  for (const key of Object.keys(spec.fields)) if (key in source) known[key] = source[key];
  return cleanFields(known, spec.fields);
}
```

**In `src/db/backup.ts`, replace:**

```ts
import { blobToDataUrl, dataUrlToBlob, IMPORTABLE_IMAGE_TYPE } from '../lib/base64';
import { db, DEFAULT_SETTINGS, SCHEMA_VERSION } from './db';
import { deviceSettings, updateSettings, withoutDeviceSettings } from './settings';
```

**with:**

```ts
import { blobToDataUrl, dataUrlToBlob, IMPORTABLE_IMAGE_TYPE } from '../lib/base64';
import { db, DEFAULT_SETTINGS } from './db';
import { deviceSettings, updateSettings, withoutDeviceSettings } from './settings';
```

**In `src/db/backup.ts`, replace:**

```ts
export const BACKUP_APP = 'RepTender';

```

**with:**

```ts
export const BACKUP_APP = 'RepTender';

/**
 * The backup file's format version. Dexie schema version 3 only added the share tables, which are never in a backup,
 * so files stay at version 2 (and a phone still on the previous app version can import them).
 */
export const BACKUP_SCHEMA_VERSION = 2;

```

**In `src/db/backup.ts`, replace:**

```ts
      app: BACKUP_APP,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: now.toISOString(),
```

**with:**

```ts
      app: BACKUP_APP,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: now.toISOString(),
```

**In `src/db/backup.ts`, replace:**

```ts
  }
  if (version > SCHEMA_VERSION) {
    throw new BackupError('This backup comes from a newer version of RepTender. Update the app, then import it again.');
```

**with:**

```ts
  }
  if (version > BACKUP_SCHEMA_VERSION) {
    throw new BackupError('This backup comes from a newer version of RepTender. Update the app, then import it again.');
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/db/schema.test.ts src/db/shareTables.test.ts src/db/backup.test.ts`
Expected: PASS (3 files).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 523 tests (91 files), server 72 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/db/backup.test.ts src/db/backup.ts src/db/backupSchema.ts src/db/db.ts src/db/schema.test.ts src/db/shareTables.test.ts src/domain/types.ts
git commit -m "feat: Dexie schema v3 with share tables kept out of backups" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 4: Share API client and a fake share server for tests

The phone's HTTP client for the share routes, next to `pushApi.ts` and using the same server URL (`PUSH_SERVER_URL`, overridable with `VITE_PUSH_SERVER_URL`). Calls time out after 30 s. Every answer's shape is checked before use. `src/test/shareServer.ts` is an in-memory fake of the routes (same status codes, paging and member rules as Task 2) that later tasks' tests use instead of a network.

**Files:**
- Create: `src/lib/shareApi.ts`
- Test (create): `src/lib/shareApi.test.ts`
- Test (create): `src/test/shareServer.ts`

**Interfaces:**
- Consumes: `PUSH_SERVER_URL` from `src/lib/pushApi.ts`.
- Produces (`src/lib/shareApi.ts`): `ShareApiError(message, status?)`; `SHARE_CALL_TIMEOUT_MS = 30_000`; types `Created {shareId, memberId, token}`, `Joined extends Created {petName, species, ownerName}`, `Invite {code, expiresAt}`, `ShareInfo`, `OutgoingChange {table, id, row: Record<string,unknown> | null}`, `RemoteRecord extends OutgoingChange {seq, by, createdBy}`, `Notice {title, body}`, `SyncRequest {since, changes, notices?, pushDeviceId?: string | null}`, `SyncAnswer {seq, changes: RemoteRecord[], more, members}`; functions `createShare`, `createInvite(shareId, token)`, `joinShare`, `getShareInfo`, `syncShareApi(shareId, token, body)`, `leaveShare(shareId, token)`, `stopShare(shareId, token)`. Messages: offline "Couldn't reach the RepTender server. Check the internet connection and try again."; HTTP error "The RepTender server answered with an error (N). Please try again later." (the status is on `err.status`).
- Produces (`src/test/shareServer.ts`): `mockShareServer({ pageSize? }) → ShareServer` with `shares`, `calls`, `routeCalls(route)`, `notices`, `fail.<route> = status` (0 = offline), `addMember(shareId, name)`, `remoteSync(shareId, memberId, changes)`, `row(shareId, table, id)`, `createRemoteShare(ownerName, petName)`, `makeCode(shareId)`. It stubs `fetch` (undone by `vi.unstubAllGlobals()`).

- [ ] **Step 1: Write the failing tests**

The fake server is test support, so it is written with the tests.

**Create `src/lib/shareApi.test.ts`:**

```ts
import { afterEach, expect, it, vi } from 'vitest';
import {
  createInvite, createShare, getShareInfo, joinShare, leaveShare, SHARE_CALL_TIMEOUT_MS, ShareApiError, stopShare, syncShareApi,
} from './shareApi';
import { mockShareServer } from '../test/shareServer';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const row = { id: 'pet-1', name: 'Noodle' };

it('creates, invites, joins, syncs and leaves, sending the token as a Bearer header', async () => {
  const server = mockShareServer();
  const dad = await createShare({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
  expect(dad).toEqual({ shareId: expect.stringMatching(/^[0-9a-f]{32}$/), memberId: expect.any(String), token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
  const first = await syncShareApi(dad.shareId, dad.token, { since: 0, changes: [{ table: 'pets', id: 'pet-1', row }], pushDeviceId: null });
  expect(first).toMatchObject({ seq: 1, more: false, changes: [{ table: 'pets', id: 'pet-1', row, by: dad.memberId, createdBy: dad.memberId, seq: 1 }] });
  const invite = await createInvite(dad.shareId, dad.token);
  expect(invite.code).toMatch(/^.{4}-.{4}$/);
  const alex = await joinShare({ code: invite.code, name: 'Alex' });
  expect(alex).toMatchObject({ shareId: dad.shareId, petName: 'Noodle', species: 'Corn Snake', ownerName: 'Dad' });
  expect((await getShareInfo(dad.shareId, alex.token)).members.map((m) => m.name)).toEqual(['Dad', 'Alex']);
  await leaveShare(dad.shareId, alex.token);
  await stopShare(dad.shareId, dad.token);

  const [create, sync] = server.fetchMock.mock.calls;
  expect(create![1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store' });
  expect(sync![1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dad.token}` } });
  expect(server.calls.map((c) => c.route)).toEqual(['create', 'sync', 'invite', 'join', 'info', 'leave', 'stop']);
});

it('turns failures into ShareApiError with the status', async () => {
  const server = mockShareServer();
  server.fail.create = 0;
  await expect(createShare({ name: 'Dad', petName: 'Noodle', species: '' })).rejects.toThrow("Couldn't reach the RepTender server");
  server.fail.join = 429;
  const err = await joinShare({ code: 'ABCD-EFGH', name: 'Alex' }).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ShareApiError);
  expect(err).toMatchObject({ status: 429, message: 'The RepTender server answered with an error (429). Please try again later.' });
  await expect(syncShareApi('a'.repeat(32), 't'.repeat(43), { since: 0, changes: [] })).rejects.toMatchObject({ status: 404 });
});

it('refuses answers it does not understand', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ seq: 1, changes: [{ table: 'pets' }], more: false, members: [] }), { status: 200 })));
  await expect(syncShareApi('a'.repeat(32), 't'.repeat(43), { since: 0, changes: [] })).rejects.toThrow("an answer this app doesn't understand");
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ shareId: 'x', memberId: 'y', token: 'z' }), { status: 200 })));
  await expect(createShare({ name: 'Dad', petName: 'Noodle', species: '' })).rejects.toBeInstanceOf(ShareApiError);
});

it('gives up on a call that hangs', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))),
  );
  const result = createInvite('a'.repeat(32), 't'.repeat(43)).catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(SHARE_CALL_TIMEOUT_MS);
  expect(await result).toBeInstanceOf(ShareApiError);
  expect(vi.getTimerCount()).toBe(0);
});
```

**Create `src/test/shareServer.ts`:**

```ts
import { vi } from 'vitest';
import { PUSH_SERVER_URL } from '../lib/pushApi';
import type { ShareRole } from '../domain/types';

type Row = Record<string, unknown>;

interface FakeMember {
  name: string;
  token: string;
  role: ShareRole;
  pushDeviceId?: string;
}

interface FakeRecord {
  seq: number;
  row: Row | null;
  by: string;
  createdBy: string;
}

export interface FakeShare {
  id: string;
  petName: string;
  species: string;
  seq: number;
  members: Map<string, FakeMember>;
  code?: string;
  /** "<table>:<id>" → record */
  records: Map<string, FakeRecord>;
}

export interface ShareCall {
  method: string;
  path: string;
  /** Which route: create, invite, join, info, sync, leave, stop. */
  route: string;
  body?: unknown;
  token?: string;
}

export interface FakeChange {
  table: string;
  id: string;
  row: Row | null;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Stubs fetch with an in-memory share API that behaves like server/src/shareRoutes.js: records with seq, by and createdBy,
 * tombstones, paging, single-use codes, 404 for unknown shares and tokens. `fail.<route> = status` makes a route answer
 * with that status (0: the network fails). `addMember` and `remoteSync` play the other phone.
 */
export function mockShareServer({ pageSize = 2000 }: { pageSize?: number } = {}) {
  const shares = new Map<string, FakeShare>();
  const calls: ShareCall[] = [];
  const notices: { shareId: string; from: string; notices: unknown[]; to: string[] }[] = [];
  const fail: Record<string, number | undefined> = {};
  let n = 0;
  const newHex = () => (++n).toString(16).padStart(32, '0');
  const newToken = () => `t${(++n).toString().padStart(42, '0')}`;
  const newCode = () => `C${(++n).toString().padStart(7, '0')}`.replace(/[01]/g, 'Z').slice(0, 8);

  function addMember(shareId: string, name: string, role: ShareRole = 'member', pushDeviceId?: string) {
    const share = shares.get(shareId)!;
    const memberId = newHex();
    const token = newToken();
    share.members.set(memberId, { name, token, role, ...(pushDeviceId ? { pushDeviceId } : {}) });
    return { memberId, token };
  }

  function apply(share: FakeShare, memberId: string, changes: FakeChange[]) {
    for (const c of changes) {
      const key = `${c.table}:${c.id}`;
      const old = share.records.get(key);
      if (!old && c.row === null) continue;
      share.seq += 1;
      share.records.set(key, { seq: share.seq, row: clone(c.row), by: memberId, createdBy: old?.createdBy ?? memberId });
    }
  }

  const memberList = (share: FakeShare) => [...share.members].map(([id, m]) => ({ id, name: m.name, role: m.role }));

  function answer(share: FakeShare, since: number) {
    const from = since > share.seq ? 0 : since;
    const newer = [...share.records].filter(([, r]) => r.seq > from).sort((a, b) => a[1].seq - b[1].seq);
    const page = newer.slice(0, pageSize);
    const more = newer.length > page.length;
    return {
      seq: more ? page[page.length - 1]![1].seq : share.seq,
      more,
      members: memberList(share),
      changes: page.map(([key, r]) => {
        const at = key.indexOf(':');
        return { table: key.slice(0, at), id: key.slice(at + 1), row: clone(r.row), by: r.by, createdBy: r.createdBy, seq: r.seq };
      }),
    };
  }

  const json = (status: number, body?: unknown) =>
    body === undefined ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (!url.startsWith(PUSH_SERVER_URL)) throw new TypeError(`unexpected fetch ${url}`);
    const path = url.slice(PUSH_SERVER_URL.length);
    const method = init.method ?? 'GET';
    const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
    const token = auth?.replace(/^Bearer /, '');
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    const m = /^\/api\/shares\/([0-9a-f]{32})(\/invite|\/sync|\/members\/me)?$/.exec(path);
    const route =
      path === '/api/shares' ? 'create'
        : path === '/api/join' ? 'join'
          : m?.[2] === '/invite' ? 'invite'
            : m?.[2] === '/sync' ? 'sync'
              : m?.[2] === '/members/me' ? 'leave'
                : m && method === 'GET' ? 'info'
                  : m ? 'stop' : 'unknown';
    calls.push({ method, path, route, ...(body ? { body } : {}), ...(token ? { token } : {}) });
    const forced = fail[route];
    if (forced === 0) throw new TypeError('Failed to fetch');
    if (forced) return json(forced, { error: 'forced' });

    if (route === 'create') {
      const id = newHex();
      shares.set(id, { id, petName: String(body!.petName), species: String(body!.species), seq: 0, members: new Map(), records: new Map() });
      const owner = addMember(id, String(body!.name), 'owner', body!.pushDeviceId as string | undefined);
      return json(200, { shareId: id, ...owner });
    }
    if (route === 'join') {
      const code = String(body!.code).replace(/[\s-]/g, '').toUpperCase();
      const share = [...shares.values()].find((s) => s.code === code);
      if (!share) return json(404, { error: 'code not found or expired' });
      share.code = undefined;
      const member = addMember(share.id, String(body!.name), 'member', body!.pushDeviceId as string | undefined);
      const ownerName = [...share.members.values()].find((x) => x.role === 'owner')!.name;
      return json(200, { shareId: share.id, ...member, petName: share.petName, species: share.species, ownerName });
    }
    const share = m ? shares.get(m[1]!) : undefined;
    const memberId = share && [...share.members].find(([, x]) => x.token === token)?.[0];
    if (!share || !memberId) return json(404, { error: 'share not found' });
    const member = share.members.get(memberId)!;
    if (route === 'invite') {
      share.code = newCode();
      return json(200, { code: `${share.code.slice(0, 4)}-${share.code.slice(4)}`, expiresAt: '2026-12-13T18:00:00.000Z' });
    }
    if (route === 'info') return json(200, { shareId: share.id, petName: share.petName, species: share.species, seq: share.seq, members: memberList(share) });
    if (route === 'sync') {
      if ('pushDeviceId' in body!) {
        if (body!.pushDeviceId === null) delete member.pushDeviceId;
        else member.pushDeviceId = String(body!.pushDeviceId);
      }
      apply(share, memberId, body!.changes as FakeChange[]);
      const sent = (body!.notices as unknown[] | undefined) ?? [];
      if (sent.length > 0) {
        const to = [...share.members].filter(([id, x]) => id !== memberId && x.pushDeviceId).map(([, x]) => x.pushDeviceId!);
        notices.push({ shareId: share.id, from: memberId, notices: sent, to });
      }
      return json(200, answer(share, Number(body!.since)));
    }
    if (route === 'leave') {
      if (member.role === 'owner') shares.delete(share.id);
      else share.members.delete(memberId);
      return json(204);
    }
    if (route === 'stop') {
      if (member.role !== 'owner') return json(403, { error: 'only the owner' });
      shares.delete(share.id);
      return json(204);
    }
    return json(404, { error: 'not found' });
  });
  vi.stubGlobal('fetch', fetchMock);

  return {
    shares,
    calls,
    notices,
    fail,
    fetchMock,
    /** Calls of one route. */
    routeCalls: (route: string) => calls.filter((c) => c.route === route),
    addMember,
    /** Another phone (a member of the share) syncs these changes. */
    remoteSync: (shareId: string, memberId: string, changes: FakeChange[]) => apply(shares.get(shareId)!, memberId, changes),
    /** The row the server holds for a table and id (null for a tombstone, undefined when unknown). */
    row: (shareId: string, table: string, id: string) => shares.get(shareId)?.records.get(`${table}:${id}`)?.row,
    record: (shareId: string, table: string, id: string) => shares.get(shareId)?.records.get(`${table}:${id}`),
    /** A share made directly on the server, as if another phone had started sharing. */
    createRemoteShare(ownerName: string, petName: string, species = 'Corn Snake') {
      const id = newHex();
      shares.set(id, { id, petName, species, seq: 0, members: new Map(), records: new Map() });
      const owner = addMember(id, ownerName, 'owner');
      return { shareId: id, ...owner };
    },
    /** A fresh invite code for a share ("ABCD-EFGH"). */
    makeCode(shareId: string) {
      const share = shares.get(shareId)!;
      share.code = newCode();
      return `${share.code.slice(0, 4)}-${share.code.slice(4)}`;
    },
  };
}

export type ShareServer = ReturnType<typeof mockShareServer>;
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/lib/shareApi.test.ts`
Expected: FAIL. Cannot import `./shareApi`.

- [ ] **Step 3: Implement**



**Create `src/lib/shareApi.ts`:**

```ts
import type { ShareMember } from '../domain/types';
import { PUSH_SERVER_URL } from './pushApi';

/** A failed call to the share API. `message` can be shown as is; `status` is the HTTP status (none when offline). */
export class ShareApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ShareApiError';
    this.status = status;
  }
}

/** Longer than the push calls: a sync can carry up to 2 MB on a weak connection. */
export const SHARE_CALL_TIMEOUT_MS = 30_000;

export interface Created {
  shareId: string;
  memberId: string;
  token: string;
}

export interface Joined extends Created {
  petName: string;
  species: string;
  ownerName: string;
}

export interface Invite {
  /** "NBK4-H7PQ" */
  code: string;
  expiresAt: string;
}

export interface ShareInfo {
  shareId: string;
  petName: string;
  species: string;
  seq: number;
  members: ShareMember[];
}

/** A change this phone sends: a row in its shared form, or null for a deleted row. */
export interface OutgoingChange {
  table: string;
  id: string;
  row: Record<string, unknown> | null;
}

/** A record as the server holds it: `by` changed it last, `createdBy` logged it first. */
export interface RemoteRecord extends OutgoingChange {
  by: string;
  createdBy: string;
  seq: number;
}

export interface Notice {
  title: string;
  body: string;
}

export interface SyncRequest {
  since: number;
  changes: OutgoingChange[];
  notices?: Notice[];
  /** This phone's push device while notifications are on, null when off. */
  pushDeviceId?: string | null;
}

export interface SyncAnswer {
  seq: number;
  changes: RemoteRecord[];
  more: boolean;
  members: ShareMember[];
}

const HEX32 = /^[0-9a-f]{32}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';

const isMember = (v: unknown): v is ShareMember =>
  isObject(v) && isText(v.id) && isText(v.name) && (v.role === 'owner' || v.role === 'member');
const isCreated = (v: unknown): v is Created =>
  isObject(v) && isText(v.shareId) && HEX32.test(v.shareId) && isText(v.memberId) && HEX32.test(v.memberId) && isText(v.token) && TOKEN.test(v.token);
const isJoined = (v: unknown): v is Joined => isCreated(v) && isText((v as Joined).petName) && isText((v as Joined).species) && isText((v as Joined).ownerName);
const isInvite = (v: unknown): v is Invite => isObject(v) && isText(v.code) && isText(v.expiresAt);
const isInfo = (v: unknown): v is ShareInfo =>
  isObject(v) && isText(v.shareId) && isText(v.petName) && isText(v.species) && Number.isSafeInteger(v.seq) && Array.isArray(v.members) && v.members.every(isMember);
const isRecord = (v: unknown): v is RemoteRecord =>
  isObject(v) && isText(v.table) && isText(v.id) && (v.row === null || isObject(v.row)) && isText(v.by) && isText(v.createdBy) && Number.isSafeInteger(v.seq);
const isAnswer = (v: unknown): v is SyncAnswer =>
  isObject(v) && Number.isSafeInteger(v.seq) && typeof v.more === 'boolean' && Array.isArray(v.changes) && v.changes.every(isRecord) &&
  Array.isArray(v.members) && v.members.every(isMember);

async function call(path: string, init: RequestInit & { token?: string; json?: unknown } = {}): Promise<unknown> {
  const { token, json, ...rest } = init;
  const headers: Record<string, string> = {};
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SHARE_CALL_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${PUSH_SERVER_URL}${path}`, {
      ...rest,
      headers,
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
      cache: 'no-store',
      signal: abort.signal,
    });
  } catch {
    throw new ShareApiError("Couldn't reach the RepTender server. Check the internet connection and try again.");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ShareApiError(`The RepTender server answered with an error (${res.status}). Please try again later.`, res.status);
  if (res.status === 204) return undefined;
  return res.json().catch(() => undefined);
}

function checked<T>(value: unknown, guard: (v: unknown) => v is T): T {
  if (!guard(value)) throw new ShareApiError("The RepTender server sent an answer this app doesn't understand.");
  return value;
}

export async function createShare(input: { name: string; petName: string; species: string; pushDeviceId?: string }): Promise<Created> {
  return checked(await call('/api/shares', { method: 'POST', json: input }), isCreated);
}

export async function createInvite(shareId: string, token: string): Promise<Invite> {
  return checked(await call(`/api/shares/${shareId}/invite`, { method: 'POST', token }), isInvite);
}

export async function joinShare(input: { code: string; name: string; pushDeviceId?: string }): Promise<Joined> {
  return checked(await call('/api/join', { method: 'POST', json: input }), isJoined);
}

export async function getShareInfo(shareId: string, token: string): Promise<ShareInfo> {
  return checked(await call(`/api/shares/${shareId}`, { token }), isInfo);
}

export async function syncShareApi(shareId: string, token: string, body: SyncRequest): Promise<SyncAnswer> {
  return checked(await call(`/api/shares/${shareId}/sync`, { method: 'POST', token, json: body }), isAnswer);
}

/** This phone leaves (for the owner: stops sharing for everyone). */
export async function leaveShare(shareId: string, token: string): Promise<void> {
  await call(`/api/shares/${shareId}/members/me`, { method: 'DELETE', token });
}

/** The owner stops sharing for everyone. */
export async function stopShare(shareId: string, token: string): Promise<void> {
  await call(`/api/shares/${shareId}`, { method: 'DELETE', token });
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/lib/shareApi.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 527 tests (92 files), server 72 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/lib/shareApi.test.ts src/lib/shareApi.ts src/test/shareServer.ts
git commit -m "feat: share API client" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 5: Shared rows and notification texts (pure)

Spec §2.2 and §2.5. Pure functions: which tables are shared, the "shared form" of a row (photo links stripped), canonical JSON (sorted keys, so the same row always compares equal), putting this phone's own photo fields back on a row from the server, and the notification texts. More than 3 new entries in one round become one summary notice.

**Files:**
- Create: `src/domain/shareRows.ts`
- Test (create): `src/domain/shareRows.test.ts`

**Interfaces:**
- Produces (`src/domain/shareRows.ts`): `SHARED_TABLES` (pets, feedings, regurgitations, sheds, poops, measurements, habitatReadings, notes, vetVisits, careTasks, careCompletions), `SharedTable`, `isSharedTable`, `ENTRY_TABLES` (the ones that notify), `isShareableId(id)` (`/^[A-Za-z0-9_-]{1,64}$/`), `MAX_ROW_BYTES = 16384`, `MAX_NOTICE_TITLE = 80`, `MAX_NOTICE_BODY = 160`, `Row`, `rowKey(table, id) → 'table|id'`, `canonicalJson(v)`, `byteLength(text)`, `sharedForm(table, row)`, `sharedJson(table, row)`, `withLocalFields(table, remote, local?)`, `clip(text, max)`, `ShareNotice`, `NoticeContext { who, petName, units, taskName(id) }`, `entryNotice(table, row, ctx)`, `buildNotices(entries, ctx)`.

- [ ] **Step 1: Write the failing tests**



**Create `src/domain/shareRows.test.ts`:**

```ts
import { describe, expect, it } from 'vitest';
import {
  buildNotices, canonicalJson, clip, entryNotice, isShareableId, isSharedTable, rowKey, sharedForm, sharedJson, withLocalFields,
  type NoticeContext,
} from './shareRows';

const ts = '2026-12-12T18:00:00.000Z';
const ctx: NoticeContext = { who: 'Alex', petName: 'Noodle', units: { temp: 'F', weight: 'g', length: 'in' }, taskName: (id) => (id === 't1' ? 'Spot clean' : undefined) };

describe('rows', () => {
  it('knows the shared tables and the ids the server accepts', () => {
    expect(isSharedTable('feedings')).toBe(true);
    expect(isSharedTable('photos')).toBe(false);
    expect(isSharedTable('settings')).toBe(false);
    expect(isShareableId('0b6f1c0e-6a39-4bb2-9d0f-0f0b8a7f6f1e')).toBe(true);
    expect(isShareableId('old id')).toBe(false);
    expect(isShareableId('x'.repeat(65))).toBe(false);
    expect(rowKey('poops', 'p1')).toBe('poops|p1');
  });

  it('makes the same JSON for the same row whatever the key order, leaving undefined out', () => {
    expect(canonicalJson({ b: 1, a: { d: [{ y: 1, x: 2 }], c: undefined } })).toBe('{"a":{"d":[{"x":2,"y":1}]},"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it('leaves out the pet photo, links to other pets and vet visit photos', () => {
    const pet = { id: 'p', name: 'Noodle', photoId: 'ph1', sire: { name: 'Big Red', petId: 'p9' }, dam: { petId: 'p8' }, habitatTargets: {} };
    expect(sharedForm('pets', pet)).toEqual({ id: 'p', name: 'Noodle', sire: { name: 'Big Red' }, habitatTargets: {} });
    expect(sharedForm('vetVisits', { id: 'v', photoIds: ['a'], clinic: 'Exotic Vets' })).toEqual({ id: 'v', clinic: 'Exotic Vets' });
    const poop = { id: 'x', kind: 'normal' };
    expect(sharedForm('poops', poop)).toBe(poop);
    expect(sharedJson('pets', { ...pet, photoId: 'other', updatedAt: ts })).toBe(sharedJson('pets', { updatedAt: ts, ...pet }));
  });

  it('puts this phone’s own photo and parent links back on a row from another phone', () => {
    const local = { id: 'p', name: 'Noodle', photoId: 'mine', sire: { name: 'Old', petId: 'p9' }, dam: { petId: 'p8' } };
    const remote = { id: 'p', name: 'Noodle II', photoId: 'theirs', sire: { name: 'Big Red', petId: 'their-pet' } };
    expect(withLocalFields('pets', remote, local)).toEqual({ id: 'p', name: 'Noodle II', photoId: 'mine', sire: { name: 'Big Red', petId: 'p9' }, dam: { petId: 'p8' } });
    expect(withLocalFields('pets', remote, undefined)).toEqual({ id: 'p', name: 'Noodle II', sire: { name: 'Big Red' } });
    expect(withLocalFields('vetVisits', { id: 'v', photoIds: ['theirs'] }, { id: 'v', photoIds: ['mine'] })).toEqual({ id: 'v', photoIds: ['mine'] });
    expect(withLocalFields('vetVisits', { id: 'v' }, undefined)).toEqual({ id: 'v', photoIds: [] });
    // Merging and stripping again gives the remote's shared form: nothing to send back.
    expect(sharedJson('pets', withLocalFields('pets', remote, local))).toBe(sharedJson('pets', remote));
  });
});

describe('notices', () => {
  it('describes each kind of new entry', () => {
    const n = (table: Parameters<typeof entryNotice>[0], row: Record<string, unknown>) => entryNotice(table, row, ctx);
    expect(n('feedings', { quantity: 1, foodItem: 'Pinky mouse', outcome: 'ate' })).toEqual({ title: 'Alex fed Noodle', body: '1 Pinky mouse · Ate it' });
    expect(n('feedings', { quantity: 2, foodItem: 'Crickets', outcome: 'refused' })).toEqual({ title: 'Alex offered Noodle food', body: '2 Crickets · Refused' });
    expect(n('regurgitations', { feedingId: 'f' })).toEqual({ title: 'Alex logged a regurgitation for Noodle', body: '' });
    expect(n('poops', { kind: 'runny' })).toEqual({ title: 'Alex logged a poop for Noodle', body: 'Runny' });
    expect(n('sheds', { quality: 'complete' })).toEqual({ title: 'Alex logged a shed for Noodle', body: 'Complete' });
    expect(n('measurements', { weightG: 42, lengthMm: 254 })).toEqual({ title: 'Alex weighed Noodle', body: '42 g · 10 in' });
    expect(n('measurements', { lengthMm: 254 })).toEqual({ title: 'Alex measured Noodle', body: '10 in' });
    expect(n('habitatReadings', { warmC: 31, humidityPct: 55 })).toEqual({ title: 'Alex logged a habitat reading for Noodle', body: 'Warm 88°F · 55%' });
    expect(n('notes', { text: 'Ate slowly' })).toEqual({ title: 'Alex added a note for Noodle', body: 'Ate slowly' });
    expect(n('vetVisits', { clinic: 'Exotic Vets' })).toEqual({ title: 'Alex logged a vet visit for Noodle', body: 'Exotic Vets' });
    expect(n('careCompletions', { taskId: 't1' })).toEqual({ title: 'Alex did Spot clean for Noodle', body: '' });
    expect(n('careCompletions', { taskId: 'gone' })).toEqual({ title: 'Alex ticked off a care task for Noodle', body: '' });
    expect(n('pets', { name: 'Noodle' })).toBeUndefined();
    expect(n('careTasks', { name: 'Mist' })).toBeUndefined();
  });

  it('sends one each up to 3, else one summary', () => {
    const poop = { table: 'poops' as const, row: { kind: 'normal' } };
    expect(buildNotices([poop, poop, poop], ctx)).toHaveLength(3);
    expect(buildNotices([poop, poop, poop, poop, { table: 'careTasks', row: {} }], ctx)).toEqual([{ title: 'Alex logged 4 things for Noodle', body: '' }]);
    expect(buildNotices([{ table: 'pets', row: {} }], ctx)).toEqual([]);
  });

  it('cuts long texts to the server limits without splitting an emoji', () => {
    expect(clip('abcdef', 6)).toBe('abcdef');
    expect(clip('abcdefg', 6)).toBe('abcde…');
    expect(clip('abcd🐍xyz', 6)).toBe('abcd…'); // the snake's two halves stay together
    const long = entryNotice('notes', { text: 'x'.repeat(500) }, { ...ctx, petName: 'N'.repeat(100) })!;
    expect(long.title.length).toBeLessThanOrEqual(80);
    expect(long.body.length).toBeLessThanOrEqual(160);
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/domain/shareRows.test.ts`
Expected: FAIL. Cannot import `./shareRows`.

- [ ] **Step 3: Implement**



**Create `src/domain/shareRows.ts`:**

```ts
import type { Feeding, HabitatReading, Measurement, Note, Poop, Regurgitation, Shed, VetVisit } from './types';
import { formatHumidity, formatLength, formatTemp, formatWeight, type Units } from './units';
import { poopKindLabel } from './poop';
import { shedQualityLabel } from './sheds';

/** The tables whose rows of a shared pet are kept equal on every member phone (Plan 6 spec §2.2). */
export const SHARED_TABLES = [
  'pets', 'feedings', 'regurgitations', 'sheds', 'poops', 'measurements', 'habitatReadings', 'notes', 'vetVisits',
  'careTasks', 'careCompletions',
] as const;

export type SharedTable = (typeof SHARED_TABLES)[number];

export const isSharedTable = (v: unknown): v is SharedTable => typeof v === 'string' && (SHARED_TABLES as readonly string[]).includes(v);

/** Log entries: a new one from another phone sends a notification (spec §2.1). Pets and care tasks don't. */
export const ENTRY_TABLES: readonly SharedTable[] = [
  'feedings', 'regurgitations', 'poops', 'sheds', 'measurements', 'habitatReadings', 'notes', 'vetVisits', 'careCompletions',
];

/** Record ids the server accepts. A row with any other id (from an odd old backup) is never shared. */
export const isShareableId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);

/** The server's limit for one row's JSON. A bigger row stays on this phone. */
export const MAX_ROW_BYTES = 16 * 1024;

/** Limits of a notification the server passes on. */
export const MAX_NOTICE_TITLE = 80;
export const MAX_NOTICE_BODY = 160;

export type Row = Record<string, unknown>;

/** "<table>|<id>": one shared row (the sync base key adds the share id in front). */
export const rowKey = (table: SharedTable, id: string): string => `${table}|${id}`;

const isObject = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (!isObject(v)) return v;
  const out: Row = {};
  for (const key of Object.keys(v).sort()) if (v[key] !== undefined) out[key] = sortKeys(v[key]);
  return out;
}

/** JSON with object keys sorted at every level and undefined fields left out, so equal rows always give equal text. */
export const canonicalJson = (v: unknown): string => JSON.stringify(sortKeys(v));

/** The UTF-8 size of a text. */
export const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** The row as the other phones see it: without this phone's photos and its links to its other pets (spec §2.2). */
export function sharedForm(table: SharedTable, row: Row): Row {
  if (table === 'vetVisits') {
    const { photoIds: _photos, ...rest } = row;
    return rest;
  }
  if (table !== 'pets') return row;
  const { photoId: _photo, ...rest } = row;
  for (const parent of ['sire', 'dam'] as const) {
    const ref = rest[parent];
    if (!isObject(ref)) continue;
    const { petId: _link, ...kept } = ref;
    if (Object.values(kept).some((v) => v !== undefined && v !== null)) rest[parent] = kept;
    else delete rest[parent];
  }
  return rest;
}

/** sharedForm as canonical JSON: what the sync compares and stores as the base. */
export const sharedJson = (table: SharedTable, row: Row): string => canonicalJson(sharedForm(table, row));

/**
 * A row from another phone with this phone's own local-only fields put back (spec §2.2 "Receiving merges"). Photo
 * fields in the remote row are ignored: they would point at the other phone's photos.
 */
export function withLocalFields(table: SharedTable, remote: Row, local: Row | undefined): Row {
  if (table === 'vetVisits') return { ...remote, photoIds: Array.isArray(local?.photoIds) ? local.photoIds : [] };
  if (table !== 'pets') return remote;
  const out: Row = { ...remote };
  delete out.photoId;
  if (typeof local?.photoId === 'string') out.photoId = local.photoId;
  for (const parent of ['sire', 'dam'] as const) {
    const ref = isObject(remote[parent]) ? { ...remote[parent] } : undefined;
    if (ref) delete ref.petId;
    const localRef = local?.[parent];
    const link = isObject(localRef) && typeof localRef.petId === 'string' ? localRef.petId : undefined;
    if (link) out[parent] = { ...ref, petId: link };
    else if (ref) out[parent] = ref;
    else delete out[parent];
  }
  return out;
}

/** Cuts a text to `max` UTF-16 units (the server's measure) with "…", never splitting an emoji. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = text.slice(0, max - 1);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut}…`;
}

export interface ShareNotice {
  title: string;
  body: string;
}

export interface NoticeContext {
  /** This phone's name in the share, e.g. "Alex". */
  who: string;
  petName: string;
  /** This phone's display units. */
  units: Units;
  /** A care task's name, for "Alex did Spot clean for Noodle". */
  taskName: (taskId: string) => string | undefined;
}

const notice = (title: string, body = ''): ShareNotice => ({ title: clip(title, MAX_NOTICE_TITLE), body: clip(body, MAX_NOTICE_BODY) });

/** The notification for one new log entry, e.g. "Alex fed Noodle" / "1 Pinky mouse · Ate it". Undefined for pets and care tasks. */
export function entryNotice(table: SharedTable, row: Row, ctx: NoticeContext): ShareNotice | undefined {
  const { who, petName: pet, units } = ctx;
  switch (table) {
    case 'feedings': {
      const f = row as unknown as Feeding;
      const food = `${f.quantity} ${f.foodItem}`;
      return f.outcome === 'refused' ? notice(`${who} offered ${pet} food`, `${food} · Refused`) : notice(`${who} fed ${pet}`, `${food} · Ate it`);
    }
    case 'regurgitations':
      return notice(`${who} logged a regurgitation for ${pet}`, (row as unknown as Regurgitation).notes ?? '');
    case 'poops':
      return notice(`${who} logged a poop for ${pet}`, poopKindLabel((row as unknown as Poop).kind));
    case 'sheds':
      return notice(`${who} logged a shed for ${pet}`, shedQualityLabel((row as unknown as Shed).quality));
    case 'measurements': {
      const m = row as unknown as Measurement;
      const parts = [m.weightG !== undefined && formatWeight(m.weightG, units.weight), m.lengthMm !== undefined && formatLength(m.lengthMm, units.length)];
      return notice(m.weightG !== undefined ? `${who} weighed ${pet}` : `${who} measured ${pet}`, parts.filter(Boolean).join(' · '));
    }
    case 'habitatReadings': {
      const r = row as unknown as HabitatReading;
      const parts = [
        r.warmC !== undefined && `Warm ${formatTemp(r.warmC, units.temp)}`,
        r.coolC !== undefined && `Cool ${formatTemp(r.coolC, units.temp)}`,
        r.humidityPct !== undefined && formatHumidity(r.humidityPct),
      ];
      return notice(`${who} logged a habitat reading for ${pet}`, parts.filter(Boolean).join(' · '));
    }
    case 'notes':
      return notice(`${who} added a note for ${pet}`, (row as unknown as Note).text);
    case 'vetVisits': {
      const v = row as unknown as VetVisit;
      return notice(`${who} logged a vet visit for ${pet}`, v.reason ?? v.clinic ?? '');
    }
    case 'careCompletions': {
      const name = ctx.taskName(String(row.taskId));
      return notice(name ? `${who} did ${name} for ${pet}` : `${who} ticked off a care task for ${pet}`);
    }
    default:
      return undefined;
  }
}

/** The notifications for one sync's new entries: one each, or one summary when there are more than 3 (spec §2.1). */
export function buildNotices(entries: { table: SharedTable; row: Row }[], ctx: NoticeContext): ShareNotice[] {
  const list = entries.map((e) => entryNotice(e.table, e.row, ctx)).filter((n): n is ShareNotice => n !== undefined);
  if (list.length > 3) return [notice(`${ctx.who} logged ${list.length} things for ${ctx.petName}`)];
  return list;
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/domain/shareRows.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 534 tests (93 files), server 72 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/domain/shareRows.test.ts src/domain/shareRows.ts
git commit -m "feat: shared form of rows and notification texts" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 6: Sync engine

Spec §2.4. `src/db/shares.ts` reads the pet's shared rows, computes the changes against `syncBase`, and applies records from the server in one transaction. `syncEngine.ts` runs one round per share (one at a time for the whole app, through `exclusive()`):

1. One read transaction: the pet, its shared rows, the bases, the settings.
2. Pet gone from this phone (deleted without leaving) → leave on the server, forget the share, never send deletes (`'left'`).
3. Changes since the base; notices for **new** log entries only: not edits, not the pet, not care tasks, and not a row whose key already has a base (a row that comes back after a synced delete is Plan 5's Undo, not a new log).
4. Send every batch but the last, then send the last and read the whole answer (following `more`).
5. Apply the answer in one transaction. A row that changed on the phone since step 1 is skipped (it goes out next round). Invalid rows, rows of another pet and deletes of the pet itself are skipped.

A `404` means the share was stopped: the phone keeps its copy and marks the share stopped (`'stopped'`) so the profile can say so once. Other errors are saved on the share for the Share screen (`'failed'`). The fake server gets a `hooks.beforeSyncAnswer` hook so a test can change a row "during" a round.

**Files:**
- Create: `src/db/shares.ts`
- Create: `src/features/share/syncEngine.ts`
- Test (create): `src/features/share/syncEngine.test.ts`
- Test (modify): `src/test/shareServer.ts`

**Interfaces:**
- Consumes: Tasks 3–5; in the tests, Plan 5's `deletePoop(id) → Promise<Restore>` (calling the Restore is the Undo).
- Produces (`src/db/shares.ts`): `LocalRow {table, id, row, json}`, `Change`, `IncomingRecord`, `shareTables()`, `baseKey(shareId, key)`, `listShares()` (active only), `activeShareFor(petId)`, `stoppedShareFor(petId)`, `readSharedRows(petId) → Map<key, LocalRow>`, `readBases(shareId)`, `localChanges(local, bases)`, `pendingSignature() → Promise<string | null>` (null when nothing is shared; changes whenever something unsent changes), `applyRecords(shareId, records, snapshot | null, { lastSeq, members }) → Promise<boolean>`, `removeShareLocal(shareId)`, `markStopped(shareId, stoppedBy?)`, `recordSyncError(shareId, message)`.
- Produces (`src/features/share/syncEngine.ts`): `MAX_BATCH_CHANGES = 500`, `MAX_BATCH_BYTES = 1_500_000`, `RoundResult = 'synced' | 'stopped' | 'left' | 'gone' | 'failed'`, `exclusive(fn)`, `batches(changes)`, `pushDeviceForShares() → Promise<string | null>`, `Pulled {records, seq, members}`, `pull(shareId, token, request)`, `leaveOnServer(share)` (owner → stop, member → leave; 404 counts as done), `syncShare(shareId) → Promise<RoundResult>`, `syncAllShares()`, `stopOrLeave(share)`.

- [ ] **Step 1: Write the failing tests**



**Create `src/features/share/syncEngine.test.ts`:**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { db, resetDb } from '../../db/db';
import { createPet, deletePet, updatePet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { deletePoop, logPoop } from '../../db/poops';
import { addNote, updateNote } from '../../db/notes';
import { createVetVisit } from '../../db/vetVisits';
import { completeCareTask, createCareTask } from '../../db/care';
import { savePhoto } from '../../db/photos';
import { updateSettings } from '../../db/settings';
import { pendingSignature } from '../../db/shares';
import type { Pet } from '../../domain/types';
import { createShare } from '../../lib/shareApi';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { batches, MAX_BATCH_CHANGES, syncAllShares, syncShare } from './syncEngine';

const ts = '2026-12-12T18:00:00.000Z';
const DEVICE = '0123456789abcdef0123456789abcdef';

let server: ShareServer;
let noodle: Pet;

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob); // fake-indexeddb only keeps real Blobs
  await resetDb();
  server = mockShareServer();
  noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const photo = () => savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 1, height: 1 });

/** This phone starts sharing Noodle as "Dad" (what Start sharing stores). */
async function shareAsOwner(petId = noodle.id) {
  const created = await createShare({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
  await db.shares.add({
    id: created.shareId, petId, memberId: created.memberId, token: created.token, role: 'owner', myName: 'Dad', lastSeq: 0,
    members: [{ id: created.memberId, name: 'Dad', role: 'owner' }], names: { [created.memberId]: 'Dad' },
  });
  return created;
}

const lastSync = () => server.routeCalls('sync').at(-1)!.body as { since: number; changes: { table: string; id: string; row: unknown }[]; notices?: unknown[]; pushDeviceId?: unknown };

describe('sending', () => {
  it('uploads the pet and its history once, without photos', async () => {
    const pet = await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3, photoId: await photo(), sire: { name: 'Big Red', petId: noodle.id } });
    const meal = await logFeeding({ petId: pet.id, at: ts, foodItem: 'Crickets', quantity: 8, outcome: 'ate' });
    const visit = await createVetVisit({ petId: pet.id, date: '2026-12-01', clinic: 'Exotic Vets', photoIds: [await photo()] });
    const task = await createCareTask({ petId: pet.id, name: 'Mist', intervalDays: 2 });
    await completeCareTask(task.id, ts);
    await logPoop({ petId: noodle.id, at: ts, kind: 'normal' }); // another pet: not shared
    const { shareId } = await shareAsOwner(pet.id);

    expect(await syncShare(shareId)).toBe('synced');
    expect(lastSync().changes.map((c) => c.table)).toEqual(['pets', 'feedings', 'vetVisits', 'careTasks', 'careCompletions']);
    expect(server.row(shareId, 'pets', pet.id)).toMatchObject({ name: 'Ziggy', sire: { name: 'Big Red' } });
    expect(server.row(shareId, 'pets', pet.id)).not.toHaveProperty('photoId');
    expect((server.row(shareId, 'pets', pet.id) as { sire: object }).sire).not.toHaveProperty('petId');
    expect(server.row(shareId, 'vetVisits', visit.id)).not.toHaveProperty('photoIds');
    expect(server.row(shareId, 'feedings', meal.id)).toMatchObject({ foodItem: 'Crickets' });
    expect(await db.syncBase.count()).toBe(5);
    expect(await db.shares.get(shareId)).toMatchObject({ lastSeq: 5, syncedAt: expect.any(String) });
    expect(await pendingSignature()).toBe('');

    expect(await syncShare(shareId)).toBe('synced');
    expect(lastSync()).toMatchObject({ since: 5, changes: [] }); // nothing new to send
  });

  it('sends edits and deletes, and a tombstone for a deleted row', async () => {
    const note = await addNote({ petId: noodle.id, at: ts, text: 'Shed soon' });
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    expect(await pendingSignature()).toBe('');
    await updateNote(note.id, { text: 'Shed done' });
    expect(await pendingSignature()).toMatch(new RegExp(`^${shareId}\\|notes\\|${note.id}\\|`));
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'notes', id: note.id, row: expect.objectContaining({ text: 'Shed done' }) }]);
    await db.notes.delete(note.id);
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'notes', id: note.id, row: null }]);
    expect(server.row(shareId, 'notes', note.id)).toBeNull();
    expect(await db.syncBase.get(`${shareId}|notes|${note.id}`)).toMatchObject({ json: null });
  });

  it('notifies about new entries only, one each up to 3, with this phone’s device when notifications are on', async () => {
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    expect(lastSync().pushDeviceId).toBeNull();
    expect(lastSync()).not.toHaveProperty('notices'); // the pet itself is no news
    await updateSettings({ pushEnabled: true, pushDeviceId: DEVICE });
    await logFeeding({ petId: noodle.id, at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
    await updatePet(noodle.id, { morph: 'Amel' }); // an edit: no notice
    await syncShare(shareId);
    expect(lastSync()).toMatchObject({ pushDeviceId: DEVICE, notices: [{ title: 'Dad fed Noodle', body: '1 Pinky mouse · Ate it' }] });
    for (let i = 0; i < 4; i++) await logPoop({ petId: noodle.id, at: ts, kind: 'normal' });
    await syncShare(shareId);
    expect(lastSync().notices).toEqual([{ title: 'Dad logged 4 things for Noodle', body: '' }]);
    await syncShare(shareId);
    expect(lastSync()).not.toHaveProperty('notices');
  });

  it('an Undo after a synced delete sends the entry again, without a notification', async () => {
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    const poop = await logPoop({ petId: noodle.id, at: ts, kind: 'normal' });
    await syncShare(shareId);
    expect(lastSync().notices).toEqual([{ title: 'Dad logged a poop for Noodle', body: 'Normal' }]);
    const undo = await deletePoop(poop.id);
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'poops', id: poop.id, row: null }]);
    await undo(); // Plan 5's Undo puts the same row back
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'poops', id: poop.id, row: expect.objectContaining({ kind: 'normal' }) }]);
    expect(lastSync()).not.toHaveProperty('notices'); // a restore, not a new log
    expect(server.row(shareId, 'poops', poop.id)).toMatchObject({ id: poop.id });
  });

  it('never sends rows the server would refuse', async () => {
    await db.notes.add({ id: 'old id from a backup', petId: noodle.id, at: ts, text: 'x', createdAt: ts, updatedAt: ts });
    await db.notes.add({ id: 'huge', petId: noodle.id, at: ts, text: 'x'.repeat(20_000), createdAt: ts, updatedAt: ts });
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    expect(lastSync().changes.map((c) => c.id)).toEqual([noodle.id]);
  });

  it('splits more than 500 changes over several requests and applies the last answer', async () => {
    await db.poops.bulkAdd(Array.from({ length: MAX_BATCH_CHANGES + 20 }, (_, i) => ({ id: `p${i}`, petId: noodle.id, at: ts, kind: 'normal' as const, createdAt: ts, updatedAt: ts })));
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    const syncs = server.routeCalls('sync').map((c) => (c.body as { changes: unknown[] }).changes.length);
    expect(syncs).toEqual([500, 21]);
    expect(await db.syncBase.count()).toBe(521);
    expect(await db.shares.get(shareId)).toMatchObject({ lastSeq: 521 });
    expect(await pendingSignature()).toBe('');
  });

  it('batches by size too', () => {
    const big = (id: string) => ({ table: 'notes', id, row: { id, text: 'x'.repeat(10_000) } });
    const parts = batches(Array.from({ length: 300 }, (_, i) => big(`n${i}`)));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.flat()).toHaveLength(300);
    expect(batches([])).toEqual([[]]);
  });
});

describe('receiving', () => {
  async function withAlex() {
    const owner = await shareAsOwner();
    await syncShare(owner.shareId);
    const alex = server.addMember(owner.shareId, 'Alex');
    return { ...owner, alex };
  }

  it('writes a new entry from another phone and remembers who logged it', async () => {
    const { shareId, alex } = await withAlex();
    const poop = { id: 'alex-poop', petId: noodle.id, at: ts, kind: 'runny', notes: null, createdAt: ts, updatedAt: ts };
    server.remoteSync(shareId, alex.memberId, [{ table: 'poops', id: poop.id, row: poop }]);
    expect(await syncShare(shareId)).toBe('synced');
    expect(await db.poops.get(poop.id)).toEqual({ id: 'alex-poop', petId: noodle.id, at: ts, kind: 'runny', createdAt: ts, updatedAt: ts });
    expect(await db.syncBase.get(`${shareId}|poops|alex-poop`)).toMatchObject({ createdBy: alex.memberId });
    expect((await db.shares.get(shareId))!.names).toEqual({ [(await db.shares.get(shareId))!.memberId]: 'Dad', [alex.memberId]: 'Alex' });
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([]); // what came in is not sent back
  });

  it('keeps this phone’s pet photo and vet photos, and removes photos of a visit deleted elsewhere', async () => {
    const mine = await photo();
    await updatePet(noodle.id, { photoId: mine });
    const visitPhoto = await photo();
    const visit = await createVetVisit({ petId: noodle.id, date: '2026-12-01', photoIds: [visitPhoto] });
    const { shareId, alex } = await withAlex();
    const remotePet = { ...(server.row(shareId, 'pets', noodle.id) as object), name: 'Noodle the Great', photoId: 'their-photo' };
    server.remoteSync(shareId, alex.memberId, [
      { table: 'pets', id: noodle.id, row: remotePet },
      { table: 'vetVisits', id: visit.id, row: { ...(server.row(shareId, 'vetVisits', visit.id) as object), clinic: 'New Vets' } },
    ]);
    await syncShare(shareId);
    expect(await db.pets.get(noodle.id)).toMatchObject({ name: 'Noodle the Great', photoId: mine });
    expect(await db.vetVisits.get(visit.id)).toMatchObject({ clinic: 'New Vets', photoIds: [visitPhoto] });
    server.remoteSync(shareId, alex.memberId, [{ table: 'vetVisits', id: visit.id, row: null }]);
    await syncShare(shareId);
    expect(await db.vetVisits.get(visit.id)).toBeUndefined();
    expect(await db.photos.get(visitPhoto)).toBeUndefined();
    expect(await db.photos.get(mine)).toBeDefined();
  });

  it('skips invalid rows, rows of other pets and a delete of the pet itself', async () => {
    const ziggy = await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    const ziggyPoop = await logPoop({ petId: ziggy.id, at: ts, kind: 'normal' });
    const { shareId, alex } = await withAlex();
    server.remoteSync(shareId, alex.memberId, [
      { table: 'poops', id: 'bad', row: { id: 'bad', petId: noodle.id, at: 'yesterday', kind: 'normal', createdAt: ts, updatedAt: ts } },
      { table: 'poops', id: 'other-pet', row: { id: 'other-pet', petId: ziggy.id, at: ts, kind: 'normal', createdAt: ts, updatedAt: ts } },
      { table: 'poops', id: ziggyPoop.id, row: null },
      { table: 'pets', id: ziggy.id, row: { ...ziggy, name: 'Hacked' } },
      { table: 'pets', id: noodle.id, row: null },
    ]);
    expect(await syncShare(shareId)).toBe('synced');
    expect(await db.poops.get('bad')).toBeUndefined();
    expect(await db.poops.get('other-pet')).toBeUndefined();
    expect(await db.poops.get(ziggyPoop.id)).toBeDefined();
    expect((await db.pets.get(ziggy.id))!.name).toBe('Ziggy');
    expect(await db.pets.get(noodle.id)).toBeDefined();
  });

  it('accepts care completions only for this pet’s tasks', async () => {
    const own = await createCareTask({ petId: noodle.id, name: 'Mist', intervalDays: 2 });
    const all = await createCareTask({ name: 'Fresh water', intervalDays: 1 });
    const { shareId, alex } = await withAlex();
    const done = (id: string, taskId: string) => ({ table: 'careCompletions', id, row: { id, taskId, at: ts, createdAt: ts, updatedAt: ts } });
    server.remoteSync(shareId, alex.memberId, [done('c1', own.id), done('c2', all.id)]);
    await syncShare(shareId);
    expect(await db.careCompletions.get('c1')).toBeDefined();
    expect(await db.careCompletions.get('c2')).toBeUndefined();
  });

  it('does not overwrite a row that changed on this phone during the round; it is sent next round', async () => {
    const note = await addNote({ petId: noodle.id, at: ts, text: 'mine' });
    const { shareId, alex } = await withAlex();
    server.remoteSync(shareId, alex.memberId, [{ table: 'notes', id: note.id, row: { ...(server.row(shareId, 'notes', note.id) as object), text: 'theirs' } }]);
    server.hooks.beforeSyncAnswer = async () => {
      server.hooks.beforeSyncAnswer = undefined;
      await updateNote(note.id, { text: 'mine, edited meanwhile' });
    };
    await syncShare(shareId);
    expect((await db.notes.get(note.id))!.text).toBe('mine, edited meanwhile');
    await syncShare(shareId);
    expect(lastSync().changes).toEqual([{ table: 'notes', id: note.id, row: expect.objectContaining({ text: 'mine, edited meanwhile' }) }]);
    expect(server.row(shareId, 'notes', note.id)).toMatchObject({ text: 'mine, edited meanwhile' });
  });

  it('follows more: true until it has everything', async () => {
    server = mockShareServer({ pageSize: 2 });
    const { shareId, alex } = await withAlex();
    server.remoteSync(shareId, alex.memberId, ['a', 'b', 'c'].map((id) => ({ table: 'notes', id, row: { id, petId: noodle.id, at: ts, text: id, createdAt: ts, updatedAt: ts } })));
    await syncShare(shareId);
    expect(await db.notes.count()).toBe(3);
    expect(await db.shares.get(shareId)).toMatchObject({ lastSeq: 4 });
  });
});

describe('stopping and failures', () => {
  it('a 404 means the share was stopped: the pet stays, the share is marked for the note', async () => {
    const created = server.createRemoteShare('Dad', 'Noodle');
    const alex = server.addMember(created.shareId, 'Alex');
    await db.shares.add({
      id: created.shareId, petId: noodle.id, memberId: alex.memberId, token: alex.token, role: 'member', myName: 'Alex', lastSeq: 0,
      members: [{ id: created.memberId, name: 'Dad', role: 'owner' }, { id: alex.memberId, name: 'Alex', role: 'member' }], names: {},
    });
    await syncShare(created.shareId);
    expect(await db.syncBase.count()).toBe(1);
    server.shares.delete(created.shareId); // Dad stopped sharing
    expect(await syncShare(created.shareId)).toBe('stopped');
    expect(await db.shares.get(created.shareId)).toMatchObject({ stoppedAt: expect.any(String), stoppedBy: 'Dad' });
    expect(await db.syncBase.count()).toBe(0);
    expect(await db.pets.get(noodle.id)).toBeDefined();
    expect(await pendingSignature()).toBeNull(); // nothing is shared any more
    expect(await syncShare(created.shareId)).toBe('gone');
  });

  it('leaves the share when the pet is gone from this phone, never sending the deletes', async () => {
    await logPoop({ petId: noodle.id, at: ts, kind: 'normal' });
    const { shareId } = await shareAsOwner();
    await syncShare(shareId);
    await deletePet(noodle.id);
    expect(await syncShare(shareId)).toBe('left');
    expect(server.routeCalls('stop')).toHaveLength(1); // the owner leaving stops the share
    expect(server.shares.has(shareId)).toBe(false);
    expect(await db.shares.count()).toBe(0);
  });

  it('keeps everything when offline, records why, and catches up later', async () => {
    const { shareId } = await shareAsOwner();
    server.fail.sync = 0;
    expect(await syncShare(shareId)).toBe('failed');
    expect(await db.shares.get(shareId)).toMatchObject({ lastSeq: 0, error: expect.stringContaining("Couldn't reach") });
    server.fail.sync = undefined;
    expect(await syncShare(shareId)).toBe('synced');
    expect((await db.shares.get(shareId))!.error).toBeUndefined();
  });

  it('runs one round at a time, and joins waiting calls', async () => {
    const { shareId } = await shareAsOwner();
    let running = 0;
    let most = 0;
    server.hooks.beforeSyncAnswer = async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
    };
    await Promise.all([syncAllShares(), syncAllShares(), syncAllShares(), syncShare(shareId)]);
    expect(most).toBe(1);
    expect(server.routeCalls('sync').length).toBeLessThanOrEqual(3);
  });
});
```

**In `src/test/shareServer.ts`, replace:**

```ts
  const fail: Record<string, number | undefined> = {};
  let n = 0;
```

**with:**

```ts
  const fail: Record<string, number | undefined> = {};
  /** `hooks.beforeSyncAnswer` runs after a sync's changes are stored and before the answer is made (a change on the phone meanwhile). */
  const hooks: { beforeSyncAnswer?: () => Promise<void> } = {};
  let n = 0;
```

**In `src/test/shareServer.ts`, replace:**

```ts
      }
      return json(200, answer(share, Number(body!.since)));
```

**with:**

```ts
      }
      await hooks.beforeSyncAnswer?.();
      return json(200, answer(share, Number(body!.since)));
```

**In `src/test/shareServer.ts`, replace:**

```ts
    fail,
    fetchMock,
```

**with:**

```ts
    fail,
    hooks,
    fetchMock,
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/features/share/syncEngine.test.ts`
Expected: FAIL. Cannot import `./syncEngine` (and `../../db/shares`).

- [ ] **Step 3: Implement**



**Create `src/db/shares.ts`:**

```ts
import type { Share, ShareMember, SyncBase } from '../domain/types';
import {
  byteLength, canonicalJson, isShareableId, isSharedTable, MAX_ROW_BYTES, rowKey, sharedJson, withLocalFields, type Row, type SharedTable,
} from '../domain/shareRows';
import { validRow } from './backupSchema';
import { db } from './db';
import { nowIso } from './ids';

/** A shared row as it is on this phone: `json` is its shared form (spec §2.2) as canonical JSON. */
export interface LocalRow {
  table: SharedTable;
  id: string;
  row: Row;
  json: string;
}

/** A change to send: the row's shared form, or null for a deleted row. */
export interface Change {
  table: SharedTable;
  id: string;
  row: Row | null;
}

/** A record from the server (same shape as RemoteRecord in src/lib/shareApi.ts). */
export interface IncomingRecord {
  table: string;
  id: string;
  row: Row | null;
  createdBy: string;
}

/** The tables a share's rows live in, plus photos (a removed vet visit takes its photos) and the share bookkeeping. */
export const shareTables = () => [
  db.pets, db.feedings, db.regurgitations, db.sheds, db.poops, db.measurements, db.habitatReadings, db.notes, db.vetVisits,
  db.careTasks, db.careCompletions, db.photos, db.shares, db.syncBase,
];

/** The tables with a petId column (all shared tables except pets and careCompletions). */
const PET_TABLES = ['feedings', 'regurgitations', 'sheds', 'poops', 'measurements', 'habitatReadings', 'notes', 'vetVisits', 'careTasks'] as const;

export const baseKey = (shareId: string, key: string): string => `${shareId}|${key}`;

const isActive = (s: Share) => !s.stoppedAt;

/** This phone's shares that are still on (not stopped by another phone). */
export async function listShares(): Promise<Share[]> {
  return (await db.shares.toArray()).filter(isActive);
}

/** The pet's share while it is shared. */
export async function activeShareFor(petId: string): Promise<Share | undefined> {
  return (await db.shares.where('petId').equals(petId).toArray()).find(isActive);
}

/** A share of the pet that another phone stopped, whose note the profile still shows. */
export async function stoppedShareFor(petId: string): Promise<Share | undefined> {
  return (await db.shares.where('petId').equals(petId).toArray()).find((s) => !isActive(s));
}

/** The pet's rows on this phone in their shared form, parents before children (the order they are sent in). */
export async function readSharedRows(petId: string): Promise<Map<string, LocalRow>> {
  const out = new Map<string, LocalRow>();
  const add = (table: SharedTable, rows: Row[]) => {
    for (const row of rows) {
      if (!isShareableId(row.id)) continue; // an id the server would refuse (odd old backup): stays on this phone
      const json = sharedJson(table, row);
      if (byteLength(json) > MAX_ROW_BYTES) continue; // too big for the server: stays on this phone
      out.set(rowKey(table, row.id), { table, id: row.id, row, json });
    }
  };
  const pet = await db.pets.get(petId);
  if (pet) add('pets', [pet as unknown as Row]);
  for (const table of PET_TABLES) add(table, (await db.table(table).where('petId').equals(petId).toArray()) as Row[]);
  const taskIds = (await db.careTasks.where('petId').equals(petId).primaryKeys()) as string[];
  if (taskIds.length > 0) add('careCompletions', (await db.careCompletions.where('taskId').anyOf(taskIds).toArray()) as unknown as Row[]);
  return out;
}

/** The share's sync base by row key ("<table>|<id>"). */
export async function readBases(shareId: string): Promise<Map<string, SyncBase>> {
  const prefix = `${shareId}|`;
  const rows = await db.syncBase.where('shareId').equals(shareId).toArray();
  return new Map(rows.map((b) => [b.key.slice(prefix.length), b]));
}

/** What changed on this phone since the last agreed state (spec §2.4 step 2): new and changed rows, then deleted ones. */
export function localChanges(local: Map<string, LocalRow>, bases: Map<string, SyncBase>): Change[] {
  const out: Change[] = [];
  for (const [key, r] of local) {
    if (bases.get(key)?.json !== r.json) out.push({ table: r.table, id: r.id, row: JSON.parse(r.json) as Row });
  }
  for (const [key, base] of bases) {
    if (base.json === null || local.has(key)) continue;
    const at = key.indexOf('|');
    const table = key.slice(0, at);
    if (isSharedTable(table)) out.push({ table, id: key.slice(at + 1), row: null });
  }
  return out;
}

/** FNV-1a: a short fingerprint of a row's JSON. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * A text that changes whenever a shared row changes on this phone and isn't sent yet ('' when nothing is waiting),
 * or null when this phone shares nothing. ShareSync watches it with useLiveQuery.
 */
export async function pendingSignature(): Promise<string | null> {
  const shares = await listShares();
  if (shares.length === 0) return null;
  const parts: string[] = [];
  for (const share of shares) {
    const changes = localChanges(await readSharedRows(share.petId), await readBases(share.id));
    for (const c of changes) parts.push(`${share.id}|${c.table}|${c.id}|${c.row === null ? '-' : fingerprint(canonicalJson(c.row))}`);
  }
  return parts.sort().join('\n');
}

/** True when this local row clearly belongs to another pet (an id clash): it is never touched. */
async function ownedElsewhere(table: SharedTable, row: Row, petId: string): Promise<boolean> {
  if (table === 'pets') return row.id !== petId;
  if (table === 'careCompletions') {
    const task = await db.careTasks.get(String(row.taskId));
    return task !== undefined && task.petId !== petId;
  }
  return row.petId !== petId;
}

/** True when a row from another phone belongs to the shared pet (spec §2.4 step 5). */
async function belongsTo(table: SharedTable, row: Row, petId: string): Promise<boolean> {
  if (table === 'pets') return row.id === petId;
  if (table === 'careCompletions') return (await db.careTasks.get(String(row.taskId)))?.petId === petId;
  return row.petId === petId;
}

/**
 * Applies records from the server in one transaction (spec §2.4 step 5). With a `snapshot` (row key → shared JSON as
 * read at the start of the round), a row that changed on this phone since then is skipped: it is sent next round.
 * Invalid rows, rows of other pets and deletes of the pet itself are skipped. Returns false when the share is gone.
 */
export async function applyRecords(
  shareId: string,
  records: IncomingRecord[],
  snapshot: Map<string, string> | null,
  after: { lastSeq: number; members: ShareMember[] },
): Promise<boolean> {
  return db.transaction('rw', shareTables(), async () => {
    const share = await db.shares.get(shareId);
    if (!share || !isActive(share)) return false;
    for (const rec of records) {
      if (!isSharedTable(rec.table) || !isShareableId(rec.id)) continue;
      const table = rec.table;
      const key = rowKey(table, rec.id);
      const store = db.table(table);
      const local = (await store.get(rec.id)) as Row | undefined;
      if (snapshot && (local ? sharedJson(table, local) : undefined) !== snapshot.get(key)) continue;
      if (local && (await ownedElsewhere(table, local, share.petId))) continue;
      const base = { key: baseKey(shareId, key), shareId, createdBy: rec.createdBy };
      if (rec.row === null) {
        if (table === 'pets') continue; // a shared pet is only removed by leaving or stopping
        if (local) {
          // A vet visit deleted elsewhere takes this phone's photos of it along (photos are never shared, and kept ones
          // would be orphans). If the other phone then taps Undo, the visit comes back here without them: accepted.
          if (table === 'vetVisits' && Array.isArray(local.photoIds)) await db.photos.bulkDelete(local.photoIds as string[]);
          await store.delete(rec.id);
        }
        await db.syncBase.put({ ...base, json: null });
        continue;
      }
      const row = validRow(table, withLocalFields(table, rec.row, local));
      if (!row || row.id !== rec.id || !(await belongsTo(table, row, share.petId))) continue;
      await store.put(row);
      await db.syncBase.put({ ...base, json: sharedJson(table, row) });
    }
    const names = { ...share.names };
    for (const m of after.members) names[m.id] = m.name;
    await db.shares.update(shareId, { lastSeq: after.lastSeq, members: after.members, names, syncedAt: nowIso(), error: undefined });
    return true;
  });
}

/** Forgets a share on this phone (its base too). The pet stays as a normal pet. */
export async function removeShareLocal(shareId: string): Promise<void> {
  await db.transaction('rw', [db.shares, db.syncBase], async () => {
    await db.syncBase.where('shareId').equals(shareId).delete();
    await db.shares.delete(shareId);
  });
}

/** Another phone stopped sharing (the server answered 404): keep the row for the profile's note, drop the base. */
export async function markStopped(shareId: string, stoppedBy: string | undefined): Promise<void> {
  await db.transaction('rw', [db.shares, db.syncBase], async () => {
    await db.syncBase.where('shareId').equals(shareId).delete();
    if (await db.shares.get(shareId)) await db.shares.update(shareId, { stoppedAt: nowIso(), stoppedBy, error: undefined });
  });
}

/** Keeps why the last sync failed (written only when it changes). */
export async function recordSyncError(shareId: string, message: string): Promise<void> {
  await db.transaction('rw', db.shares, async () => {
    const share = await db.shares.get(shareId);
    if (share && isActive(share) && share.error !== message) await db.shares.update(shareId, { error: message });
  });
}
```

**Create `src/features/share/syncEngine.ts`:**

```ts
import { db } from '../../db/db';
import { getSettings } from '../../db/settings';
import {
  applyRecords, listShares, localChanges, markStopped, readBases, readSharedRows, recordSyncError, removeShareLocal, shareTables,
} from '../../db/shares';
import { buildNotices, canonicalJson, byteLength, ENTRY_TABLES, rowKey, type Row } from '../../domain/shareRows';
import type { Share, ShareMember } from '../../domain/types';
import {
  leaveShare, ShareApiError, stopShare, syncShareApi, type OutgoingChange, type RemoteRecord, type SyncRequest,
} from '../../lib/shareApi';

/** The server takes at most 500 changes and 2 MB per request; batches stay under both. */
export const MAX_BATCH_CHANGES = 500;
export const MAX_BATCH_BYTES = 1_500_000;

export type RoundResult = 'synced' | 'stopped' | 'left' | 'gone' | 'failed';

let chain: Promise<unknown> = Promise.resolve();

/** Runs share work one piece at a time, in call order: sync rounds, Start sharing, Join, Leave (spec §2.4 "one round at a time"). */
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
}

/** Splits the changes into requests the server accepts. Always at least one (possibly empty) batch. */
export function batches(changes: OutgoingChange[]): OutgoingChange[][] {
  const out: OutgoingChange[][] = [[]];
  let bytes = 0;
  for (const change of changes) {
    const size = byteLength(canonicalJson(change)) + 1;
    const current = out[out.length - 1]!;
    if (current.length > 0 && (current.length >= MAX_BATCH_CHANGES || bytes + size > MAX_BATCH_BYTES)) {
      out.push([change]);
      bytes = size;
    } else {
      current.push(change);
      bytes += size;
    }
  }
  return out;
}

/** This phone's push device for the server while notifications are on, else null (spec §2.5). */
export async function pushDeviceForShares(): Promise<string | null> {
  const s = await getSettings();
  return s.pushEnabled && s.pushDeviceId ? s.pushDeviceId : null;
}

export interface Pulled {
  records: RemoteRecord[];
  seq: number;
  members: ShareMember[];
}

/** One sync request, then the rest of the answer while the server says `more`. */
export async function pull(shareId: string, token: string, request: SyncRequest): Promise<Pulled> {
  let answer = await syncShareApi(shareId, token, request);
  const records = [...answer.changes];
  while (answer.more) {
    answer = await syncShareApi(shareId, token, { since: answer.seq, changes: [] });
    records.push(...answer.changes);
  }
  return { records, seq: answer.seq, members: answer.members };
}

/** Leaves the share on the server; for the owner that stops it for everyone. Already gone (404) counts as done. */
export async function leaveOnServer(share: Pick<Share, 'id' | 'token' | 'role'>): Promise<void> {
  try {
    if (share.role === 'owner') await stopShare(share.id, share.token);
    else await leaveShare(share.id, share.token);
  } catch (err) {
    if (err instanceof ShareApiError && err.status === 404) return;
    throw err;
  }
}

const errorText = (err: unknown) => (err instanceof ShareApiError ? err.message : 'Something went wrong. Please try again.');

/** One sync round for a share (spec §2.4). Never rejects. */
async function round(shareId: string): Promise<RoundResult> {
  try {
    const share = await db.shares.get(shareId);
    if (!share || share.stoppedAt) return 'gone';
    // Step 1: one consistent read of the pet's rows and the base.
    const snap = await db.transaction('r', [...shareTables(), db.settings], async () => ({
      pet: await db.pets.get(share.petId),
      local: await readSharedRows(share.petId),
      bases: await readBases(share.id),
      settings: await getSettings(),
    }));
    // Step 3: the pet was deleted here without leaving first. Never send that: leave instead.
    if (!snap.pet) {
      try {
        await leaveOnServer(share);
      } catch (err) {
        await recordSyncError(share.id, errorText(err));
        return 'failed';
      }
      await removeShareLocal(share.id);
      return 'left';
    }
    // Step 2: what changed here, and notifications for new log entries.
    const changes = localChanges(snap.local, snap.bases);
    const tasks = new Map([...snap.local.values()].filter((r) => r.table === 'careTasks').map((r) => [r.id, String(r.row.name)]));
    const fresh = changes.filter((c) => c.row !== null && !snap.bases.has(rowKey(c.table, c.id)) && ENTRY_TABLES.includes(c.table));
    const { settings } = snap;
    const notices = buildNotices(fresh.map((c) => ({ table: c.table, row: c.row as Row })), {
      who: share.myName,
      petName: snap.pet.name,
      units: { temp: settings.tempUnit, weight: settings.weightUnit, length: settings.lengthUnit },
      taskName: (id) => tasks.get(id),
    });
    const pushDeviceId = settings.pushEnabled && settings.pushDeviceId ? settings.pushDeviceId : null;
    // Step 4: send every batch; only the last answer (all records since lastSeq, ours included) is applied.
    const parts = batches(changes);
    for (const [i, batch] of parts.slice(0, -1).entries()) {
      await syncShareApi(share.id, share.token, { since: share.lastSeq, changes: batch, ...(i === 0 && notices.length > 0 ? { notices } : {}), pushDeviceId });
    }
    const pulled = await pull(share.id, share.token, {
      since: share.lastSeq,
      changes: parts[parts.length - 1]!,
      ...(parts.length === 1 && notices.length > 0 ? { notices } : {}),
      pushDeviceId,
    });
    // Step 5: apply, skipping rows that changed here meanwhile.
    const snapshot = new Map([...snap.local].map(([key, r]) => [key, r.json]));
    const applied = await applyRecords(share.id, pulled.records, snapshot, { lastSeq: pulled.seq, members: pulled.members });
    return applied ? 'synced' : 'gone';
  } catch (err) {
    if (err instanceof ShareApiError && err.status === 404) {
      const share = await db.shares.get(shareId);
      if (!share) return 'gone';
      const owner = share.members.find((m) => m.role === 'owner');
      await markStopped(shareId, owner && owner.id !== share.memberId ? owner.name : undefined);
      return 'stopped';
    }
    await recordSyncError(shareId, errorText(err)).catch(() => {});
    return 'failed';
  }
}

/** One round for one share, after any share work already running. */
export const syncShare = (shareId: string): Promise<RoundResult> => exclusive(() => round(shareId));

let waiting: Promise<void> | null = null;

/** One round for every share. Calls made while a run is waiting to start join that run. */
export function syncAllShares(): Promise<void> {
  if (waiting) return waiting;
  const run = exclusive(async () => {
    waiting = null;
    for (const share of await listShares()) await round(share.id);
  });
  waiting = run;
  return run;
}

/** Stop sharing (owner) or leave (member), then forget the share here; the pet stays as a normal pet. */
export const stopOrLeave = (share: Pick<Share, 'id' | 'token' | 'role'>): Promise<void> =>
  exclusive(async () => {
    await leaveOnServer(share);
    await removeShareLocal(share.id);
  });
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/features/share/syncEngine.test.ts`
Expected: PASS (17 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 551 tests (94 files), server 72 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/db/shares.ts src/features/share/syncEngine.test.ts src/features/share/syncEngine.ts src/test/shareServer.ts
git commit -m "feat: sync engine for shared pets" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 7: ShareSync: when the phone syncs

Spec §2.4 "Triggers". A root component like `PushSync`, mounted in `App`: it syncs every share when the app opens, 2 s after the last change to a shared pet (`pendingSignature()` in a live query), when the app comes back to the foreground or the phone goes online, and every 60 s while visible. With no shares it does nothing at all (no network). `shareWorkIdle()` lets tests wait for a round the component started.

**Files:**
- Modify: `src/features/share/syncEngine.ts`
- Create: `src/features/share/ShareSync.tsx`
- Modify: `src/app/App.tsx`
- Test (create): `src/features/share/ShareSync.test.tsx`

**Interfaces:**
- Consumes: `pendingSignature` (Task 6), `syncAllShares`, `exclusive` (Task 6).
- Produces: `src/features/share/ShareSync.tsx` default export `ShareSync({ delayMs = 2000, intervalMs = 60000 })`, `SHARE_SYNC_DELAY_MS`, `SHARE_SYNC_INTERVAL_MS`; `shareWorkIdle(): Promise<void>` in `syncEngine.ts`.

- [ ] **Step 1: Write the failing tests**



**Create `src/features/share/ShareSync.test.tsx`:**

```tsx
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import ShareSync from './ShareSync';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { logPoop } from '../../db/poops';
import type { Pet } from '../../domain/types';
import { createShare } from '../../lib/shareApi';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { shareWorkIdle } from './syncEngine';

const ts = '2026-12-12T18:00:00.000Z';
const pause = (ms = 50) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

let server: ShareServer;
let noodle: Pet;

beforeEach(async () => {
  await resetDb();
  server = mockShareServer();
  noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
});

afterEach(async () => {
  cleanup();
  await shareWorkIdle(); // a round started by the component finishes before the next test resets the database
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function shareAsOwner() {
  const created = await createShare({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
  await db.shares.add({
    id: created.shareId, petId: noodle.id, memberId: created.memberId, token: created.token, role: 'owner', myName: 'Dad', lastSeq: 0,
    members: [{ id: created.memberId, name: 'Dad', role: 'owner' }], names: {},
  });
  return created.shareId;
}

const syncs = () => server.routeCalls('sync');

it('does nothing while no pet is shared', async () => {
  render(<ShareSync delayMs={0} intervalMs={20} />);
  await pause(100);
  expect(server.calls).toEqual([]);
});

it('syncs when the app opens, then sends a burst of changes once, after the delay', async () => {
  const shareId = await shareAsOwner();
  render(<ShareSync delayMs={80} />);
  await vi.waitFor(() => expect(server.row(shareId, 'pets', noodle.id)).toBeDefined());
  await pause(200); // the round after the upload (nothing left to send) is done too
  await shareWorkIdle();
  const before = syncs().length;
  await logFeeding({ petId: noodle.id, at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await logPoop({ petId: noodle.id, at: ts, kind: 'normal' });
  await pause(30);
  expect(syncs()).toHaveLength(before);
  await vi.waitFor(() => expect(syncs().length).toBeGreaterThan(before));
  // One request carries both entries (logging a meal also updates the pet row).
  const sent = (syncs()[before]!.body as { changes: { table: string }[] }).changes.map((c) => c.table).sort();
  expect(sent).toEqual(['feedings', 'pets', 'poops']);
  await vi.waitFor(async () => expect(await db.syncBase.count()).toBe(3));
});

it('fetches other phones’ changes when the app comes back to the foreground or goes online', async () => {
  const shareId = await shareAsOwner();
  const alex = server.addMember(shareId, 'Alex');
  render(<ShareSync delayMs={0} />);
  await vi.waitFor(() => expect(server.row(shareId, 'pets', noodle.id)).toBeDefined());
  await shareWorkIdle();
  const note = (id: string) => ({ table: 'notes', id, row: { id, petId: noodle.id, at: ts, text: id, createdAt: ts, updatedAt: ts } });
  server.remoteSync(shareId, alex.memberId, [note('n1')]);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await vi.waitFor(async () => expect(await db.notes.get('n1')).toBeDefined());
  server.remoteSync(shareId, alex.memberId, [note('n2')]);
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await vi.waitFor(async () => expect(await db.notes.get('n2')).toBeDefined());
});

it('checks every interval while the app is visible', async () => {
  const shareId = await shareAsOwner();
  const alex = server.addMember(shareId, 'Alex');
  render(<ShareSync delayMs={0} intervalMs={60} />);
  await vi.waitFor(() => expect(server.row(shareId, 'pets', noodle.id)).toBeDefined());
  server.remoteSync(shareId, alex.memberId, [{ table: 'poops', id: 'p1', row: { id: 'p1', petId: noodle.id, at: ts, kind: 'normal', createdAt: ts, updatedAt: ts } }]);
  await vi.waitFor(async () => expect(await db.poops.get('p1')).toBeDefined(), { timeout: 2000 });
});

it('stops syncing once another phone stopped sharing', async () => {
  const shareId = await shareAsOwner();
  render(<ShareSync delayMs={0} intervalMs={40} />);
  await vi.waitFor(() => expect(syncs().length).toBeGreaterThanOrEqual(1));
  server.shares.delete(shareId);
  await vi.waitFor(async () => expect((await db.shares.get(shareId))?.stoppedAt).toBeDefined(), { timeout: 2000 });
  await shareWorkIdle();
  const count = syncs().length;
  await pause(200);
  expect(syncs()).toHaveLength(count);
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/features/share/ShareSync.test.tsx`
Expected: FAIL. Cannot import `./ShareSync` (and `shareWorkIdle` is missing).

- [ ] **Step 3: Implement**



**In `src/features/share/syncEngine.ts`, replace:**

```ts
  return run;
}

/** Splits the changes into requests the server accepts. Always at least one (possibly empty) batch. */
```

**with:**

```ts
  return run;
}

/** Resolves once all share work queued so far has finished (tests wait for it before they end). */
export const shareWorkIdle = (): Promise<void> => exclusive(async () => {});

/** Splits the changes into requests the server accepts. Always at least one (possibly empty) batch. */
```

**Create `src/features/share/ShareSync.tsx`:**

```tsx
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { pendingSignature } from '../../db/shares';
import { syncAllShares } from './syncEngine';

/** A sync runs this long after the last change, so a burst of edits makes one round. */
export const SHARE_SYNC_DELAY_MS = 2000;

/** While the app is visible, other phones' changes are fetched this often. */
export const SHARE_SYNC_INTERVAL_MS = 60_000;

/**
 * Keeps shared pets equal on all member phones (Plan 6 spec §2.4). A root-level component like PushSync: renders nothing.
 * It syncs every share when the app opens, 2 s after any change to a shared pet, when the app comes back to the
 * foreground or the phone goes online, and every 60 s while visible. Rounds never overlap (syncEngine). With no shares
 * it does nothing at all.
 */
export default function ShareSync({ delayMs = SHARE_SYNC_DELAY_MS, intervalMs = SHARE_SYNC_INTERVAL_MS }: { delayMs?: number; intervalMs?: number }) {
  const pending = useLiveQuery(() => pendingSignature(), []);
  const [wake, setWake] = useState(0);

  useEffect(() => {
    const wakeUp = () => {
      if (document.visibilityState === 'visible') setWake((n) => n + 1);
    };
    const timer = window.setInterval(wakeUp, intervalMs);
    document.addEventListener('visibilitychange', wakeUp);
    window.addEventListener('online', wakeUp);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', wakeUp);
      window.removeEventListener('online', wakeUp);
    };
  }, [intervalMs]);

  useEffect(() => {
    if (pending === undefined || pending === null) return; // loading, or nothing is shared
    const timer = window.setTimeout(() => {
      void syncAllShares().catch(() => {});
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [pending, wake, delayMs]);

  return null;
}
```

**In `src/app/App.tsx`, replace:**

```tsx
import NotificationOpen from '../features/push/NotificationOpen';
import CrashTest from './CrashTest';
```

**with:**

```tsx
import NotificationOpen from '../features/push/NotificationOpen';
import ShareSync from '../features/share/ShareSync';
import CrashTest from './CrashTest';
```

**In `src/app/App.tsx`, replace:**

```tsx
      <PushSync />
      <NotificationOpen />
```

**with:**

```tsx
      <PushSync />
      <ShareSync />
      <NotificationOpen />
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/features/share/ShareSync.test.tsx`
Expected: PASS (5 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 556 tests (95 files), server 72 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/app/App.tsx src/features/share/ShareSync.test.tsx src/features/share/ShareSync.tsx src/features/share/syncEngine.ts
git commit -m "feat: sync shared pets in the background" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 8: Share screen, Share button and Shared chip on the profile

Spec §2.1 "Sharer". Pet profile → **Share** (next to Edit) opens `#/pets/:id/share`. Before sharing: a name field (filled with the name used last time) and **Start sharing**, which creates the share, sends the pet, and makes the first code. While shared: the code with **Send invite** (share sheet, or the whole invite copied where there is none), **Copy code**, **New code**; the members ("You · started sharing", "Alex"); **Stop sharing** (owner) or **Leave** (member) after a confirm. The profile shows a **Shared** chip, and once "Dad stopped sharing Noodle. Your copy stays on this phone." with **OK** after another phone stopped the share.

**Files:**
- Create: `src/features/share/share.css`
- Create: `src/features/share/shareActions.ts`
- Create: `src/features/share/ShareScreen.tsx`
- Modify: `src/app/App.tsx`
- Modify: `src/features/pets/profile.css`
- Modify: `src/features/pets/PetProfile.tsx`
- Test (create): `src/features/share/ShareScreen.test.tsx`

**Interfaces:**
- Consumes: Tasks 4 and 6 (`createShare`, `createInvite`, `activeShareFor`, `stoppedShareFor`, `removeShareLocal`, `exclusive`, `syncShare`, `stopOrLeave`, `pushDeviceForShares`); `useRoutePet`, `PetNotFound` from `src/features/pets/subScreen.tsx`; `Card`, `Field`.
- Produces (`src/features/share/shareActions.ts`): `ShareError`, `MAX_NAME = 30`, `shareErrorText(err)`, `checkName(name)`, `defaultName()`, `inviteText(petName, code)`, `newInvite(shareId) → Promise<Invite>`, `startSharing(petId, name) → Promise<Invite>`. `src/features/share/share.css` classes `share-code`, `member-list`, `author-chip`, `choice-list`. Route `pets/:id/share`.

- [ ] **Step 1: Write the failing tests**



**Create `src/features/share/ShareScreen.test.tsx`:**

```tsx
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt } from '../../test/render';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import type { Pet } from '../../domain/types';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { shareWorkIdle } from './syncEngine';
import { inviteText } from './shareActions';

let server: ShareServer;
let noodle: Pet;

beforeEach(async () => {
  await resetDb();
  server = mockShareServer();
  noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
});

afterEach(async () => {
  cleanup();
  await shareWorkIdle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (navigator as { share?: unknown }).share;
  delete (navigator as { clipboard?: unknown }).clipboard;
});

/** After userEvent.setup(), which puts its own clipboard on navigator. */
function stubClipboard() {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

async function startSharing(name = 'Dad') {
  const user = userEvent.setup();
  renderAt(`/pets/${noodle.id}/share`);
  await user.type(await screen.findByLabelText('Your name'), name);
  await user.click(screen.getByRole('button', { name: 'Start sharing' }));
  await screen.findByLabelText('Invite code');
  return user;
}

describe('Start sharing', () => {
  it('creates the share, sends the pet and shows a code and the members', async () => {
    await startSharing();
    const shareId = [...server.shares.keys()][0]!;
    expect(server.row(shareId, 'pets', noodle.id)).toMatchObject({ name: 'Noodle' });
    expect(screen.getByLabelText('Invite code').textContent).toMatch(/^.{4}-.{4}$/);
    expect(screen.getByText(/Works once, for one phone, until/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Members' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['You · started sharing']);
    expect(await db.shares.get(shareId)).toMatchObject({ petId: noodle.id, role: 'owner', myName: 'Dad' });
    expect(server.routeCalls('create')[0]!.body).toEqual({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
    expect(screen.getByRole('button', { name: 'Stop sharing' })).toBeInTheDocument();
  });

  it('needs a name, and says so when the server can’t be reached', async () => {
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/share`);
    await user.click(await screen.findByRole('button', { name: 'Start sharing' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter your name (up to 30 characters).');
    server.fail.create = 0;
    await user.type(screen.getByLabelText('Your name'), 'Dad');
    await user.click(screen.getByRole('button', { name: 'Start sharing' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the RepTender server");
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Start sharing' })).toBeEnabled());
    expect(await db.shares.count()).toBe(0);
  });

  it('fills in the name used before', async () => {
    const ziggy = await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    await db.shares.add({ id: 'a'.repeat(32), petId: ziggy.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'member', myName: 'Alex', lastSeq: 0, members: [], names: {} });
    renderAt(`/pets/${noodle.id}/share`);
    expect(await screen.findByLabelText('Your name')).toHaveValue('Alex');
  });
});

describe('invites', () => {
  it('sends the invite text through the share sheet and copies the code', async () => {
    const share = vi.fn(async () => {});
    Object.defineProperty(navigator, 'share', { value: share, configurable: true, writable: true });
    const user = await startSharing();
    const writeText = stubClipboard();
    const code = screen.getByLabelText('Invite code').textContent!;
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(share).toHaveBeenCalledWith({ text: inviteText('Noodle', code) });
    expect(inviteText('Noodle', 'NBK4-H7PQ')).toBe('Join Noodle on RepTender. Open RepTender → Pets → Join a shared pet, and enter the code NBK4-H7PQ.');
    await user.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(writeText).toHaveBeenCalledWith(code);
    expect(await screen.findByRole('status')).toHaveTextContent('Code copied.');
  });

  it('copies the whole invite where there is no share sheet', async () => {
    const user = await startSharing();
    const writeText = stubClipboard();
    const code = screen.getByLabelText('Invite code').textContent!;
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(writeText).toHaveBeenCalledWith(inviteText('Noodle', code));
    expect(await screen.findByRole('status')).toHaveTextContent('Invite copied. Paste it into a message.');
  });

  it('New code replaces the code', async () => {
    const user = await startSharing();
    const first = screen.getByLabelText('Invite code').textContent;
    await user.click(screen.getByRole('button', { name: 'New code' }));
    await vi.waitFor(() => expect(screen.getByLabelText('Invite code').textContent).not.toBe(first));
    expect(server.routeCalls('invite')).toHaveLength(2);
  });

  it('a shared pet opened later offers to make a code, and lists the other phones by name', async () => {
    const created = server.createRemoteShare('Dad', 'Noodle');
    const alex = server.addMember(created.shareId, 'Alex');
    await db.shares.add({
      id: created.shareId, petId: noodle.id, memberId: alex.memberId, token: alex.token, role: 'member', myName: 'Alex', lastSeq: 0,
      members: [], names: {},
    });
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/share`);
    const list = await screen.findByRole('list', { name: 'Members' });
    await vi.waitFor(() => expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Dad · started sharing', 'You']));
    await user.click(screen.getByRole('button', { name: 'Make an invite code' }));
    expect(await screen.findByLabelText('Invite code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument();
  });
});

describe('stop and leave', () => {
  it('the owner stops sharing for everyone; the pet stays here', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = await startSharing();
    const shareId = [...server.shares.keys()][0]!;
    await user.click(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(window.confirm).toHaveBeenCalledWith('Stop sharing Noodle? The other phones keep their own copy as a normal pet.');
    expect(await screen.findByRole('heading', { name: 'Noodle' })).toBeInTheDocument(); // back on the profile
    expect(server.shares.has(shareId)).toBe(false);
    expect(await db.shares.count()).toBe(0);
    expect(await db.syncBase.count()).toBe(0);
    expect(await db.pets.get(noodle.id)).toBeDefined();
  });

  it('nothing happens when the question is cancelled, and an error shows when offline', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = await startSharing();
    await user.click(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(server.routeCalls('stop')).toHaveLength(0);
    confirm.mockReturnValue(true);
    server.fail.stop = 0;
    await user.click(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the RepTender server");
    expect(await db.shares.count()).toBe(1);
  });
});

describe('pet profile', () => {
  it('has a Share button and a Shared chip while shared', async () => {
    renderAt(`/pets/${noodle.id}`);
    expect(await screen.findByRole('link', { name: 'Share' })).toHaveAttribute('href', `/pets/${noodle.id}/share`);
    expect(screen.queryByText('Shared')).not.toBeInTheDocument();
    await db.shares.add({ id: 'a'.repeat(32), petId: noodle.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'owner', myName: 'Dad', lastSeq: 0, members: [], names: {} });
    expect(await screen.findByText('Shared')).toBeInTheDocument();
  });

  it('says once that another phone stopped sharing', async () => {
    await db.shares.add({
      id: 'a'.repeat(32), petId: noodle.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'member', myName: 'Alex', lastSeq: 3,
      members: [], names: {}, stoppedAt: '2026-12-12T18:00:00.000Z', stoppedBy: 'Dad',
    });
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}`);
    expect(await screen.findByRole('status')).toHaveTextContent('Dad stopped sharing Noodle. Your copy stays on this phone.');
    expect(screen.queryByText('Shared')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'OK' }));
    await vi.waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect(await db.shares.count()).toBe(0);
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/features/share/ShareScreen.test.tsx`
Expected: FAIL. No route `pets/:id/share` yet and no Share link on the profile ("Unable to find a label with the text of: Your name", "Unable to find role=link name Share").

- [ ] **Step 3: Implement**



**Create `src/features/share/share.css`:**

```css
/* Shared pets (Plan 6). */
.share-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 32px;
  font-weight: 700;
  letter-spacing: 3px;
  text-align: center;
  margin: 8px 0;
  user-select: all;
}
.member-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.member-list li {
  padding: 6px 0;
}
.member-list li + li {
  border-top: 1px solid var(--line);
}
.author-chip {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 8px;
  font-size: 12px;
  vertical-align: middle;
}
.choice-list label {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
}
```

**Create `src/features/share/shareActions.ts`:**

```ts
import { db } from '../../db/db';
import { getPet } from '../../db/pets';
import { activeShareFor } from '../../db/shares';
import { clip, isShareableId } from '../../domain/shareRows';
import { createInvite, createShare, ShareApiError, type Invite } from '../../lib/shareApi';
import { exclusive, pushDeviceForShares, syncShare } from './syncEngine';

/** A share step that failed in a way the user can act on. `message` is shown as is. */
export class ShareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShareError';
  }
}

/** The server's limit for a member name. */
export const MAX_NAME = 30;

/** The text for an inline role="alert" message. */
export function shareErrorText(err: unknown): string {
  return err instanceof ShareError || err instanceof ShareApiError ? err.message : 'Something went wrong. Please try again.';
}

/** "Dad" → "Dad"; refuses a blank name or one the server wouldn't take. */
export function checkName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_NAME) throw new ShareError(`Enter your name (up to ${MAX_NAME} characters).`);
  return trimmed;
}

/** The name this phone used last time it shared or joined, to fill in the field. */
export async function defaultName(): Promise<string> {
  const shares = await db.shares.toArray();
  return shares.at(-1)?.myName ?? '';
}

/** The invite message for the phone's share sheet (spec §2.1). */
export const inviteText = (petName: string, code: string): string =>
  `Join ${petName} on RepTender. Open RepTender → Pets → Join a shared pet, and enter the code ${code}.`;

/**
 * A fresh invite code. The pet is sent to the server first, so the other phone always finds it there.
 * A new code replaces the older unused one.
 */
export async function newInvite(shareId: string): Promise<Invite> {
  const result = await syncShare(shareId);
  if (result === 'stopped' || result === 'gone' || result === 'left') throw new ShareError('This pet is no longer shared.');
  const share = await db.shares.get(shareId);
  if (result === 'failed' || !share) {
    throw new ShareError(share?.error ?? "Couldn't reach the RepTender server. Check the internet connection and try again.");
  }
  return createInvite(share.id, share.token);
}

/** Start sharing (spec §2.1): creates the share on the server, sends the pet, and makes the first invite code. */
export async function startSharing(petId: string, name: string): Promise<Invite> {
  const myName = checkName(name);
  const shareId = await exclusive(async () => {
    const existing = await activeShareFor(petId);
    if (existing) return existing.id; // already shared (a second tap)
    const pet = await getPet(petId);
    if (!pet) throw new ShareError('This pet is no longer on this phone.');
    if (!isShareableId(pet.id)) throw new ShareError("This pet can't be shared: it comes from a very old backup. Add it again as a new pet to share it.");
    const pushDeviceId = await pushDeviceForShares();
    const created = await createShare({
      name: myName, petName: clip(pet.name, 60).trim(), species: clip(pet.species, 60).trim(), ...(pushDeviceId ? { pushDeviceId } : {}),
    });
    await db.transaction('rw', db.shares, async () => {
      await db.shares.where('petId').equals(petId).delete(); // an old "stopped" note
      await db.shares.add({
        id: created.shareId, petId, memberId: created.memberId, token: created.token, role: 'owner', myName, lastSeq: 0,
        members: [{ id: created.memberId, name: myName, role: 'owner' }], names: { [created.memberId]: myName },
      });
    });
    return created.shareId;
  });
  return newInvite(shareId);
}
```

**Create `src/features/share/ShareScreen.tsx`:**

```tsx
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { format, isValid, parseISO } from 'date-fns';
import { activeShareFor } from '../../db/shares';
import type { Invite } from '../../lib/shareApi';
import { Card } from '../../ui/Card';
import { Field } from '../../ui/Field';
import { PetNotFound, useRoutePet } from '../pets/subScreen';
import { defaultName, inviteText, MAX_NAME, newInvite, shareErrorText, startSharing } from './shareActions';
import { stopOrLeave, syncShare } from './syncEngine';
import './share.css';

/** Pet profile → Share (Plan 6 spec §2.1): start sharing, invite codes, who cares for the pet, stop or leave. */
export default function ShareScreen() {
  const pet = useRoutePet();
  const navigate = useNavigate();
  const petId = pet?.id;
  const share = useLiveQuery(async () => (petId ? ((await activeShareFor(petId)) ?? null) : undefined), [petId]);
  const suggested = useLiveQuery(() => defaultName(), []);
  const [name, setName] = useState<string>();
  const [invite, setInvite] = useState<Invite>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const inFlight = useRef(false); // double-tap guard (state updates land a render later)
  const mounted = useRef(true);
  const shareId = share?.id;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Opening the screen fetches the latest members (someone may just have joined).
  useEffect(() => {
    if (shareId) void syncShare(shareId);
  }, [shareId]);

  if (pet === undefined || share === undefined || suggested === undefined) return null;
  if (pet === null) return <PetNotFound />;

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    setNote(undefined);
    try {
      await action();
    } catch (err) {
      if (mounted.current) setError(shareErrorText(err));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const start = () =>
    run(async () => {
      const made = await startSharing(pet.id, name ?? suggested);
      if (mounted.current) setInvite(made);
    });

  const makeCode = () =>
    run(async () => {
      if (!share) return;
      const made = await newInvite(share.id);
      if (mounted.current) setInvite(made);
    });

  const copy = (text: string, done: string) =>
    run(async () => {
      try {
        await navigator.clipboard.writeText(text);
        if (mounted.current) setNote(done);
      } catch {
        if (mounted.current) setError(`Couldn't copy. The code is ${invite?.code ?? ''}.`);
      }
    });

  const send = async () => {
    if (!invite) return;
    const text = inviteText(pet.name, invite.code);
    if (typeof navigator.share !== 'function') {
      await copy(text, 'Invite copied. Paste it into a message.');
      return;
    }
    try {
      await navigator.share({ text }); // first thing in the tap: iOS only opens the share sheet then
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return; // closed the share sheet
      await copy(text, 'Invite copied. Paste it into a message.');
    }
  };

  const end = () => {
    if (!share) return;
    const question =
      share.role === 'owner'
        ? `Stop sharing ${pet.name}? The other phones keep their own copy as a normal pet.`
        : `Leave ${pet.name}? This phone keeps its copy as a normal pet.`;
    if (!window.confirm(question)) return;
    void run(async () => {
      await stopOrLeave(share);
      navigate(`/pets/${pet.id}`, { replace: true });
    });
  };

  const expires = invite && isValid(parseISO(invite.expiresAt)) ? format(parseISO(invite.expiresAt), "EEE 'at' h:mm a") : '';
  const alert = error && <div role="alert" className="form-error">{error}</div>;

  return (
    <>
      <div className="topbar">
        <Link to={`/pets/${pet.id}`}>{`‹ ${pet.name}`}</Link>
      </div>
      <h1>{`Share ${pet.name}`}</h1>

      {!share ? (
        <Card>
          <p style={{ marginTop: 0 }}>
            {`Share ${pet.name} with another phone. Both phones can see and log everything for ${pet.name}. Photos stay on each phone.`}
          </p>
          <Field label="Your name">
            <input value={name ?? suggested} maxLength={MAX_NAME} placeholder="Dad" autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </Field>
          <p className="muted setting-note">The other phone sees this name next to what you log.</p>
          {alert}
          <button type="button" className="btn-primary" disabled={busy} onClick={start}>
            {busy ? 'Starting…' : 'Start sharing'}
          </button>
        </Card>
      ) : (
        <>
          <div className="label">Invite code</div>
          <Card>
            {invite ? (
              <>
                <div className="share-code" aria-label="Invite code">{invite.code}</div>
                <p className="muted setting-note">{`Works once, for one phone, until ${expires}.`}</p>
                <div className="data-actions">
                  <button type="button" className="btn-primary" disabled={busy} onClick={send}>Send invite</button>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => copy(invite.code, 'Code copied.')}>Copy code</button>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={makeCode}>New code</button>
                </div>
              </>
            ) : (
              <>
                <p className="muted" style={{ marginTop: 0 }}>Make a code for the other phone. It works once, for 24 hours.</p>
                <button type="button" className="btn-primary" disabled={busy} onClick={makeCode}>Make an invite code</button>
              </>
            )}
            {alert}
            {note && <p role="status" className="muted setting-note">{note}</p>}
          </Card>

          <div className="label">{`Caring for ${pet.name}`}</div>
          <Card>
            <ul className="member-list" aria-label="Members">
              {share.members.map((m) => (
                <li key={m.id}>{`${m.id === share.memberId ? 'You' : m.name}${m.role === 'owner' ? ' · started sharing' : ''}`}</li>
              ))}
            </ul>
            {share.error && <p role="status" className="muted setting-note">{`Couldn't sync: ${share.error} It tries again every minute.`}</p>}
          </Card>

          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 12 }} disabled={busy} onClick={end}>
            {share.role === 'owner' ? 'Stop sharing' : 'Leave'}
          </button>
        </>
      )}
    </>
  );
}
```

**In `src/app/App.tsx`, replace:**

```tsx
import ShareSync from '../features/share/ShareSync';
import CrashTest from './CrashTest';
```

**with:**

```tsx
import ShareSync from '../features/share/ShareSync';
import ShareScreen from '../features/share/ShareScreen';
import CrashTest from './CrashTest';
```

**In `src/app/App.tsx`, replace:**

```tsx
        <Route path="pets/:id/notes" element={<NotesScreen />} />
        <Route path="schedule" element={<ScheduleScreen />} />
```

**with:**

```tsx
        <Route path="pets/:id/notes" element={<NotesScreen />} />
        <Route path="pets/:id/share" element={<ShareScreen />} />
        <Route path="schedule" element={<ScheduleScreen />} />
```

**In `src/features/pets/profile.css`, replace:**

```css
.hero-top a { color: #fff; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.3); }
.hero-emoji {
```

**with:**

```css
.hero-top a { color: #fff; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.3); }
.hero-actions { display: flex; gap: 18px; }
.hero-emoji {
```

**In `src/features/pets/PetProfile.tsx`, replace:**

```tsx
import { Link, useParams } from 'react-router-dom';
import { parseISO } from 'date-fns';
```

**with:**

```tsx
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { parseISO } from 'date-fns';
```

**In `src/features/pets/PetProfile.tsx`, replace:**

```tsx
import { useUnits } from '../settings/useUnits';
import { TONE } from './PetsHome';
```

**with:**

```tsx
import { useUnits } from '../settings/useUnits';
import { activeShareFor, removeShareLocal, stoppedShareFor } from '../../db/shares';
import { TONE } from './PetsHome';
```

**In `src/features/pets/PetProfile.tsx`, replace:**

```tsx
  const heroUrl = usePhotoUrl(detail?.pet?.photoId, 'full');

```

**with:**

```tsx
  const heroUrl = usePhotoUrl(detail?.pet?.photoId, 'full');
  const sharing = useLiveQuery(
    async () => (id ? { active: await activeShareFor(id), stopped: await stoppedShareFor(id) } : undefined),
    [id],
  );

```

**In `src/features/pets/PetProfile.tsx`, replace:**

```tsx
    });
  const chips = [SEX[pet.sex], pet.birthDate ? formatAge(pet.birthDate, now, pet.birthDateApprox) : '', ORIGIN[pet.origin]]
    .filter(Boolean);
  const tiles = husbandryTiles(husbandry, units, now);
```

**with:**

```tsx
    });
  const chips = [
    sharing?.active ? 'Shared' : '', SEX[pet.sex], pet.birthDate ? formatAge(pet.birthDate, now, pet.birthDateApprox) : '', ORIGIN[pet.origin],
  ].filter(Boolean);
  const stopped = sharing?.stopped;
  const tiles = husbandryTiles(husbandry, units, now);
```

**In `src/features/pets/PetProfile.tsx`, replace:**

```tsx
          <Link to="/">‹ Pets</Link>
          <Link to={`/pets/${pet.id}/edit`}>Edit</Link>
        </div>
```

**with:**

```tsx
          <Link to="/">‹ Pets</Link>
          <span className="hero-actions">
            <Link to={`/pets/${pet.id}/share`}>Share</Link>
            <Link to={`/pets/${pet.id}/edit`}>Edit</Link>
          </span>
        </div>
```

**In `src/features/pets/PetProfile.tsx`, replace:**

```tsx
        </div>
      )}
```

**with:**

```tsx
        </div>
      )}

      {stopped && (
        <Card role="status">
          <div className="row">
            <span className="grow">
              {`${stopped.stoppedBy ? `${stopped.stoppedBy} stopped sharing ${pet.name}.` : `Sharing ${pet.name} has stopped.`} Your copy stays on this phone.`}
            </span>
            <button type="button" className="btn" onClick={() => void removeShareLocal(stopped.id)}>OK</button>
          </div>
        </Card>
      )}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/features/share/ShareScreen.test.tsx`
Expected: PASS (11 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 567 tests (96 files), server 72 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/app/App.tsx src/features/pets/PetProfile.tsx src/features/pets/profile.css src/features/share/ShareScreen.test.tsx src/features/share/ShareScreen.tsx src/features/share/share.css src/features/share/shareActions.ts
git commit -m "feat: share a pet from its profile" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 9: Join screen and Shared chips on the Pets list

Spec §2.1 "Receiver" and §2.4 "Join". Pets → **Join a shared pet** opens `#/join`: code + name → **Find pet** joins on the server and downloads the pet without writing anything. "Noodle · Corn Snake, shared by Dad". If the phone has pets, "Is this one of your pets?" offers "No, add it as a new pet" and "Yes, it's my …" for each unshared, unarchived pet; a pet with the same name (case-insensitive) is pre-selected. When this phone already has the shared pet's id (a rejoin) only that pet is offered. Choosing a pet shows "Your Noodle's records on this phone will be replaced by Dad's. Your pet photo stays." with "Make a backup first if you want to keep a copy." and an **Export backup** button. **Join** writes everything in one transaction: the chosen pet and its records are deleted (its photo kept and moved to the shared pet), then the shared pet arrives with the owner's ids. **Cancel**, or leaving the screen, leaves the share again. `deletePet` gains `{ keepPhoto }`. The Pets list shows a **Shared** chip on shared pets.

**Files:**
- Modify: `src/db/pets.ts`
- Create: `src/features/share/joinActions.ts`
- Create: `src/features/share/JoinScreen.tsx`
- Modify: `src/app/App.tsx`
- Modify: `src/features/pets/PetsHome.tsx`
- Test (create): `src/features/share/JoinScreen.test.tsx`

**Interfaces:**
- Consumes: Tasks 3–8 (`joinShare`, `leaveShare`, `applyRecords`, `shareTables`, `pull`, `exclusive`, `validRow`, `withLocalFields`, `checkName`, `ShareError`, `defaultName`, `MAX_NAME`, `shareErrorText`, `ExportBackupButton`).
- Produces (`src/features/share/joinActions.ts`): `PendingJoin extends Joined { myName; petId; pulled: Pulled }`, `normalizeInviteCode(input) → string | undefined`, `findSharedPet(code, name) → Promise<PendingJoin>`, `cancelJoin(pending)`, `completeJoin(pending, replacePetId?) → Promise<string>` (the pet id). `deletePet(id, { keepPhoto = false } = {})` in `src/db/pets.ts`. Route `join`.
- Error copy: 404 "That code didn't work. Check it, or ask for a new code (each code works once, for 24 hours)."; 429 "Too many wrong codes. Wait 10 minutes, then try again."; 409 "This pet is already shared with 8 phones."; a bad code "Enter the 8-character code, like NBK4-H7PQ."

- [ ] **Step 1: Write the failing tests**



**Create `src/features/share/JoinScreen.test.tsx`:**

```tsx
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Blob as NodeBlob } from 'node:buffer';
import { renderAt } from '../../test/render';
import { db, resetDb } from '../../db/db';
import { archivePet, createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { addNote } from '../../db/notes';
import { savePhoto } from '../../db/photos';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { normalizeInviteCode } from './joinActions';
import { shareWorkIdle } from './syncEngine';

const ts = '2026-12-12T18:00:00.000Z';
let server: ShareServer;

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob);
  await resetDb();
  server = mockShareServer();
});

afterEach(async () => {
  cleanup();
  await shareWorkIdle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Dad's phone shared Noodle (with one meal) and made a code. */
function dadSharedNoodle() {
  const created = server.createRemoteShare('Dad', 'Noodle');
  const petId = 'dads-noodle';
  const pet = { id: petId, name: 'Noodle', species: 'Corn Snake', sex: 'unknown', birthDateApprox: false, origin: 'unknown', feedingIntervalDays: 7, usualQuantity: 1, habitatTargets: {}, createdAt: ts, updatedAt: ts };
  const meal = { id: 'meal-1', petId, at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate', createdAt: ts, updatedAt: ts };
  server.remoteSync(created.shareId, created.memberId, [
    { table: 'pets', id: petId, row: pet },
    { table: 'feedings', id: meal.id, row: meal },
  ]);
  return { ...created, petId, code: server.makeCode(created.shareId) };
}

async function findPet(code: string, name = 'Alex') {
  const user = userEvent.setup();
  renderAt('/join');
  await user.type(await screen.findByLabelText('Invite code'), code);
  await user.type(screen.getByLabelText('Your name'), name);
  await user.click(screen.getByRole('button', { name: 'Find pet' }));
  return user;
}

it('reads codes the way people type them', () => {
  expect(normalizeInviteCode('nbk4-h7pq')).toBe('NBK4H7PQ');
  expect(normalizeInviteCode(' NBK4 H7PQ ')).toBe('NBK4H7PQ');
  expect(normalizeInviteCode('NBK4-H7P')).toBeUndefined();
  expect(normalizeInviteCode('NBK4-H7P0')).toBeUndefined(); // 0 is never used
});

describe('joining as a new pet', () => {
  it('finds the pet, then writes it with its history and opens it', async () => {
    const dad = dadSharedNoodle();
    const user = await findPet(dad.code.toLowerCase());
    expect((await screen.findByText('Noodle')).parentElement).toHaveTextContent('Noodle · Corn Snake, shared by Dad');
    expect(await db.pets.count()).toBe(0); // nothing written before Join
    await user.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('heading', { name: 'Noodle' })).toBeInTheDocument();
    expect(await db.pets.get(dad.petId)).toMatchObject({ name: 'Noodle' });
    expect(await db.feedings.get('meal-1')).toMatchObject({ foodItem: 'Pinky mouse' });
    expect(await db.shares.get(dad.shareId)).toMatchObject({ role: 'member', myName: 'Alex', petId: dad.petId });
    expect(await db.syncBase.get(`${dad.shareId}|feedings|meal-1`)).toMatchObject({ createdBy: dad.memberId });
    expect(server.routeCalls('join')[0]!.body).toEqual({ code: dad.code.replace('-', ''), name: 'Alex' });
  });

  it('Cancel leaves the share again and writes nothing', async () => {
    const dad = dadSharedNoodle();
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: 'My Reptiles' })).toBeInTheDocument();
    expect(server.routeCalls('leave')).toHaveLength(1);
    expect(server.shares.get(dad.shareId)!.members.size).toBe(1);
    expect(await db.pets.count()).toBe(0);
    expect(await db.shares.count()).toBe(0);
  });
});

describe('joining in place of a pet already on this phone', () => {
  it('replaces that pet’s records with Dad’s, keeps its photo, and warns first', async () => {
    const dad = dadSharedNoodle();
    const photoId = await savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 1, height: 1 });
    const mine = await createPet({ name: 'Noods', species: 'Corn Snake', feedingIntervalDays: 7, photoId });
    await logFeeding({ petId: mine.id, at: ts, foodItem: 'Rat', quantity: 1, outcome: 'ate' });
    await addNote({ petId: mine.id, at: ts, text: 'mine' });
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('radio', { name: "Yes, it's my Noods" }));
    expect(screen.getByRole('note')).toHaveTextContent("Your Noods's records on this phone will be replaced by Dad's. Your pet photo stays.");
    expect(screen.getByRole('button', { name: 'Export backup' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('heading', { name: 'Noodle' })).toBeInTheDocument();
    expect(await db.pets.get(mine.id)).toBeUndefined();
    expect(await db.pets.get(dad.petId)).toMatchObject({ name: 'Noodle', photoId });
    expect(await db.photos.get(photoId)).toBeDefined();
    expect(await db.notes.count()).toBe(0);
    expect((await db.feedings.toArray()).map((f) => f.id)).toEqual(['meal-1']);
  });

  it('pre-selects a pet with the same name and leaves out archived pets', async () => {
    const dad = dadSharedNoodle();
    const mine = await createPet({ name: ' noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
    const old = await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    await archivePet(old.id);
    await findPet(dad.code);
    const radios = await screen.findAllByRole('radio');
    expect(radios.map((r) => r.closest('label')!.textContent)).toEqual(['No, add it as a new pet', "Yes, it's my noodle"]);
    expect(radios[1]).toBeChecked();
    expect(screen.getByRole('note')).toHaveTextContent('Make a backup first if you want to keep a copy.');
    expect(mine.id).not.toBe(dad.petId);
  });

  it('joining the same pet again (after it was stopped) can only replace that pet', async () => {
    const dad = dadSharedNoodle();
    await db.pets.add({ ...(server.row(dad.shareId, 'pets', dad.petId) as object), id: dad.petId } as never);
    await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    await findPet(dad.code);
    const radios = await screen.findAllByRole('radio');
    expect(radios.map((r) => r.closest('label')!.textContent)).toEqual(["Yes, it's my Noodle"]);
    expect(radios[0]).toBeChecked();
  });
});

describe('errors', () => {
  it('explains a wrong code, too many tries, a full share and no internet', async () => {
    const dad = dadSharedNoodle();
    const user = await findPet('NBK4-H7PQ');
    expect(await screen.findByRole('alert')).toHaveTextContent("That code didn't work. Check it, or ask for a new code (each code works once, for 24 hours).");
    const field = screen.getByLabelText('Invite code');
    const retry = async (status: number) => {
      server.fail.join = status;
      await user.clear(field);
      await user.type(field, dad.code);
      await user.click(screen.getByRole('button', { name: 'Find pet' }));
    };
    await retry(429);
    expect(await screen.findByText('Too many wrong codes. Wait 10 minutes, then try again.')).toBeInTheDocument();
    await retry(409);
    expect(await screen.findByText('This pet is already shared with 8 phones.')).toBeInTheDocument();
    await retry(0);
    expect(await screen.findByText(/Couldn't reach the RepTender server/)).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, 'abc');
    server.fail.join = undefined;
    await user.click(screen.getByRole('button', { name: 'Find pet' }));
    expect(await screen.findByText('Enter the 8-character code, like NBK4-H7PQ.')).toBeInTheDocument();
    expect(await db.pets.count()).toBe(0);
  });
});

describe('pets home', () => {
  it('links to Join a shared pet and marks shared pets', async () => {
    const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
    renderAt('/');
    expect(await screen.findByRole('link', { name: 'Join a shared pet' })).toHaveAttribute('href', '/join');
    expect(screen.queryByText('Shared')).not.toBeInTheDocument();
    await db.shares.add({ id: 'a'.repeat(32), petId: noodle.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'owner', myName: 'Dad', lastSeq: 0, members: [], names: {} });
    expect(await screen.findByText('Shared')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/features/share/JoinScreen.test.tsx`
Expected: FAIL. Cannot import `./joinActions`.

- [ ] **Step 3: Implement**



**In `src/db/pets.ts`, replace:**

```ts

/** Deletes the pet and everything that belongs to it, including photos. "All pets" care tasks stay. */
export async function deletePet(id: string): Promise<void> {
  await db.transaction(
```

**with:**

```ts

/**
 * Deletes the pet and everything that belongs to it, including photos ("keepPhoto" keeps the pet's own photo, for
 * joining a shared pet in its place). "All pets" care tasks stay.
 */
export async function deletePet(id: string, { keepPhoto = false }: { keepPhoto?: boolean } = {}): Promise<void> {
  await db.transaction(
```

**In `src/db/pets.ts`, replace:**

```ts
      await db.careTasks.bulkDelete(taskIds);
      const photoIds = [pet?.photoId, ...visits.flatMap((v) => v.photoIds)].filter((p): p is string => !!p);
      await db.photos.bulkDelete(photoIds);
```

**with:**

```ts
      await db.careTasks.bulkDelete(taskIds);
      const photoIds = [keepPhoto ? undefined : pet?.photoId, ...visits.flatMap((v) => v.photoIds)].filter((p): p is string => !!p);
      await db.photos.bulkDelete(photoIds);
```

**Create `src/features/share/joinActions.ts`:**

```ts
import { db } from '../../db/db';
import { deletePet } from '../../db/pets';
import { applyRecords, shareTables } from '../../db/shares';
import { validRow } from '../../db/backupSchema';
import { isShareableId, withLocalFields } from '../../domain/shareRows';
import type { Share } from '../../domain/types';
import { joinShare, leaveShare, ShareApiError, type Joined } from '../../lib/shareApi';
import { checkName, ShareError } from './shareActions';
import { exclusive, pull, pushDeviceForShares, type Pulled } from './syncEngine';

/** A pet found with a code: this phone is already a member on the server, nothing is written here yet. */
export interface PendingJoin extends Joined {
  myName: string;
  /** The shared pet's id (the owner's). */
  petId: string;
  pulled: Pulled;
}

const CODE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;

/** "nbk4 h7pq" → "NBK4H7PQ", or undefined when it can't be a code (same rules as the server). */
export function normalizeInviteCode(input: string): string | undefined {
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  return CODE.test(code) ? code : undefined;
}

function joinError(err: unknown): unknown {
  if (!(err instanceof ShareApiError)) return err;
  if (err.status === 404) return new ShareError("That code didn't work. Check it, or ask for a new code (each code works once, for 24 hours).");
  if (err.status === 429) return new ShareError('Too many wrong codes. Wait 10 minutes, then try again.');
  if (err.status === 409) return new ShareError('This pet is already shared with 8 phones.');
  return err;
}

/** Find pet (spec §2.1): joins with the code and downloads the pet and its history, without writing anything yet. */
export async function findSharedPet(codeInput: string, name: string): Promise<PendingJoin> {
  const myName = checkName(name);
  const code = normalizeInviteCode(codeInput);
  if (!code) throw new ShareError('Enter the 8-character code, like NBK4-H7PQ.');
  const pushDeviceId = await pushDeviceForShares();
  let joined: Joined;
  try {
    joined = await joinShare({ code, name: myName, ...(pushDeviceId ? { pushDeviceId } : {}) });
  } catch (err) {
    throw joinError(err);
  }
  try {
    const pulled = await pull(joined.shareId, joined.token, { since: 0, changes: [], pushDeviceId });
    const pet = pulled.records.find((r) => r.table === 'pets' && r.row !== null && isShareableId(r.id) && validRow('pets', withLocalFields('pets', r.row, undefined)));
    if (!pet) {
      throw new ShareError(`${joined.ownerName}'s phone hasn't sent ${joined.petName} yet. Ask ${joined.ownerName} to open RepTender, then use a new code.`);
    }
    return { ...joined, myName, petId: pet.id, pulled };
  } catch (err) {
    await leaveShare(joined.shareId, joined.token).catch(() => {});
    throw err;
  }
}

/** Cancel after Find pet: this phone leaves the share again (best effort). */
export const cancelJoin = (pending: PendingJoin): Promise<void> => exclusive(() => leaveShare(pending.shareId, pending.token).catch(() => {}));

/**
 * Join (spec §2.4): writes the shared pet with the owner's ids and its history. With `replacePetId`, that local pet's
 * records are deleted first (the owner's data wins) and its photo becomes the shared pet's photo. Returns the pet id.
 */
export function completeJoin(pending: PendingJoin, replacePetId?: string): Promise<string> {
  return exclusive(async () => {
    const share: Share = {
      id: pending.shareId, petId: pending.petId, memberId: pending.memberId, token: pending.token, role: 'member', myName: pending.myName,
      lastSeq: 0, members: pending.pulled.members, names: {},
    };
    await db.transaction('rw', shareTables(), async () => {
      if (replacePetId !== pending.petId && (await db.pets.get(pending.petId))) {
        throw new ShareError(`This phone already has a copy of ${pending.petName}. Choose it under "Is this one of your pets?".`);
      }
      let photoId: string | undefined;
      if (replacePetId) {
        photoId = (await db.pets.get(replacePetId))?.photoId;
        await deletePet(replacePetId, { keepPhoto: true });
        await db.shares.where('petId').equals(replacePetId).delete();
      }
      await db.shares.where('petId').equals(pending.petId).delete(); // an old "stopped" note
      await db.shares.add(share);
      await applyRecords(share.id, pending.pulled.records, null, { lastSeq: pending.pulled.seq, members: pending.pulled.members });
      if (photoId && (await db.pets.get(pending.petId))) await db.pets.update(pending.petId, { photoId });
    });
    return pending.petId;
  });
}
```

**Create `src/features/share/JoinScreen.tsx`:**

```tsx
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { listShares } from '../../db/shares';
import type { Pet } from '../../domain/types';
import { Card } from '../../ui/Card';
import { Field } from '../../ui/Field';
import { ExportBackupButton } from '../backup/ExportBackupButton';
import { cancelJoin, completeJoin, findSharedPet, type PendingJoin } from './joinActions';
import { defaultName, MAX_NAME, shareErrorText } from './shareActions';
import './share.css';

const NEW = 'new';

/** The pets the shared pet may replace: the same pet (joined before) if it is here, else every unshared, unarchived pet. */
async function replaceCandidates(sharedPetId: string): Promise<Pet[]> {
  const same = await db.pets.get(sharedPetId);
  if (same) return [same];
  const shared = new Set((await listShares()).map((s) => s.petId));
  const pets = await db.pets.toArray();
  return pets.filter((p) => !shared.has(p.id) && !p.archivedAt).sort((a, b) => a.name.localeCompare(b.name));
}

/** The same pet if it is here, else a pet with the same name (case-insensitive), else a new pet. */
function preselect(pets: Pet[], found: PendingJoin): string {
  if (pets.some((p) => p.id === found.petId)) return found.petId;
  const name = found.petName.trim().toLowerCase();
  return pets.find((p) => p.name.trim().toLowerCase() === name)?.id ?? NEW;
}

/** Pets → Join a shared pet (Plan 6 spec §2.1). */
export default function JoinScreen() {
  const navigate = useNavigate();
  const suggested = useLiveQuery(() => defaultName(), []);
  const [code, setCode] = useState('');
  const [name, setName] = useState<string>();
  const [pending, setPending] = useState<PendingJoin>();
  const [candidates, setCandidates] = useState<Pet[]>([]);
  const [choice, setChoice] = useState(NEW);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const pendingRef = useRef<PendingJoin>(undefined);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Leaving the screen after Find pet without joining: leave the share on the server again.
      if (pendingRef.current) void cancelJoin(pendingRef.current);
    };
  }, []);

  if (suggested === undefined) return null;

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      if (mounted.current) setError(shareErrorText(err));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const find = () =>
    run(async () => {
      const found = await findSharedPet(code, name ?? suggested);
      const pets = await replaceCandidates(found.petId);
      if (!mounted.current) {
        void cancelJoin(found);
        return;
      }
      pendingRef.current = found;
      setPending(found);
      setCandidates(pets);
      setChoice(preselect(pets, found));
    });

  const join = () =>
    run(async () => {
      if (!pending) return;
      const petId = await completeJoin(pending, choice === NEW ? undefined : choice);
      pendingRef.current = undefined;
      navigate(`/pets/${petId}`, { replace: true });
    });

  const cancel = () =>
    run(async () => {
      if (pending) await cancelJoin(pending);
      pendingRef.current = undefined;
      navigate('/', { replace: true });
    });

  const alert = error && <div role="alert" className="form-error">{error}</div>;
  const replacing = candidates.find((p) => p.id === choice);
  const samePet = pending && candidates.length === 1 && candidates[0]!.id === pending.petId;

  return (
    <>
      <div className="topbar">
        <Link to="/">‹ Pets</Link>
      </div>
      <h1>Join a shared pet</h1>

      {!pending ? (
        <Card>
          <Field label="Invite code">
            <input
              value={code}
              placeholder="NBK4-H7PQ"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={12}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Field label="Your name">
            <input value={name ?? suggested} maxLength={MAX_NAME} placeholder="Alex" autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </Field>
          <p className="muted setting-note">The other phone sees this name next to what you log.</p>
          {alert}
          <button type="button" className="btn-primary" disabled={busy} onClick={find}>
            {busy ? 'Looking…' : 'Find pet'}
          </button>
        </Card>
      ) : (
        <>
          <Card>
            <p style={{ marginTop: 0 }}>
              <strong>{pending.petName}</strong>
              {`${pending.species ? ` · ${pending.species}` : ''}, shared by ${pending.ownerName}`}
            </p>
            <p className="muted setting-note">Both phones can see and log everything. Photos stay on each phone.</p>
          </Card>

          {candidates.length > 0 && (
            <>
              <div className="label">Is this one of your pets?</div>
              <Card>
                <div className="choice-list" role="radiogroup" aria-label="Is this one of your pets?">
                  {!samePet && (
                    <label>
                      <input type="radio" name="replace" value={NEW} checked={choice === NEW} onChange={() => setChoice(NEW)} />
                      No, add it as a new pet
                    </label>
                  )}
                  {candidates.map((p) => (
                    <label key={p.id}>
                      <input type="radio" name="replace" value={p.id} checked={choice === p.id} onChange={() => setChoice(p.id)} />
                      {`Yes, it's my ${p.name}`}
                    </label>
                  ))}
                </div>
              </Card>
            </>
          )}

          {replacing && (
            <Card role="note">
              <p style={{ marginTop: 0 }}>
                {`Your ${replacing.name}'s records on this phone will be replaced by ${pending.ownerName}'s. Your pet photo stays.`}
              </p>
              <p className="muted setting-note">Make a backup first if you want to keep a copy.</p>
              <ExportBackupButton />
            </Card>
          )}

          {alert}
          <button type="button" className="btn-primary" disabled={busy} onClick={join}>
            {busy ? 'Joining…' : 'Join'}
          </button>
          <button type="button" className="btn-ghost" style={{ marginTop: 8 }} disabled={busy} onClick={cancel}>
            Cancel
          </button>
        </>
      )}
    </>
  );
}
```

**In `src/app/App.tsx`, replace:**

```tsx
import ShareScreen from '../features/share/ShareScreen';
import CrashTest from './CrashTest';
```

**with:**

```tsx
import ShareScreen from '../features/share/ShareScreen';
import JoinScreen from '../features/share/JoinScreen';
import CrashTest from './CrashTest';
```

**In `src/app/App.tsx`, replace:**

```tsx
        <Route path="pets/:id/share" element={<ShareScreen />} />
        <Route path="schedule" element={<ScheduleScreen />} />
```

**with:**

```tsx
        <Route path="pets/:id/share" element={<ShareScreen />} />
        <Route path="join" element={<JoinScreen />} />
        <Route path="schedule" element={<ScheduleScreen />} />
```

**In `src/features/pets/PetsHome.tsx`, replace:**

```tsx
import { listArchivedPets, unarchivePet } from '../../db/pets';
import { Card } from '../../ui/Card';
```

**with:**

```tsx
import { listArchivedPets, unarchivePet } from '../../db/pets';
import { listShares } from '../../db/shares';
import { Card } from '../../ui/Card';
```

**In `src/features/pets/PetsHome.tsx`, replace:**

```tsx
import { usePetSummaries, type PetSummary } from './usePetSummaries';

```

**with:**

```tsx
import { usePetSummaries, type PetSummary } from './usePetSummaries';
import '../share/share.css';

```

**In `src/features/pets/PetsHome.tsx`, replace:**

```tsx
  const archived = useLiveQuery(() => listArchivedPets(), []);
  const [logFor, setLogFor] = useState<PetSummary | null>(null);
```

**with:**

```tsx
  const archived = useLiveQuery(() => listArchivedPets(), []);
  const sharedIds = useLiveQuery(async () => new Set((await listShares()).map((s) => s.petId)), []);
  const [logFor, setLogFor] = useState<PetSummary | null>(null);
```

**In `src/features/pets/PetsHome.tsx`, replace:**

```tsx
              <div className="grow">
                <h3 style={{ margin: 0, fontSize: 16 }}>{s.pet.name}</h3>
                <div className="muted">{[s.pet.species, s.pet.morph].filter(Boolean).join(' · ')}</div>
```

**with:**

```tsx
              <div className="grow">
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  {s.pet.name}
                  {sharedIds?.has(s.pet.id) && <span className="chip author-chip">Shared</span>}
                </h3>
                <div className="muted">{[s.pet.species, s.pet.morph].filter(Boolean).join(' · ')}</div>
```

**In `src/features/pets/PetsHome.tsx`, replace:**

```tsx
        </Link>
      )}

      {archived && archived.length > 0 && (
```

**with:**

```tsx
        </Link>
      )}

      <Link className="btn-ghost" style={{ textAlign: 'center', textDecoration: 'none', marginTop: 8 }} to="/join">
        Join a shared pet
      </Link>

      {archived && archived.length > 0 && (
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/features/share/JoinScreen.test.tsx`
Expected: PASS (8 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 575 tests (97 files), server 72 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/app/App.tsx src/db/pets.ts src/features/pets/PetsHome.tsx src/features/share/JoinScreen.test.tsx src/features/share/JoinScreen.tsx src/features/share/joinActions.ts
git commit -m "feat: join a shared pet" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 10: Author chips, deleting a shared pet, restoring a backup

Spec §2.1, §2.2 and §2.4. `AuthorChip` is reusable: `useCreatorNames(petId)` returns a lookup `(table, id) → name | undefined` (undefined for this phone's own rows and for pets that aren't shared), and `<AuthorChip name={…} />` renders the small chip or nothing. It goes next to the date of each entry on the seven history lists (feedings, poop, sheds, weight, notes, Habitat's Readings, vet visits) and next to the title of each row in Plan 5's Day sheet: `DayEntryRow` gets an optional `author` prop, and `DayView` maps each entry kind to its shared table.

Deleting a shared pet leaves the share first (owner: stops it), with its own confirm text; offline it says "Connect to the internet to delete a shared pet." and deletes nothing, so a delete never reaches the other phones. A backup import warns "This iPhone also stops sharing pets. The other phones keep their copies." and afterwards leaves each share on the server (best effort).

**Files:**
- Create: `src/features/share/AuthorChip.tsx`
- Modify: `src/features/share/syncEngine.ts`
- Modify: `src/features/feedings/FeedingHistory.tsx`
- Modify: `src/features/poop/PoopScreen.tsx`
- Modify: `src/features/sheds/ShedsScreen.tsx`
- Modify: `src/features/weight/WeightScreen.tsx`
- Modify: `src/features/notes/NotesScreen.tsx`
- Modify: `src/features/vet/VetScreen.tsx`
- Modify: `src/features/pets/PetForm.tsx`
- Modify: `src/features/backup/ImportBackup.tsx`
- Modify: `src/features/day/DaySheet.tsx`
- Modify: `src/features/habitat/HabitatScreen.tsx`
- Test (create): `src/features/share/sharedPetScreens.test.tsx`

**Interfaces:**
- Consumes: Tasks 6–8.
- Produces (`src/features/share/AuthorChip.tsx`): `CreatorLookup = (table: SharedTable, id: string) => string | undefined`, `useCreatorNames(petId: string | undefined): CreatorLookup`, `AuthorChip({ name }: { name: string | undefined })`. `DayEntryRow` gains `author?: string`. `leaveSharesQuietly(shares)` in `syncEngine.ts`.

- [ ] **Step 1: Write the failing tests**



**Create `src/features/share/sharedPetScreens.test.tsx`:**

```tsx
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { renderAt } from '../../test/render';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { logPoop } from '../../db/poops';
import { logShed } from '../../db/sheds';
import { logMeasurement } from '../../db/measurements';
import { addNote } from '../../db/notes';
import { logHabitatReading } from '../../db/habitat';
import { createVetVisit } from '../../db/vetVisits';
import { createBackup } from '../../db/backup';
import type { Pet } from '../../domain/types';
import { createShare } from '../../lib/shareApi';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { ImportBackup } from '../backup/ImportBackup';
import DaySheet from '../day/DaySheet';
import { shareWorkIdle, syncShare } from './syncEngine';

const at = new Date(2026, 11, 10, 18, 0).toISOString();
let server: ShareServer;
let noodle: Pet;

beforeEach(async () => {
  await resetDb();
  server = mockShareServer();
  noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
});

afterEach(async () => {
  cleanup();
  await shareWorkIdle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** This phone shares Noodle as Dad (owner or member) and has synced once. */
async function share(role: 'owner' | 'member' = 'owner') {
  const created = await createShare({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
  await db.shares.add({
    id: created.shareId, petId: noodle.id, memberId: created.memberId, token: created.token, role, myName: 'Dad', lastSeq: 0,
    members: [{ id: created.memberId, name: 'Dad', role }], names: { [created.memberId]: 'Dad' },
  });
  await syncShare(created.shareId);
  return created;
}

describe('author chips', () => {
  it('show who logged each entry from another phone, on every history list and in the Day sheet', async () => {
    const mine = await logPoop({ petId: noodle.id, at, kind: 'normal' });
    const entries = {
      feedings: (await logFeeding({ petId: noodle.id, at, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' })).id,
      poops: (await logPoop({ petId: noodle.id, at, kind: 'runny' })).id,
      sheds: (await logShed({ petId: noodle.id, date: '2026-12-09', quality: 'complete' })).id,
      measurements: (await logMeasurement({ petId: noodle.id, date: '2026-12-09', weightG: 410 })).id,
      notes: (await addNote({ petId: noodle.id, at, text: 'Ate well' })).id,
      habitatReadings: (await logHabitatReading({ petId: noodle.id, at, warmC: 31, humidityPct: 55 })).id,
      vetVisits: (await createVetVisit({ petId: noodle.id, date: '2026-12-01', reason: 'Checkup' })).id,
    };
    const { shareId } = await share();
    // As if Alex's phone had logged these: the sync base remembers the first writer.
    const alex = server.addMember(shareId, 'Alex');
    await syncShare(shareId); // learns Alex's name
    for (const [table, id] of Object.entries(entries)) {
      await db.syncBase.update(`${shareId}|${table}|${id}`, { createdBy: alex.memberId });
    }

    for (const path of ['feedings', 'poop', 'sheds', 'weight', 'notes', 'habitat', 'vet']) {
      renderAt(`/pets/${noodle.id}/${path}`);
      await screen.findAllByRole('article');
      await vi.waitFor(() => {
        const chips = screen.getAllByRole('article').map((a) => a.querySelector('.author-chip')?.textContent ?? null).filter(Boolean);
        expect(chips, path).toEqual(['Alex']);
      });
      cleanup();
    }
    expect(await db.syncBase.get(`${shareId}|poops|${mine.id}`)).toBeDefined(); // own entry: synced, but no chip

    // The Day sheet of Dec 10: Alex's feeding, poop, note and reading have a chip; Dad's own poop has none.
    render(
      <MemoryRouter>
        <DaySheet pet={noodle} dayKey="2026-12-10" now={new Date(2026, 11, 12, 9, 0)} onClose={() => {}} />
      </MemoryRouter>,
    );
    await screen.findAllByRole('article');
    await vi.waitFor(() => {
      const rows = screen.getAllByRole('article');
      expect(rows).toHaveLength(5);
      expect(rows.map((a) => a.querySelector('.author-chip')?.textContent ?? '').sort()).toEqual(['', 'Alex', 'Alex', 'Alex', 'Alex']);
    });
  });

  it('show nothing for a pet that isn’t shared', async () => {
    await addNote({ petId: noodle.id, at, text: 'Ate well' });
    renderAt(`/pets/${noodle.id}/notes`);
    expect(await screen.findByRole('article')).toBeInTheDocument();
    expect(document.querySelector('.author-chip')).toBeNull();
  });

  it('keep the name of a member who left', async () => {
    const note = await addNote({ petId: noodle.id, at, text: 'Ate well' });
    const { shareId } = await share();
    const alex = server.addMember(shareId, 'Alex');
    await syncShare(shareId);
    await db.syncBase.update(`${shareId}|notes|${note.id}`, { createdBy: alex.memberId });
    server.shares.get(shareId)!.members.delete(alex.memberId);
    await syncShare(shareId);
    renderAt(`/pets/${noodle.id}/notes`);
    expect(await within(await screen.findByRole('article')).findByText('Alex')).toBeInTheDocument();
  });
});

describe('deleting a shared pet', () => {
  it('the owner stops sharing first, then the pet is deleted here only', async () => {
    await logPoop({ petId: noodle.id, at, kind: 'normal' });
    const { shareId } = await share('owner');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/edit`);
    await user.click(await screen.findByRole('button', { name: 'Delete pet' }));
    expect(window.confirm).toHaveBeenCalledWith(
      "Delete Noodle and all of its records from this phone? This also stops sharing Noodle; the other phones keep their copies. This can't be undone.",
    );
    expect(await screen.findByRole('heading', { name: 'My Reptiles' })).toBeInTheDocument();
    expect(server.shares.has(shareId)).toBe(false);
    expect(server.routeCalls('sync').every((c) => (c.body as { changes: { row: unknown }[] }).changes.every((ch) => ch.row !== null))).toBe(true);
    expect(await db.pets.count()).toBe(0);
    expect(await db.shares.count()).toBe(0);
  });

  it('a member leaves; offline, nothing is deleted', async () => {
    const created = server.createRemoteShare('Mum', 'Noodle');
    const dad = server.addMember(created.shareId, 'Dad');
    await db.shares.add({
      id: created.shareId, petId: noodle.id, memberId: dad.memberId, token: dad.token, role: 'member', myName: 'Dad', lastSeq: 0, members: [], names: {},
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    server.fail.leave = 0;
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/edit`);
    await user.click(await screen.findByRole('button', { name: 'Delete pet' }));
    expect(window.confirm).toHaveBeenCalledWith(
      "Delete Noodle and all of its records from this phone? You leave the shared pet; the other phones keep Noodle. This can't be undone.",
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Connect to the internet to delete a shared pet.');
    expect(await db.pets.count()).toBe(1);
    server.fail.leave = undefined;
    await user.click(screen.getByRole('button', { name: 'Delete pet' }));
    expect(await screen.findByRole('heading', { name: 'My Reptiles' })).toBeInTheDocument();
    expect(server.shares.get(created.shareId)!.members.has(dad.memberId)).toBe(false);
    expect(await db.pets.count()).toBe(0);
  });

  it('a pet whose sharing was stopped elsewhere deletes without asking the server', async () => {
    await db.shares.add({
      id: 'a'.repeat(32), petId: noodle.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'member', myName: 'Dad', lastSeq: 1,
      members: [], names: {}, stoppedAt: at, stoppedBy: 'Mum',
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/edit`);
    await user.click(await screen.findByRole('button', { name: 'Delete pet' }));
    expect(window.confirm).toHaveBeenCalledWith("Delete Noodle and all of its records? This can't be undone.");
    expect(await screen.findByRole('heading', { name: 'My Reptiles' })).toBeInTheDocument();
    expect(server.calls).toEqual([]);
    expect(await db.shares.count()).toBe(0);
  });
});

describe('restoring a backup', () => {
  it('warns, then leaves every share on the server; the restored data has no shares', async () => {
    const text = JSON.stringify(await createBackup());
    const { shareId } = await share('owner');
    render(<ImportBackup />);
    fireEvent.change(screen.getByLabelText('Import backup'), {
      target: { files: [new File([text], 'reptender-backup.json', { type: 'application/json' })] },
    });
    const sheet = await screen.findByRole('dialog', { name: 'Import backup' });
    await vi.waitFor(() => expect(sheet).toHaveTextContent('This iPhone also stops sharing pets. The other phones keep their copies.'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Replace all data' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Backup imported');
    await shareWorkIdle();
    expect(server.shares.has(shareId)).toBe(false);
    expect(await db.shares.count()).toBe(0);
    expect(await db.syncBase.count()).toBe(0);
    expect(await db.pets.count()).toBe(1);
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/features/share/sharedPetScreens.test.tsx`
Expected: FAIL. No author chips render ("feedings: expected [] to deeply equal [ 'Alex' ]"), the delete confirm texts are the old ones, and the import sheet has no sharing warning.

- [ ] **Step 3: Implement**



**Create `src/features/share/AuthorChip.tsx`:**

```tsx
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { activeShareFor } from '../../db/shares';
import type { SharedTable } from '../../domain/shareRows';
import './share.css';

/** Looks up who logged a row of a shared pet; undefined for this phone's own rows and for pets that aren't shared. */
export type CreatorLookup = (table: SharedTable, id: string) => string | undefined;

/**
 * The names of the other phones' members, by row (Plan 6 spec §2.2). Reads the share's sync bases, which remember who
 * first wrote each row; a member who left keeps their name (Share.names).
 */
export function useCreatorNames(petId: string | undefined): CreatorLookup {
  const names = useLiveQuery(async () => {
    if (!petId) return undefined;
    const share = await activeShareFor(petId);
    if (!share) return undefined;
    const byRow = new Map<string, string>();
    const prefix = share.id.length + 1;
    await db.syncBase.where('shareId').equals(share.id).each((base) => {
      if (!base.createdBy || base.createdBy === share.memberId) return;
      const name = share.names[base.createdBy] ?? share.members.find((m) => m.id === base.createdBy)?.name;
      if (name) byRow.set(base.key.slice(prefix), name);
    });
    return byRow;
  }, [petId]);
  return (table, id) => names?.get(`${table}|${id}`);
}

/** "Alex" next to an entry another phone logged. Renders nothing for this phone's own entries. */
export function AuthorChip({ name }: { name: string | undefined }) {
  if (!name) return null;
  return <span className="chip author-chip" title={`Logged by ${name}`}>{name}</span>;
}
```

**In `src/features/share/syncEngine.ts`, replace:**

```ts

/** Stop sharing (owner) or leave (member), then forget the share here; the pet stays as a normal pet. */
```

**with:**

```ts

/**
 * After a backup restore (which cleared the share tables): leave each share this phone had, best effort. A share
 * this phone started stops for everyone; the other phones keep their copies.
 */
export const leaveSharesQuietly = (shares: readonly Pick<Share, 'id' | 'token' | 'role'>[]): Promise<void> =>
  exclusive(async () => {
    await Promise.all(shares.map((share) => leaveOnServer(share).catch(() => {})));
  });

/** Stop sharing (owner) or leave (member), then forget the share here; the pet stays as a normal pet. */
```

**In `src/features/feedings/FeedingHistory.tsx`, replace:**

```tsx
import { usePetDetail } from '../pets/usePetDetail';
import EditFeedingSheet from './EditFeedingSheet';
```

**with:**

```tsx
import { usePetDetail } from '../pets/usePetDetail';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';
import EditFeedingSheet from './EditFeedingSheet';
```

**In `src/features/feedings/FeedingHistory.tsx`, replace:**

```tsx
  const detail = usePetDetail(id);
  const [month, setMonth] = useState(() => ({ year: now.getFullYear(), month: now.getMonth() }));
```

**with:**

```tsx
  const detail = usePetDetail(id);
  const creator = useCreatorNames(id);
  const [month, setMonth] = useState(() => ({ year: now.getFullYear(), month: now.getMonth() }));
```

**In `src/features/feedings/FeedingHistory.tsx`, replace:**

```tsx
              <b>{format(parseISO(f.at), 'EEE, MMM d · h:mm a')}</b>
              <div className="muted">{`${foodIcon(f.foodItem)} ${f.quantity} ${f.foodItem} · ${outcomeText(f)}`}</div>
```

**with:**

```tsx
              <b>{format(parseISO(f.at), 'EEE, MMM d · h:mm a')}</b>
              <AuthorChip name={creator('feedings', f.id)} />
              <div className="muted">{`${foodIcon(f.foodItem)} ${f.quantity} ${f.foodItem} · ${outcomeText(f)}`}</div>
```

**In `src/features/poop/PoopScreen.tsx`, replace:**

```tsx
import LogPoopSheet from './LogPoopSheet';

```

**with:**

```tsx
import LogPoopSheet from './LogPoopSheet';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';

```

**In `src/features/poop/PoopScreen.tsx`, replace:**

```tsx
  const pet = useRoutePet();
  const now = useNow(fixedNow);
```

**with:**

```tsx
  const pet = useRoutePet();
  const creator = useCreatorNames(pet?.id);
  const now = useNow(fixedNow);
```

**In `src/features/poop/PoopScreen.tsx`, replace:**

```tsx
                <b>{format(parseISO(p.at), 'MMM d')}</b>
                {mealGap && <span className="muted">{` · ${formatMealGap(mealGap)}`}</span>}
```

**with:**

```tsx
                <b>{format(parseISO(p.at), 'MMM d')}</b>
                <AuthorChip name={creator('poops', p.id)} />
                {mealGap && <span className="muted">{` · ${formatMealGap(mealGap)}`}</span>}
```

**In `src/features/sheds/ShedsScreen.tsx`, replace:**

```tsx
import LogShedSheet from './LogShedSheet';

```

**with:**

```tsx
import LogShedSheet from './LogShedSheet';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';

```

**In `src/features/sheds/ShedsScreen.tsx`, replace:**

```tsx
  const pet = useRoutePet();
  const now = useNow(fixedNow);
```

**with:**

```tsx
  const pet = useRoutePet();
  const creator = useCreatorNames(pet?.id);
  const now = useNow(fixedNow);
```

**In `src/features/sheds/ShedsScreen.tsx`, replace:**

```tsx
              <b>{formatDateKey(s.date)}</b>
              <div className="muted">
```

**with:**

```tsx
              <b>{formatDateKey(s.date)}</b>
              <AuthorChip name={creator('sheds', s.id)} />
              <div className="muted">
```

**In `src/features/weight/WeightScreen.tsx`, replace:**

```tsx
import LogMeasurementSheet from './LogMeasurementSheet';

```

**with:**

```tsx
import LogMeasurementSheet from './LogMeasurementSheet';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';

```

**In `src/features/weight/WeightScreen.tsx`, replace:**

```tsx
  const pet = useRoutePet();
  const now = useNow(fixedNow);
```

**with:**

```tsx
  const pet = useRoutePet();
  const creator = useCreatorNames(pet?.id);
  const now = useNow(fixedNow);
```

**In `src/features/weight/WeightScreen.tsx`, replace:**

```tsx
              <b>{formatDateKey(m.date)}</b>
              <div className="muted">
```

**with:**

```tsx
              <b>{formatDateKey(m.date)}</b>
              <AuthorChip name={creator('measurements', m.id)} />
              <div className="muted">
```

**In `src/features/notes/NotesScreen.tsx`, replace:**

```tsx
import NoteSheet from './NoteSheet';

export default function NotesScreen({ now: fixedNow }: { now?: Date }) {
  const pet = useRoutePet();
  const now = useNow(fixedNow);
```

**with:**

```tsx
import NoteSheet from './NoteSheet';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';

export default function NotesScreen({ now: fixedNow }: { now?: Date }) {
  const pet = useRoutePet();
  const creator = useCreatorNames(pet?.id);
  const now = useNow(fixedNow);
```

**In `src/features/notes/NotesScreen.tsx`, replace:**

```tsx
          <b>{format(parseISO(n.at), 'EEE, MMM d, yyyy · h:mm a')}</b>
          <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{n.text}</div>
```

**with:**

```tsx
          <b>{format(parseISO(n.at), 'EEE, MMM d, yyyy · h:mm a')}</b>
          <AuthorChip name={creator('notes', n.id)} />
          <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{n.text}</div>
```

**In `src/features/vet/VetScreen.tsx`, replace:**

```tsx
import VetVisitSheet from './VetVisitSheet';
import { vetEvent } from '../../domain/reminders';
```

**with:**

```tsx
import VetVisitSheet from './VetVisitSheet';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';
import { vetEvent } from '../../domain/reminders';
```

**In `src/features/vet/VetScreen.tsx`, replace:**

```tsx
  const pet = useRoutePet();
  const now = useNow(fixedNow);
```

**with:**

```tsx
  const pet = useRoutePet();
  const creator = useCreatorNames(pet?.id);
  const now = useNow(fixedNow);
```

**In `src/features/vet/VetScreen.tsx`, replace:**

```tsx
          <b>{[formatDateKey(v.date), v.reason].filter(Boolean).join(' · ')}</b>
          {v.notes && <div style={{ marginTop: 2 }}>{v.notes}</div>}
```

**with:**

```tsx
          <b>{[formatDateKey(v.date), v.reason].filter(Boolean).join(' · ')}</b>
          <AuthorChip name={creator('vetVisits', v.id)} />
          {v.notes && <div style={{ marginTop: 2 }}>{v.notes}</div>}
```

**In `src/features/pets/PetForm.tsx`, replace:**

```tsx
import { EMPTY_FORM, toForm, toInput, type FormState } from './petFormModel';

```

**with:**

```tsx
import { EMPTY_FORM, toForm, toInput, type FormState } from './petFormModel';
import { activeShareFor, removeShareLocal, stoppedShareFor } from '../../db/shares';
import { stopOrLeave } from '../share/syncEngine';

```

**In `src/features/pets/PetForm.tsx`, replace:**

```tsx
  async function onDelete() {
    if (!id || !window.confirm(`Delete ${form!.name} and all of its records? This can't be undone.`)) return;
    await deletePet(id);
```

**with:**

```tsx
  async function onDelete() {
    if (!id) return;
    const name = form!.name;
    const share = await activeShareFor(id);
    const question = !share
      ? `Delete ${name} and all of its records? This can't be undone.`
      : share.role === 'owner'
        ? `Delete ${name} and all of its records from this phone? This also stops sharing ${name}; the other phones keep their copies. This can't be undone.`
        : `Delete ${name} and all of its records from this phone? You leave the shared pet; the other phones keep ${name}. This can't be undone.`;
    if (!window.confirm(question)) return;
    if (share) {
      // Leave first (spec §2.4): deleting here must never send deletes to the other phones.
      try {
        await stopOrLeave(share);
      } catch {
        setError('Connect to the internet to delete a shared pet.');
        setFailures((n) => n + 1);
        return;
      }
    }
    const stopped = await stoppedShareFor(id);
    if (stopped) await removeShareLocal(stopped.id);
    await deletePet(id);
```

**In `src/features/backup/ImportBackup.tsx`, replace:**

```tsx
import { useRef, useState, type ChangeEvent } from 'react';
import { format, parseISO } from 'date-fns';
import { parseBackup, restoreBackup, summarizeBackup, summaryText, type ParsedBackup } from '../../db/backup';
import { BackupError } from '../../db/backupSchema';
import { Sheet } from '../../ui/Sheet';
```

**with:**

```tsx
import { useRef, useState, type ChangeEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { format, parseISO } from 'date-fns';
import { parseBackup, restoreBackup, summarizeBackup, summaryText, type ParsedBackup } from '../../db/backup';
import { BackupError } from '../../db/backupSchema';
import { listShares } from '../../db/shares';
import { leaveSharesQuietly } from '../share/syncEngine';
import { Sheet } from '../../ui/Sheet';
```

**In `src/features/backup/ImportBackup.tsx`, replace:**

```tsx
  const restoringRef = useRef(false); // double-tap guard (state updates land a render later)

```

**with:**

```tsx
  const restoringRef = useRef(false); // double-tap guard (state updates land a render later)
  const sharing = useLiveQuery(async () => (await listShares()).length > 0, []);

```

**In `src/features/backup/ImportBackup.tsx`, replace:**

```tsx
    try {
      await restoreBackup(pending.backup);
      // A pending Undo or reminder would act on data that no longer exists.
```

**with:**

```tsx
    try {
      const shares = await listShares(); // the restore clears them (Plan 6): leave them on the server afterwards
      await restoreBackup(pending.backup);
      void leaveSharesQuietly(shares);
      // A pending Undo or reminder would act on data that no longer exists.
```

**In `src/features/backup/ImportBackup.tsx`, replace:**

```tsx
            <p className="warn">Importing replaces all data on this iPhone. Export a backup first if you might need what's here now.</p>
            <div className="data-actions">
```

**with:**

```tsx
            <p className="warn">Importing replaces all data on this iPhone. Export a backup first if you might need what's here now.</p>
            {sharing && (
              <p className="warn">This iPhone also stops sharing pets. The other phones keep their copies.</p>
            )}
            <div className="data-actions">
```

**In `src/features/day/DaySheet.tsx`, replace:**

```tsx
import { describeEntry, loadDayEntries, type DayEntry } from './dayEntries';

```

**with:**

```tsx
import { describeEntry, loadDayEntries, type DayEntry } from './dayEntries';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';
import type { SharedTable } from '../../domain/shareRows';

```

**In `src/features/day/DaySheet.tsx`, replace:**

```tsx
  vetVisit: deleteVetVisit,
};
```

**with:**

```tsx
  vetVisit: deleteVetVisit,
};

/** The shared table of each kind, for the author chip (Plan 6). */
const TABLE: Record<EntryKind, SharedTable> = {
  feeding: 'feedings',
  poop: 'poops',
  shed: 'sheds',
  measurement: 'measurements',
  reading: 'habitatReadings',
  note: 'notes',
  vetVisit: 'vetVisits',
};
```

**In `src/features/day/DaySheet.tsx`, replace:**

```tsx
  const [open, setOpen] = useState<Open>(null);
  const back = () => setOpen(null);
```

**with:**

```tsx
  const [open, setOpen] = useState<Open>(null);
  const creator = useCreatorNames(pet.id);
  const back = () => setOpen(null);
```

**In `src/features/day/DaySheet.tsx`, replace:**

```tsx
          units={units}
          onEdit={() => setOpen({ edit: item })}
```

**with:**

```tsx
          units={units}
          author={creator(TABLE[item.kind], item.entry.id)}
          onEdit={() => setOpen({ edit: item })}
```

**In `src/features/day/DaySheet.tsx`, replace:**

```tsx
  units: Units;
  onEdit: () => void;
```

**with:**

```tsx
  units: Units;
  /** Who logged it, when another phone of a shared pet did (Plan 6). */
  author?: string;
  onEdit: () => void;
```

**In `src/features/day/DaySheet.tsx`, replace:**

```tsx

/** One entry of the Day sheet: icon, title, detail, Edit and Delete. Every row goes through here. */
export function DayEntryRow({ item, units, onEdit, onDelete }: DayEntryRowProps) {
  const { icon, title, detail } = describeEntry(item, units);
```

**with:**

```tsx

/** One entry of the Day sheet: icon, title, detail, author chip, Edit and Delete. Every row goes through here. */
export function DayEntryRow({ item, units, author, onEdit, onDelete }: DayEntryRowProps) {
  const { icon, title, detail } = describeEntry(item, units);
```

**In `src/features/day/DaySheet.tsx`, replace:**

```tsx
          <b>{title}</b>
          {detail && <div className="muted">{detail}</div>}
```

**with:**

```tsx
          <b>{title}</b>
          <AuthorChip name={author} />
          {detail && <div className="muted">{detail}</div>}
```

**In `src/features/habitat/HabitatScreen.tsx`, replace:**

```tsx
import { deleteEntry } from '../undo/deleteEntry';

```

**with:**

```tsx
import { deleteEntry } from '../undo/deleteEntry';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';

```

**In `src/features/habitat/HabitatScreen.tsx`, replace:**

```tsx
  const pet = useRoutePet();
  const now = useNow(fixedNow);
```

**with:**

```tsx
  const pet = useRoutePet();
  const creator = useCreatorNames(pet?.id);
  const now = useNow(fixedNow);
```

**In `src/features/habitat/HabitatScreen.tsx`, replace:**

```tsx
              <b>{format(parseISO(r.at), 'EEE, MMM d · h:mm a')}</b>
              <div className="muted">{readingText(r)}</div>
```

**with:**

```tsx
              <b>{format(parseISO(r.at), 'EEE, MMM d · h:mm a')}</b>
              <AuthorChip name={creator('habitatReadings', r.id)} />
              <div className="muted">{readingText(r)}</div>
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/features/share/sharedPetScreens.test.tsx`
Expected: PASS (7 tests).

- [ ] **Step 5: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 582 tests (98 files), server 72 tests (8 files), all passing.

- [ ] **Step 6: Commit**

```bash
git add src/features/backup/ImportBackup.tsx src/features/day/DaySheet.tsx src/features/feedings/FeedingHistory.tsx src/features/habitat/HabitatScreen.tsx src/features/notes/NotesScreen.tsx src/features/pets/PetForm.tsx src/features/poop/PoopScreen.tsx src/features/share/AuthorChip.tsx src/features/share/sharedPetScreens.test.tsx src/features/share/syncEngine.ts src/features/sheds/ShedsScreen.tsx src/features/vet/VetScreen.tsx src/features/weight/WeightScreen.tsx
git commit -m "feat: author chips, leave before delete, leave shares on restore" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 11: Phone checklist, build, local two-profile rehearsal

The phone checks for the owner (items 38–49; Plan 5 owns 33–37), a production build, and a local rehearsal with two browser profiles against a local push service. The implementer does Steps 1, 2, 4 and 5; Step 3 (the rehearsal) runs a local server and is for the controller, after Step 5.

**Files:**
- Modify: `docs/iphone-checklist.md`


**Interfaces:**
- Consumes: everything above. Produces: checklist items 38–49.

- [ ] **Step 1: Append the checklist items**



**Append to the end of `docs/iphone-checklist.md`** (after whatever the file ends with now, keeping one blank line before the new heading):

```markdown
**Shared pets (Plan 6).** Run 38–49 with both phones on the new version: the iPhone (Home Screen app) shares as "Dad", the Android phone joins as "Alex". Photos are never shared, so each phone keeps its own pet photos.

38. **Database upgrade (Plan 6 update):** after updating, on both phones every pet, entry, photo and setting is still there, and the Notifications card says what it said before (as item 16).
39. **Start sharing:** iPhone → a pet (say Noodle) → **Share** → Your name "Dad" → **Start sharing**. An 8-character code like `NBK4-H7PQ` shows with "Works once, for one phone, until …". **Send invite** opens the share sheet with "Join Noodle on RepTender. Open RepTender → Pets → Join a shared pet, and enter the code …". **Copy code** says "Code copied." The members list says "You · started sharing". Noodle's profile and the Pets list show a **Shared** chip.
40. **Join as a new pet:** Android → Pets → **Join a shared pet** → the code (lower case and without the dash also work) and "Alex" → **Find pet** → "Noodle · Corn Snake, shared by Dad". If Android has pets, "Is this one of your pets?" appears: keep **No, add it as a new pet** (a pet named Noodle there would be pre-selected instead) → **Join**. Noodle opens with all of Dad's history (feedings, sheds, weights, notes, vet visits, care tasks) and a **Shared** chip, without Dad's photos. Entering the same code again says "That code didn't work…". On the iPhone, the Share screen now lists "You · started sharing" and "Alex".
41. **Logging both ways:** on Android, log a feeding for Noodle. Within about a minute (or straight away when the iPhone app is reopened) the iPhone's Feeding history shows it with an **Alex** chip. Log a note and a habitat reading on the iPhone: Android shows them with a **Dad** chip in Notes, in Habitat → Readings, and in the Day sheet (tap that day on Noodle's calendar). Your own entries never have a chip.
42. **Notifications:** with notifications on for the iPhone (item 26), close RepTender on the iPhone. On Android, log a poop for Noodle: the iPhone gets "Alex logged a poop for Noodle"; tapping it opens Noodle's profile. Log 4 things on Android within 2 seconds of each other (or offline, then go online): one notification "Alex logged 4 things for Noodle". Editing an entry sends no notification.
43. **Edits and deletes travel:** edit the note on Android: the iPhone shows the new text. Delete it on Android: it disappears on the iPhone. Delete a poop on Android, wait 5 seconds, then tap **Undo**: it disappears and comes back on the iPhone, with no second notification. (A vet visit deleted on one phone takes the other phone's photos of it along; after an Undo the visit comes back there without them. This is expected.) Edit Noodle's morph on the iPhone: Android shows it.
44. **Offline:** Android in airplane mode → log a feeding → airplane mode off → open RepTender: the feeding reaches the iPhone. While offline, Android's Share screen says "Couldn't sync: … It tries again every minute."
45. **Photos stay on each phone:** give Noodle a different photo on each phone. Neither photo changes on the other phone, and vet visit photos stay on the phone that added them.
46. **Leave, then join again in place of the copy:** Android → Noodle → Share → **Leave** → confirm. Noodle stays on Android without the Shared chip; the iPhone's members list shows only You. iPhone → Share → **Make an invite code** → Android → Join a shared pet → **Find pet**: "Is this one of your pets?" offers only "Yes, it's my Noodle", with "Your Noodle's records on this phone will be replaced by Dad's. Your pet photo stays." and an **Export backup** button → **Join**. Android's Noodle now has exactly Dad's records and still Android's photo.
47. **Stop sharing:** iPhone → Noodle → Share → **Stop sharing** → confirm. The next time Android opens Noodle: "Dad stopped sharing Noodle. Your copy stays on this phone." → **OK** hides it. Noodle stays on both phones as a normal pet.
48. **Deleting a shared pet:** share Noodle again (39, 40). On Android, turn on airplane mode → Noodle → Edit → **Delete pet** → confirm: "Connect to the internet to delete a shared pet." and Noodle stays. Airplane mode off → **Delete pet** again → Noodle is gone from Android only; the iPhone still has Noodle with all entries, and its members list shows only You.
49. **Backups and sharing:** share Noodle with Android again. On the iPhone, **Export backup**, then **Import backup** with that same file: the sheet also says "This iPhone also stops sharing pets. The other phones keep their copies." → **Replace all data**. Afterwards Noodle has no Shared chip on the iPhone, and Android shows "Dad stopped sharing Noodle…". Open the backup file in the Files app (Quick Look): it contains no "shares" or "token" entries.
```

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: `tsc --noEmit` clean, then `vite build` and the PWA step finish without errors (`dist/sw.js` generated).

- [ ] **Step 3 (controller): Local two-profile rehearsal.** Not for implementers (it runs a server). Throwaway VAPID keys are generated **inside a temporary copy of the repo only**, never in the real clone and never on the server:

```bash
# in a temp clone, e.g. %TEMP%\rt-rehearsal, after npm ci && npm ci --prefix server
node -e "const k=require('./server/node_modules/web-push').generateVAPIDKeys();console.log('VAPID_PUBLIC_KEY='+k.publicKey+'\nVAPID_PRIVATE_KEY='+k.privateKey)" > rehearsal.env
set -a; . ./rehearsal.env; set +a
PORT=18787 DATA_DIR="$PWD/rehearsal-data" ALLOWED_ORIGINS=http://localhost:4173 node server/src/main.js &
VITE_PUSH_SERVER_URL=http://127.0.0.1:18787 npm run build && npx vite preview --port 4173 &
```

Then open `http://localhost:4173/RepTender/` in two separate Chrome profiles (A = "Dad", B = "Alex"):
1. A: add Noodle with a feeding and a photo → Share → "Dad" → Start sharing → note the code.
2. B: add a pet "Noods" with a photo and a note → Pets → Join a shared pet → code (typed lower case) + "Alex" → Find pet → choose "Yes, it's my Noods" → the replace warning shows → Join. Noodle opens with A's feeding and B's own photo, and B's note is gone; Pets shows **Shared**.
3. B: log a poop → within ~3 s A's Poop screen (reload or refocus) shows it with an **Alex** chip. A: add a note → B shows it with **Dad**.
4. A's Share screen lists "You · started sharing" and "Alex". B → Share → Leave → A's list shows only You after its next round.
5. A: New code; B joins again (only "Yes, it's my Noodle" is offered). A → Stop sharing → B: Noodle's profile says "Dad stopped sharing Noodle. Your copy stays on this phone." → OK.
6. B: Settings → Export backup and open the file: no `shares`, `syncBase` or `token`. Stop both processes and delete the temp clone (keys included).

Notifications are not part of the rehearsal (a fake push endpoint is refused by the server's push-service allow-list); the routes' notice sending is covered by `shareRoutes.test.js`, and real notifications by checklist item 42.

- [ ] **Step 4: Typecheck and run everything**

Run: `npm run typecheck` then `npm test`
Expected: no type errors; app 582 tests (98 files), server 72 tests (8 files), all passing.

- [ ] **Step 5: Commit**

```bash
git add docs/iphone-checklist.md
git commit -m "docs: phone checks for shared pets" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```


---

### Task 12: Deploy (controller only)



**Controller only. Implementers never do this task.** The push service is already live on the shared Hetzner box (Plan 4 Task 11; it also runs StockDash). This is an **update** of `/opt/reptender-push`; nothing else on the box changes.

**Rules:** never touch `/etc/reptender-push.env` (it holds the live VAPID keys; never regenerate, display or copy them); never touch the StockDash services, their files or their Caddy blocks; no Caddy change is needed (below).

- [ ] **Step 1: Pre-flight (read-only).** On the box:

```bash
systemctl is-active reptender-push caddy
curl -s http://127.0.0.1:8787/api/health
curl -s -o /dev/null -w '%{http_code}\n' https://reptender.178-104-195-69.sslip.io/api/health
node --version                       # v22.x
ls -ld /var/lib/reptender-push       # owned by reptender-push, 0700
grep -n -A2 'reptender.178-104-195-69.sslip.io' /etc/caddy/Caddyfile
```

Expected: both active; health `{"ok":true}`, `200`; the Caddy block is exactly `reptender.178-104-195-69.sslip.io { reverse_proxy 127.0.0.1:8787 }`. It proxies every path, so the new `/api/shares…` and `/api/join` routes need **no Caddy change**. Also note the StockDash status codes (Plan 4 runbook) to compare after.

- [ ] **Step 2: Back up the state** (devices only exist yet; shares will appear after this deploy):

```bash
sudo cp -a /var/lib/reptender-push/state.json /var/lib/reptender-push/state.json.before-plan6
```

- [ ] **Step 3: Update the code** from the merged main (on the laptop: `git archive --format=tar.gz -o reptender-push.tgz main server` and copy it to the box), then on the box:

```bash
sudo rm -rf /opt/reptender-push.new && sudo mkdir /opt/reptender-push.new
sudo tar -xzf reptender-push.tgz -C /opt/reptender-push.new --strip-components=1
cd /opt/reptender-push.new && sudo npm ci --omit=dev
sudo mv /opt/reptender-push /opt/reptender-push.old && sudo mv /opt/reptender-push.new /opt/reptender-push
sudo systemctl restart reptender-push
```

The unit already gives the service `DATA_DIR=/var/lib/reptender-push` with write access and `UMask=0077`; the `shares/` folder is created there on first start.

- [ ] **Step 4: Verify.**

```bash
systemctl is-active reptender-push
journalctl -u reptender-push -n 5 --no-pager      # "... (N devices, 0 shares)"
curl -s http://127.0.0.1:8787/api/health
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://reptender.178-104-195-69.sslip.io/api/join \
  -H 'Content-Type: application/json' -d '{"code":"ABCDEFGH","name":"Deploy check"}'   # 404 (counts as 1 of 20 failed joins)
curl -s -o /dev/null -w '%{http_code}\n' -X OPTIONS https://reptender.178-104-195-69.sslip.io/api/shares \
  -H 'Origin: https://josephsester.github.io' -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: authorization,content-type'                        # 204
sudo ls -ld /var/lib/reptender-push/shares                                                 # drwx------ reptender-push
```

Then the StockDash checks from the Plan 4 runbook (same codes as in Step 1). Push reminders still work: Settings → **Send a test notification** on a phone.

- [ ] **Step 5: Roll back if anything fails:** `sudo systemctl stop reptender-push && sudo rm -rf /opt/reptender-push && sudo mv /opt/reptender-push.old /opt/reptender-push && sudo cp -a /var/lib/reptender-push/state.json.before-plan6 /var/lib/reptender-push/state.json && sudo systemctl start reptender-push`. The old code ignores `shares/`. Once the phone checks pass, remove `/opt/reptender-push.old`.

- [ ] **Step 6: Ship the app** by pushing main (GitHub Pages deploys it), then run checklist items 38–49 with the owner. Record the deploy in the Plan 6 ledger.


---

## Self-review against the spec

- §2.1 Sharer: Share button, name, Start sharing, code with Send invite / Copy code / New code, members, Stop sharing → Tasks 8, 10. Receiver: Join a shared pet, code + name, Find pet, "Is this one of your pets?", replace warning with backup, Join / Cancel → Task 9. Author chips → Task 10. "Shared" chip → Tasks 8, 9. Stopped note → Task 8.
- §2.2 What is shared (the pet and its records; never photos; care tasks of the pet only) → Tasks 5, 6.
- §2.3 Server routes, limits, tokens, single-use codes, join rate limit, storage → Tasks 1, 2; deploy → Task 12.
- §2.4 Phone tables (v3, never backed up, cleared and left on restore) → Tasks 3, 10; sync round, triggers, one round at a time, 404 = stopped, delete leaves first → Tasks 6, 7, 10; join replaces the local pet but keeps its photo → Task 9.
- §2.5 Notifications for new entries to the other members, summary over 3 → Tasks 2, 5, 6.
- §2.6 Out of scope: nothing here adds photo sharing, accounts or more than one pet per share.
