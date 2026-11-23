# RepTender Plan 4: Push Notifications: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real notifications for feedings, care tasks and vet appointments, also while RepTender is closed, on the owner's Android phone (Chrome) and the kid's iPhone (Home Screen app). A small push service in this repo (`server/`) runs on the existing Hetzner VPS behind Caddy at `https://reptender.178-104-195-69.sslip.io`. Each phone hands it the next 14 days of reminders; the service sends each one at its time through Web Push. Settings gets a Notifications card (turn on, send a test, turn off), the service worker shows the notifications and opens the right screen on a tap, and a root-level `PushSync` keeps the server's list equal to the phone's data.

**Architecture:** Same layering as Plans 1–3. The reminder list is a new pure function in `src/domain/pushReminders.ts` built from the existing rules (`nextFeedingDue`, `careNextDue`, `feedingEvent`, `careEvent`, `vetEvent`). Browser push helpers and the server API client go in `src/lib/` (no React, no DB). The push UI and sync live in `src/features/push/`. The service worker stays `generateSW` with `registerType: 'prompt'`; Workbox `importScripts` loads a static `public/push-sw.js` with the `push` and `notificationclick` handlers. Two optional fields on the existing Settings row (`pushDeviceId`, `pushEnabled`) hold this phone's push state: **no Dexie schema change**, and backups leave them out. The push service is plain Node 22 JavaScript (ES modules, `node:http`, one dependency `web-push@3.6.7`), with its tests run by the app's Vitest (`npm run test:server`, node environment) so `npm test` and CI cover both.

**Tech Stack:** App as in Plan 3: Vite 8 (Rolldown), React 19, TypeScript 5.9, React Router 7 (HashRouter), Dexie 4 + dexie-react-hooks, date-fns 4, vite-plugin-pwa 2 (Workbox `generateSW`), Vitest 5 + jsdom + Testing Library + fake-indexeddb. **No new app dependencies.** Web APIs: Push API (`PushManager.subscribe`, `getSubscription`), Notifications API (`Notification.requestPermission`, `showNotification`, `notificationclick`), `clients.matchAll` / `focus` / `openWindow` / `postMessage`. Push service: Node 22 (server) / 24 (dev, CI), `node:http`, `node:fs/promises`, `web-push@3.6.7`; systemd; Caddy 2.6.2.

**Spec:** `docs/superpowers/specs/2026-11-22-reptender-push-notifications-design.md` (read all of it), plus §8 (Reminders), §9 (Backup) and §11 (Error handling) of `docs/superpowers/specs/2026-11-08-reptender-design.md`. Also read `docs/superpowers/plans/2026-11-08-reptender-plan-3-ledger.md` (rulings, and the CI race class this plan's tests avoid).

**Validation:** the plan author applied every task's code in order to a fresh clone of `main` (`5e63865`) outside the repo (in `%TEMP%`), with a script that writes every Create / Write the failing tests / Replace the whole step and applies every "In `<file>`, replace" step (each old text matched exactly once). Every "confirm they fail" step failed as written. After each task `tsc --noEmit` was clean and `npm test` passed: app 394 → 449 tests (76 → 84 files), server 8 → 33 tests (5 files). `npm run build` was clean (no chunk-size warning, `importScripts("push-sw.js")` in `dist/sw.js`); re-running the icon script left the existing icons byte-identical. The final `npm test` passed 3 runs in a row with no act() warnings, no stderr output and no unhandled errors; the reminder-builder and push tests also pass with `TZ=UTC`, `Europe/London` and `Asia/Tokyo`. The push service ran locally with freshly generated VAPID keys: Task 3's local run printed exactly its expected output (key, PUT, a test send to a made-up FCM endpoint that Google rejected → 410, device forgotten); the 60 s scheduler tick sent a due reminder to a made-up endpoint and dropped the device; and a `vite preview` build on `localhost:4173` reached the local service from the page (preflighted CORS PUT 200, test 410). The Claude browser pane can't register service workers and blocks notifications, so no real notification was shown during validation: Task 10's desktop Chrome rehearsal and checklist items 26–32 cover that.

## Global Constraints

- Developer machine: Windows 11, Node v24.13.0, npm 11.6.2. Commands are shell-agnostic `npm`/`npx`/`node`/`git` calls unless a step says Git Bash. The server runs Node v22.23.1, so `server/` code uses nothing newer than Node 22 (no TypeScript type stripping, no `node:sqlite`).
- Package versions are the ones Plans 1–3 installed (`react@19.3.1 react-dom@19.3.1 react-router-dom@7.18.5 dexie@4.4.7 dexie-react-hooks@4.4.0 date-fns@4.4.0 vite@8.3.6 vite-plugin-pwa@2.0.0`, `vitest@5.1.0 jsdom@31.0.0 @testing-library/react@16.3.3 @testing-library/user-event@14.6.8 fake-indexeddb@6.2.8 typescript@5.9.3`). **Do not install or upgrade anything in the app.** The only new package is `web-push@3.6.7` (exact version) in `server/`, installed in Task 1. `server/` has no devDependencies: its tests use the root's Vitest.
- Vite `base` and the PWA `scope`/`start_url` stay `/RepTender/`. The site is served at `https://josephsester.github.io/RepTender/`. Keep `generateSW` and `registerType: 'prompt'`.
- The push server's address is the single constant `PUSH_SERVER_URL` in `src/lib/pushApi.ts` (`https://reptender.178-104-195-69.sslip.io`), overridable only with `VITE_PUSH_SERVER_URL`. Never commit a `.env` file (`.env` and `.env.*` are gitignored).
- Routing: `HashRouter` only. Notification URLs are hash routes (`#/pets/<id>`, `#/pets/<id>/vet`, `#/schedule`, `#/settings`) and are checked against `^#\/[A-Za-z0-9/_-]*$` on the server, in the service worker and in `NotificationOpen`.
- **The phone holds real data in Dexie schema version 2.** Plan 4 makes no schema change. Never change `db.version(...)` stores. `pushDeviceId` / `pushEnabled` are plain optional fields on the one Settings row (not indexed). Backups never contain them, and a restore keeps this phone's own values.
- All date math uses the phone's local time zone and date-fns (`addDays`, `atTime`, `differenceInCalendarDays`). Reminder times go to the server as ISO UTC strings. Never call `format()` / `toISOString()` on a date that might be invalid; check `isValid` first.
- **Permission inside the tap:** "Turn on notifications" calls `Notification.requestPermission()` before any other `await` in the click handler. iOS only shows the prompt while the tap is being handled.
- Every push shows a notification (iOS revokes web apps whose pushes show nothing). The service worker never skips `showNotification`.
- Every one-tap action is guarded against double taps (an in-flight ref set before the first `await`, and `disabled` buttons). Every failure shows an inline `role="alert"` message; success notes use `role="status"` (spec §11).
- Text inputs stay at 16px. Plan 4 adds no inputs.
- Layering: `src/domain/` imports only `date-fns` and other `src/domain/` files. `src/lib/` has no React and no DB (type-only imports from `src/domain/` are fine). `src/ui/` never imports `src/db/`. Features may import all of them. `server/` imports nothing from `src/`.
- Privacy: the server stores only the device id, the push subscription, the time zone and the upcoming reminder titles/texts/times/routes. The server never logs endpoints, keys, reminder texts or full device ids (at most 6 characters).
- Tests pass a fixed `now` where a component takes one. A test that stubs anything (`Notification`, `PushManager`, `navigator.serviceWorker`, `fetch`, `navigator.userAgent`) restores it in `afterEach` (`unmockPush()`, `vi.unstubAllGlobals()`, `vi.restoreAllMocks()`, `delete navigator.<prop>`). **A test that starts async work waits for it to finish** (`findBy…`, `vi.waitFor` until the button is enabled again or the request count is reached) before it ends. Components with background work (`NotificationsCard`, `PushSync`) ignore results after unmount. This is the class of bug that broke CI before (Plan 2 and the Plan 3 ledger).
- jsdom has no service workers, no Push API and no Notification API: tests use `mockPush()` / `mockPushServer()` from `src/test/push.ts` (Task 7). Server tests run in the node environment with temp folders under `os.tmpdir()`, removed in `afterEach`.
- Windows file names are case-insensitive: never create two files in one folder whose names differ only in case.
- Commits: small and frequent, conventional style (`feat:`, `fix:`, `test:`, `chore:`). Every commit message ends with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Run `npm test` (app **and** server suites) and `npm run typecheck` before every commit. Both must pass.
- **Do not push, and do no server work.** Implementers commit on their branch only. The controller merges to `main`, deploys the push service over SSH (Task 11) and only then pushes as the **JosephSester** account (`GH_TOKEN="$(gh auth token --user JosephSester)" git push`, Git Bash), which deploys the app to GitHub Pages.

## File Structure (new and changed in Plan 4)

```
package.json                           test = test:app + test:server
vite.config.ts                         test.exclude server/**; workbox.importScripts ['push-sw.js']
.github/workflows/deploy.yml           + npm ci --prefix server --omit=dev (checks the server lockfile)
.gitignore                             + server/data/
server/                                the push service (deployed to /opt/reptender-push)
  package.json, package-lock.json      "type": "module", web-push@3.6.7
  vitest.config.js                     node environment, test/**/*.test.js
  src/validate.js                      device id, subscription, reminder list, PUT body; LIMITS, PUSH_HOSTS
  src/store.js                         JSON state file, atomic ordered saves, corrupt file moved aside
  src/scheduler.js                     upsertDevice, createScheduler().tick(): send due, mark sent, stale, gone, idle
  src/push.js                          createSender(webpush, keys) → 'ok' | 'gone' | 'retry' | 'failed'
  src/app.js                           HTTP API: CORS, routes, body limit, device cap
  src/main.js                          entry: env, store, scheduler every 60 s, server on 127.0.0.1:8787
  deploy/reptender-push.service        systemd unit (dedicated user, hardening)
  test/*.test.js                       validate, store, scheduler, push, app
public/push-sw.js                      push + notificationclick handlers (importScripts)
public/icons/badge.svg, badge-96.png   monochrome notification badge (Android status bar)
scripts/make-icons.mjs                 + renders badge-96.png
src/
  env.d.ts                             + ImportMetaEnv.VITE_PUSH_SERVER_URL
  domain/types.ts                      Settings + pushDeviceId?, pushEnabled?
  domain/pushReminders.ts              PushReminder, VetSource, buildPushReminders (next 14 days)
  db/settings.ts                       DeviceSettings, withoutDeviceSettings, deviceSettings
  db/backup.ts                         export leaves the push fields out; restore keeps this phone's
  lib/pushApi.ts                       PUSH_SERVER_URL, PushApiError, fetchVapidKey, putDevice, deleteDevice, sendTestPush, timeZone
  lib/pushClient.ts                    pushSupport, isIos, isStandalone, notificationPermission, pushRegistration,
                                       currentPushSubscription, subscribePush, urlBase64ToBytes, newDeviceId
  features/push/pushActions.ts         turnOnPush, turnOffPush, sendTestNotification, PushError, pushErrorText, BLOCKED_TEXT
  features/push/NotificationsCard.tsx  Settings → Notifications
  features/push/pushSources.ts         loadVetSources / useVetSources
  features/push/PushSync.tsx           root-level sync of the reminder list (debounced, foreground, online)
  features/push/NotificationOpen.tsx   navigates when the service worker reports a tapped notification
  features/settings/SettingsScreen.tsx + <NotificationsCard />
  app/App.tsx                          + <PushSync />, <NotificationOpen />
  test/push.ts                         mockPush / unmockPush / mockPushServer (test helper)
docs/iphone-checklist.md               + checks 26–32 (both phones)
```
Tests sit next to their source as `*.test.ts(x)`; `src/app/pushSw.test.ts` tests `public/push-sw.js`. Server tests sit in `server/test/`.

**Plan steps that edit part of a file** say "In `<file>`, replace" followed by the exact old text and the new text. The old text appears exactly once in the file at that point of the plan. All other steps give whole files. `server/package-lock.json` and `public/icons/badge-96.png` are generated by the commands in their steps.

---

### Task 1: Push service package, input validation, test wiring and CI

The push service lives in `server/` with its own `package.json` (ES modules, one dependency `web-push@3.6.7`, exact). It is plain JavaScript so the VPS runs it with `node src/main.js`, no build step. Its tests use the app's Vitest through `server/vitest.config.js` (node environment), started from the root with `npm run test:server`; `npm test` now runs the app suite and then the server suite, so every later "run everything" step and CI cover both. The root Vite config must stop picking up `server/**` tests (they would run in jsdom). CI also runs `npm ci --prefix server --omit=dev`, exactly what the server runs, so a broken lockfile fails the deploy before it reaches the VPS.

This task adds the validation module: every byte the API accepts goes through it. The device id is the only credential (128 random bits, 32 hex digits), so its format is strict. Subscription endpoints are limited to the browsers' push services, so the server can never be used to send requests elsewhere.

**Files:**
- Create: `server/package.json`, `server/package-lock.json` (generated), `server/vitest.config.js`, `server/src/validate.js`
- Modify: `package.json` (scripts), `vite.config.ts` (test exclude), `.github/workflows/deploy.yml`
- Test: `server/test/validate.test.js`

**Interfaces:**
- Consumes: nothing from `src/`
- Produces (`server/src/validate.js`):
  - `class ValidationError extends Error`
  - `LIMITS` (`maxBodyBytes: 131072, maxReminders: 200, maxReminderId: 120, maxTitle: 120, maxBody: 240, maxUrl: 200, maxEndpoint: 1024, maxTz: 64`)
  - `PUSH_HOSTS` (`fcm.googleapis.com`, `push.apple.com`, `push.services.mozilla.com`, `notify.windows.com`; subdomains allowed)
  - `isDeviceId(id): boolean` (`^[0-9a-f]{32}$`)
  - `validateSubscription(v) → { endpoint, keys: { p256dh, auth } }`
  - `validateReminders(v) → [{ id, at (ISO UTC), title, body ('' default), url ('#/' default) }]` sorted by `at`
  - `validateDevicePut(v) → { subscription, reminders, tz }`
  - Root scripts: `npm test` = `npm run test:app && npm run test:server`; `test:app` = `vitest run`; `test:server` = `vitest run --root server`

- [ ] **Step 1: Create `server/package.json`**

```json
{
  "name": "reptender-push",
  "private": true,
  "version": "1.0.0",
  "description": "Sends RepTender reminders as Web Push notifications.",
  "type": "module",
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "start": "node src/main.js"
  },
  "dependencies": {
    "web-push": "3.6.7"
  }
}
```

- [ ] **Step 2: Install the push service dependency (creates `server/package-lock.json`)**

Run: `npm install --prefix server`
Expected: `added 17 packages` (web-push and its dependencies), `found 0 vulnerabilities`. `server/package-lock.json` now exists; `server/node_modules/` is ignored by the root `.gitignore` (`node_modules/` matches at any depth). `npm ls --prefix server` prints `reptender-push@1.0.0` → `web-push@3.6.7`.

- [ ] **Step 3: Create `server/vitest.config.js`**

```js
// The push service's tests run with the app's Vitest (a root devDependency): `npm run test:server` from the repo root.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.js'],
  },
});
```

- [ ] **Step 4: In `package.json`, replace**

```json
    "test": "vitest run",
```

with:

```json
    "test": "npm run test:app && npm run test:server",
    "test:app": "vitest run",
    "test:server": "vitest run --root server",
```

- [ ] **Step 5: In `vite.config.ts`, replace**

```ts
import { defineConfig } from 'vite';
```

with:

```ts
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
```

- [ ] **Step 6: In `vite.config.ts`, replace**

```ts
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
```

with:

```ts
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // The push service (server/) has its own Vitest config: `npm run test:server`.
    exclude: [...configDefaults.exclude, 'server/**'],
  },
```

- [ ] **Step 7: In `.github/workflows/deploy.yml`, replace**

```yaml
      - run: npm ci
      - run: npm test
```

with:

```yaml
      - run: npm ci
      # The push service (server/): checks its lockfile installs the way the server runs it.
      - run: npm ci --prefix server --omit=dev
      - run: npm test
```

- [ ] **Step 8: Write the failing tests in `server/test/validate.test.js`**

```js
import { describe, expect, it } from 'vitest';
import { isDeviceId, LIMITS, validateDevicePut, validateReminders, validateSubscription } from '../src/validate.js';

const P256DH = 'B'.repeat(87);
const AUTH = 'A'.repeat(22);
const sub = (endpoint = 'https://fcm.googleapis.com/fcm/send/abc123') => ({ endpoint, expirationTime: null, keys: { p256dh: P256DH, auth: AUTH } });
const reminder = (over = {}) => ({ id: 'feed:pet-1:2026-11-23T00:00:00.000Z', at: '2026-11-23T00:00:00.000Z', title: 'Feed Noodle · 1 Pinky mouse', body: 'Tap to log the feeding.', url: '#/pets/pet-1', ...over });

describe('device ids', () => {
  it('are 32 lowercase hex digits', () => {
    expect(isDeviceId('0123456789abcdef0123456789abcdef')).toBe(true);
    expect(isDeviceId('0123456789ABCDEF0123456789ABCDEF')).toBe(false);
    expect(isDeviceId('0123456789abcdef')).toBe(false);
    expect(isDeviceId('../../etc/passwd')).toBe(false);
    expect(isDeviceId('__proto__')).toBe(false);
    expect(isDeviceId(undefined)).toBe(false);
  });
});

describe('subscriptions', () => {
  it('keeps only the endpoint and keys of a known push service', () => {
    expect(validateSubscription(sub())).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: P256DH, auth: AUTH } });
    expect(validateSubscription(sub('https://web.push.apple.com/QAbc')).endpoint).toBe('https://web.push.apple.com/QAbc');
    expect(validateSubscription(sub('https://updates.push.services.mozilla.com/wpush/v2/x')).endpoint).toContain('mozilla');
    expect(validateSubscription(sub('https://wns2-par02p.notify.windows.com/w/?token=x')).endpoint).toContain('windows');
  });

  it('refuses any other host, http, ports and credentials', () => {
    for (const endpoint of [
      'http://fcm.googleapis.com/fcm/send/x',
      'https://evil.example/fcm.googleapis.com',
      'https://fcm.googleapis.com.evil.example/x',
      'https://notfcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://127.0.0.1/x',
      'not a url',
      `https://fcm.googleapis.com/${'x'.repeat(LIMITS.maxEndpoint)}`,
    ]) {
      expect(() => validateSubscription(sub(endpoint)), endpoint).toThrow('subscription.endpoint');
    }
  });

  it('checks the keys', () => {
    expect(() => validateSubscription({ endpoint: 'https://fcm.googleapis.com/x' })).toThrow('subscription.keys');
    expect(() => validateSubscription({ ...sub(), keys: { p256dh: 'short', auth: AUTH } })).toThrow('subscription.keys');
    expect(() => validateSubscription({ ...sub(), keys: { p256dh: P256DH, auth: 'no spaces allowed!!' } })).toThrow('subscription.keys');
    expect(() => validateSubscription(null)).toThrow('subscription is missing');
  });
});

describe('reminders', () => {
  it('normalizes times, fills defaults and sorts by time', () => {
    const list = validateReminders([
      reminder({ id: 'b', at: '2026-11-24T09:00:00+01:00' }),
      { id: 'a', at: '2026-11-23T08:00:00.000Z', title: 'Mist · All pets' },
    ]);
    expect(list).toEqual([
      { id: 'a', at: '2026-11-23T08:00:00.000Z', title: 'Mist · All pets', body: '', url: '#/' },
      { ...reminder({ id: 'b' }), at: '2026-11-24T08:00:00.000Z' },
    ]);
  });

  it('rejects bad fields, duplicates and too many', () => {
    expect(() => validateReminders('x')).toThrow('reminders must be a list');
    expect(() => validateReminders([reminder({ id: 'has space' })])).toThrow('reminders[0].id');
    expect(() => validateReminders([reminder({ id: 'x'.repeat(LIMITS.maxReminderId + 1) })])).toThrow('reminders[0].id');
    expect(() => validateReminders([reminder({ at: 'tomorrow' })])).toThrow('reminders[0].at');
    expect(() => validateReminders([reminder({ title: '  ' })])).toThrow('reminders[0].title');
    expect(() => validateReminders([reminder({ title: 'x'.repeat(LIMITS.maxTitle + 1) })])).toThrow('reminders[0].title');
    expect(() => validateReminders([reminder({ body: 'x'.repeat(LIMITS.maxBody + 1) })])).toThrow('reminders[0].body');
    expect(() => validateReminders([reminder({ url: 'https://evil.example/' })])).toThrow('reminders[0].url');
    expect(() => validateReminders([reminder({ url: '#/pets/<script>' })])).toThrow('reminders[0].url');
    expect(() => validateReminders([reminder(), reminder()])).toThrow('unique');
    const many = Array.from({ length: LIMITS.maxReminders + 1 }, (_, i) => reminder({ id: `r${i}` }));
    expect(() => validateReminders(many)).toThrow(`at most ${LIMITS.maxReminders}`);
    expect(validateReminders(many.slice(1))).toHaveLength(LIMITS.maxReminders);
  });
});

describe('PUT body', () => {
  it('accepts a subscription, reminders and a time zone', () => {
    const put = validateDevicePut({ subscription: sub(), reminders: [reminder()], tz: 'America/New_York', extra: 'ignored' });
    expect(put).toEqual({ subscription: validateSubscription(sub()), reminders: [reminder()], tz: 'America/New_York' });
    expect(validateDevicePut({ subscription: sub(), reminders: [] }).tz).toBeUndefined();
  });

  it('rejects anything else', () => {
    expect(() => validateDevicePut([])).toThrow('body must be a JSON object');
    expect(() => validateDevicePut({ subscription: sub() })).toThrow('reminders must be a list');
    expect(() => validateDevicePut({ subscription: sub(), reminders: [], tz: 5 })).toThrow('tz');
  });
});
```

- [ ] **Step 9: Run them and confirm they fail**

Run: `npm run test:server`
Expected: FAIL: `Error: Cannot find module '../src/validate.js' imported from …/server/test/validate.test.js` (1 failed suite, no tests run).

- [ ] **Step 10: Create `server/src/validate.js`**

```js
/** Input checks for the push API. Each validator returns a clean copy of the input or throws ValidationError. */
export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

export const LIMITS = Object.freeze({
  maxBodyBytes: 128 * 1024,
  maxReminders: 200,
  maxReminderId: 120,
  maxTitle: 120,
  maxBody: 240,
  maxUrl: 200,
  maxEndpoint: 1024,
  maxTz: 64,
});

/** Push services the browsers use: Chrome/Android, Safari/iOS, Firefox, Edge. The server never contacts anything else. */
export const PUSH_HOSTS = Object.freeze(['fcm.googleapis.com', 'push.apple.com', 'push.services.mozilla.com', 'notify.windows.com']);

const DEVICE_ID = /^[0-9a-f]{32}$/;
const REMINDER_ID = /^[A-Za-z0-9:._-]+$/;
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;
const APP_URL = /^#\/[A-Za-z0-9/_-]*$/;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A device id is 128 random bits from the phone, as 32 lowercase hex digits. It is also the device's secret. */
export const isDeviceId = (id) => typeof id === 'string' && DEVICE_ID.test(id);

const isPushHost = (host) => PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

const isKey = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max && BASE64URL.test(v);

/** PushSubscription.toJSON() from the browser. Only the endpoint and the two keys are kept. */
export function validateSubscription(v) {
  if (!isObject(v)) throw new ValidationError('subscription is missing');
  const { endpoint, keys } = v;
  if (typeof endpoint !== 'string' || endpoint.length > LIMITS.maxEndpoint) {
    throw new ValidationError('subscription.endpoint is not valid');
  }
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new ValidationError('subscription.endpoint is not valid');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !isPushHost(url.hostname)) {
    throw new ValidationError('subscription.endpoint is not a known push service');
  }
  if (!isObject(keys) || !isKey(keys.p256dh, 64, 128) || !isKey(keys.auth, 16, 44)) {
    throw new ValidationError('subscription.keys are not valid');
  }
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

function validateReminder(v, i) {
  const where = `reminders[${i}]`;
  if (!isObject(v)) throw new ValidationError(`${where} is not an object`);
  const { id, at, title, body = '', url = '#/' } = v;
  if (typeof id !== 'string' || id.length === 0 || id.length > LIMITS.maxReminderId || !REMINDER_ID.test(id)) {
    throw new ValidationError(`${where}.id is not valid`);
  }
  const ms = typeof at === 'string' && at.length <= 40 ? Date.parse(at) : Number.NaN;
  if (!Number.isFinite(ms)) throw new ValidationError(`${where}.at is not a date`);
  if (typeof title !== 'string' || title.trim() === '' || title.length > LIMITS.maxTitle) {
    throw new ValidationError(`${where}.title is not valid`);
  }
  if (typeof body !== 'string' || body.length > LIMITS.maxBody) throw new ValidationError(`${where}.body is not valid`);
  if (typeof url !== 'string' || url.length > LIMITS.maxUrl || !APP_URL.test(url)) {
    throw new ValidationError(`${where}.url is not valid`);
  }
  return { id, at: new Date(ms).toISOString(), title, body, url };
}

/** The upcoming reminders, sorted by time. Ids must be unique. */
export function validateReminders(v) {
  if (!Array.isArray(v)) throw new ValidationError('reminders must be a list');
  if (v.length > LIMITS.maxReminders) throw new ValidationError(`at most ${LIMITS.maxReminders} reminders`);
  const list = v.map(validateReminder);
  const ids = new Set(list.map((r) => r.id));
  if (ids.size !== list.length) throw new ValidationError('reminder ids must be unique');
  return list.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

/** PUT /api/devices/:id body: { subscription, reminders, tz? }. */
export function validateDevicePut(v) {
  if (!isObject(v)) throw new ValidationError('body must be a JSON object');
  const subscription = validateSubscription(v.subscription);
  const reminders = validateReminders(v.reminders);
  if (v.tz !== undefined && (typeof v.tz !== 'string' || v.tz.length > LIMITS.maxTz)) {
    throw new ValidationError('tz is not valid');
  }
  return { subscription, reminders, tz: v.tz };
}
```

- [ ] **Step 11: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0: the app suite (`test:app`) as before, then `test:server` with 1 file and 8 tests.

- [ ] **Step 12: Commit**

```bash
git add -A
git commit -m "feat: add the push service package with input validation

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Push service state file and scheduler

State is one JSON file (a handful of phones; no database). Saves write a temp file and rename it over the old one, one at a time in call order, so a crash or two quick requests never leave a half-written or stale file. A file that can't be read is moved aside and the service starts empty (the phones re-send on their next sync).

The scheduler sends each reminder once when its time comes. "Sent" marks are kept per device (and saved), so a phone that re-sends the same list, or a restart, never repeats a reminder. A reminder more than 12 hours late (the service was down) is skipped rather than sent: a stale "Vet in 2 hours" is wrong, and a missed feeding still gets its next-morning follow-up. The sender's answer decides what happens next: `'gone'` (404/410) removes the device, `'retry'` tries again next tick, `'failed'` gives up on that reminder. A phone that hasn't synced for 60 days is forgotten. Tests use a fake clock and a stubbed sender; nothing real is sent.

**Files:**
- Create: `server/src/store.js`, `server/src/scheduler.js`
- Test: `server/test/store.test.js`, `server/test/scheduler.test.js`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `server/src/store.js`: `openStore(file, log?) → Promise<{ get(id), put(id, device), remove(id): boolean, entries(): [id, device][], size(): number, save(): Promise<void> }>`
  - `server/src/scheduler.js`: `TICK_MS = 60_000`, `STALE_MS` (12 h), `SENT_KEEP_MS` (2 days), `DEVICE_IDLE_MS` (60 days); `upsertDevice(store, id, { subscription, reminders, tz }, nowMs)` (keeps `sent` and `createdAt`); `notificationFor(reminder) → { title, body, url, tag }`; `createScheduler({ store, send, now?, log? }) → { tick(): Promise<{ sent: number, skipped: boolean }> }` where `send(subscription, payload)` resolves to `'ok' | 'gone' | 'retry' | 'failed'`
  - Device record: `{ subscription: { endpoint, keys }, reminders, tz, sent: { [reminderId]: sentAtMs }, createdAt, updatedAt }`

- [ ] **Step 1: Write the failing tests in `server/test/store.test.js`**

```js
import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';

let dir;
let file;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'reptender-push-'));
  file = path.join(dir, 'data', 'state.json');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const device = (n) => ({ subscription: { endpoint: `https://fcm.googleapis.com/${n}`, keys: { p256dh: 'p', auth: 'a' } }, reminders: [], sent: {}, createdAt: n, updatedAt: n });

it('starts empty, creating the data folder', async () => {
  const store = await openStore(file);
  expect(store.size()).toBe(0);
  expect(store.entries()).toEqual([]);
  expect(await readdir(path.dirname(file))).toEqual([]);
});

it('keeps devices across a restart', async () => {
  const store = await openStore(file);
  store.put('a'.repeat(32), device(1));
  store.put('b'.repeat(32), device(2));
  await store.save();
  expect(store.remove('b'.repeat(32))).toBe(true);
  expect(store.remove('c'.repeat(32))).toBe(false);
  await store.save();

  const again = await openStore(file);
  expect(again.size()).toBe(1);
  expect(again.get('a'.repeat(32))).toEqual(device(1));
  expect(again.get('b'.repeat(32))).toBeUndefined();
  expect(again.get('constructor')).toBeUndefined();
  expect(await readdir(path.dirname(file))).toEqual(['state.json']); // no temp file left behind
});

it('writes overlapping saves in order, so the last state wins', async () => {
  const store = await openStore(file);
  const saves = [];
  for (let i = 0; i < 5; i++) {
    store.put('a'.repeat(32), device(i));
    saves.push(store.save());
  }
  await Promise.all(saves);
  expect(JSON.parse(await readFile(file, 'utf8')).devices['a'.repeat(32)].updatedAt).toBe(4);
});

it('moves an unreadable file aside and starts empty', async () => {
  const store = await openStore(file);
  await store.save();
  await writeFile(file, '{ not json');
  const logs = [];
  const again = await openStore(file, (line) => logs.push(line));
  expect(again.size()).toBe(0);
  expect(logs).toEqual([expect.stringContaining('state file unreadable')]);
  const names = await readdir(path.dirname(file));
  expect(names).toHaveLength(1);
  expect(names[0]).toMatch(/^state\.json\.corrupt-\d+$/);
});
```

- [ ] **Step 2: Write the failing tests in `server/test/scheduler.test.js`**

```js
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';
import { createScheduler, DEVICE_IDLE_MS, SENT_KEEP_MS, STALE_MS, upsertDevice } from '../src/scheduler.js';

const MIN = 60_000;
const T0 = Date.parse('2026-11-22T18:00:00.000Z');
const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const sub = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'p', auth: 'a' } });
const reminder = (id, atMs) => ({ id, at: new Date(atMs).toISOString(), title: `Title ${id}`, body: `Body ${id}`, url: '#/pets/p1' });

let dir;
let store;
let clock;
let calls;
let results;

/** A stubbed web-push sender: records each call and answers from `results` (default 'ok'). */
const send = async (subscription, payload) => {
  calls.push({ endpoint: subscription.endpoint, payload });
  return results.shift() ?? 'ok';
};

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'reptender-push-'));
  store = await openStore(path.join(dir, 'state.json'));
  clock = T0;
  calls = [];
  results = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const scheduler = () => createScheduler({ store, send, now: () => clock });

describe('tick', () => {
  it('sends each reminder once, when its time comes', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0 + MIN), reminder('r2', T0 + 10 * MIN)], tz: 'UTC' }, clock);
    const s = scheduler();
    expect(await s.tick()).toEqual({ sent: 0, skipped: false });
    clock = T0 + MIN;
    expect(await s.tick()).toEqual({ sent: 1, skipped: false });
    expect(calls).toEqual([{ endpoint: sub('a').endpoint, payload: { title: 'Title r1', body: 'Body r1', url: '#/pets/p1', tag: 'r1' } }]);
    clock = T0 + 2 * MIN;
    await s.tick();
    expect(calls).toHaveLength(1);
    clock = T0 + 11 * MIN;
    await s.tick();
    expect(calls.map((c) => c.payload.tag)).toEqual(['r1', 'r2']);
  });

  it('does not resend after the phone re-sends the same list, even across a restart', async () => {
    const list = [reminder('r1', T0)];
    upsertDevice(store, A, { subscription: sub('a'), reminders: list }, clock);
    await scheduler().tick();
    clock += MIN;
    store = await openStore(path.join(dir, 'state.json')); // restart: only what was saved is left
    upsertDevice(store, A, { subscription: sub('a2'), reminders: list }, clock);
    await scheduler().tick();
    expect(calls).toHaveLength(1);
  });

  it('skips reminders that are too old and forgets old sent marks', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('old', T0 - STALE_MS - MIN), reminder('recent', T0 - STALE_MS + MIN)] }, clock);
    await scheduler().tick();
    expect(calls.map((c) => c.payload.tag)).toEqual(['recent']);
    expect(Object.keys(store.get(A).sent).sort()).toEqual(['old', 'recent']);
    clock = T0 + SENT_KEEP_MS + MIN;
    store.get(A).updatedAt = clock; // still syncing
    store.get(A).reminders = [];
    await scheduler().tick();
    expect(store.get(A).sent).toEqual({});
  });

  it('removes a device whose subscription is gone (404/410) and keeps the others', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0), reminder('r2', T0)] }, clock);
    upsertDevice(store, B, { subscription: sub('b'), reminders: [reminder('r1', T0)] }, clock);
    results = ['gone', 'ok'];
    const logs = [];
    await createScheduler({ store, send, now: () => clock, log: (l) => logs.push(l) }).tick();
    expect(store.get(A)).toBeUndefined();
    expect(Object.keys(store.get(B).sent)).toEqual(['r1']);
    expect(calls.map((c) => c.endpoint)).toEqual([sub('a').endpoint, sub('b').endpoint]);
    expect(logs).toEqual(['device aaaaaa… unsubscribed, removed']);
    expect(logs.join(' ')).not.toContain('fcm.googleapis.com'); // never log subscription details
    const reopened = await openStore(path.join(dir, 'state.json'));
    expect(reopened.get(A)).toBeUndefined();
  });

  it('retries a temporary failure next tick, and gives up on a refused message', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0), reminder('r2', T0)] }, clock);
    results = ['retry', 'failed'];
    const s = scheduler();
    expect((await s.tick()).sent).toBe(0);
    expect(Object.keys(store.get(A).sent)).toEqual(['r2']);
    clock += MIN;
    expect((await s.tick()).sent).toBe(1);
    expect(calls.map((c) => c.payload.tag)).toEqual(['r1', 'r2', 'r1']);
  });

  it('forgets a phone that stopped syncing', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [] }, clock);
    clock = T0 + DEVICE_IDLE_MS + MIN;
    await scheduler().tick();
    expect(store.size()).toBe(0);
  });

  it('never runs two ticks at once', async () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0)] }, clock);
    let release;
    const slow = () => new Promise((resolve) => { release = () => resolve('ok'); });
    const s = createScheduler({ store, send: slow, now: () => clock });
    const first = s.tick();
    expect(await s.tick()).toEqual({ sent: 0, skipped: true });
    await vi.waitFor(() => expect(release).toBeDefined());
    release();
    expect(await first).toEqual({ sent: 1, skipped: false });
  });
});

describe('upsertDevice', () => {
  it('replaces the list and subscription but keeps sent marks and createdAt', () => {
    upsertDevice(store, A, { subscription: sub('a'), reminders: [reminder('r1', T0)], tz: 'UTC' }, T0);
    store.get(A).sent.r1 = T0;
    upsertDevice(store, A, { subscription: sub('a2'), reminders: [], tz: 'Europe/Berlin' }, T0 + MIN);
    expect(store.get(A)).toEqual({ subscription: sub('a2'), reminders: [], tz: 'Europe/Berlin', sent: { r1: T0 }, createdAt: T0, updatedAt: T0 + MIN });
  });
});
```

- [ ] **Step 3: Run them and confirm they fail**

Run: `npm run test:server`
Expected: FAIL: `store.test.js` and `scheduler.test.js` both fail with `Cannot find module '../src/store.js'`; the 8 validation tests still pass.

- [ ] **Step 4: Create `server/src/store.js`**

```js
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * All state lives in one JSON file: { version: 1, devices: { [deviceId]: Device } }, where
 * Device = { subscription, reminders, tz?, sent: { [reminderId]: sentAtMs }, createdAt, updatedAt }.
 * A save writes a temp file and renames it over the old one, so a crash never leaves half a file.
 * Saves run one at a time, in call order; each writes the state as it was when save() was called.
 */
export async function openStore(file, log = () => {}) {
  await mkdir(path.dirname(file), { recursive: true });
  let devices = {};
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    if (typeof parsed?.devices === 'object' && parsed.devices !== null) devices = parsed.devices;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // Unreadable file: keep it for inspection and start empty. Phones re-send everything on their next sync.
      const aside = `${file}.corrupt-${Date.now()}`;
      await rename(file, aside);
      log(`state file unreadable, moved to ${aside}`);
    }
  }

  let queue = Promise.resolve();
  function save() {
    const data = JSON.stringify({ version: 1, devices });
    const run = queue.then(async () => {
      const tmp = `${file}.tmp`;
      await writeFile(tmp, data, { mode: 0o600 });
      await rename(tmp, file);
    });
    queue = run.catch(() => {});
    return run;
  }

  return {
    get: (id) => (Object.hasOwn(devices, id) ? devices[id] : undefined),
    put(id, device) {
      devices[id] = device;
    },
    remove(id) {
      const had = Object.hasOwn(devices, id);
      delete devices[id];
      return had;
    },
    entries: () => Object.entries(devices),
    size: () => Object.keys(devices).length,
    save,
  };
}
```

- [ ] **Step 5: Create `server/src/scheduler.js`**

```js
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How often the scheduler looks for due reminders. */
export const TICK_MS = MINUTE;
/** A reminder this late (the server was down) is skipped instead of sent: the app's next-morning follow-up covers feedings. */
export const STALE_MS = 12 * HOUR;
/** "Already sent" marks are kept this long, so a phone that re-sends a recent reminder never gets it twice. */
export const SENT_KEEP_MS = 2 * DAY;
/** A phone that hasn't synced for this long is forgotten (its list ran out long ago). Its next sync adds it back. */
export const DEVICE_IDLE_MS = 60 * DAY;

/** Replaces a device's subscription and reminder list. Its "already sent" marks survive the update. */
export function upsertDevice(store, id, { subscription, reminders, tz }, nowMs) {
  const old = store.get(id);
  store.put(id, { subscription, reminders, tz, sent: old?.sent ?? {}, createdAt: old?.createdAt ?? nowMs, updatedAt: nowMs });
}

/** What the service worker receives (public/push-sw.js). */
export const notificationFor = (r) => ({ title: r.title, body: r.body, url: r.url, tag: r.id });

const shortId = (id) => `${id.slice(0, 6)}…`;

/**
 * Sends every reminder whose time has come and that wasn't sent yet. `send(subscription, payload)` resolves to
 * 'ok', 'gone' (the subscription is dead: forget the device), 'retry' (try again next tick) or 'failed' (give up).
 */
export function createScheduler({ store, send, now = Date.now, log = () => {} }) {
  let running = false;

  async function tick() {
    if (running) return { sent: 0, skipped: true };
    running = true;
    try {
      const t = now();
      let sent = 0;
      let changed = false;
      for (const [id, device] of store.entries()) {
        if (t - device.updatedAt > DEVICE_IDLE_MS) {
          store.remove(id);
          changed = true;
          log(`device ${shortId(id)} idle, removed`);
          continue;
        }
        for (const [rid, at] of Object.entries(device.sent)) {
          if (t - at > SENT_KEEP_MS) {
            delete device.sent[rid];
            changed = true;
          }
        }
        for (const r of device.reminders) {
          const at = Date.parse(r.at);
          if (at > t || Object.hasOwn(device.sent, r.id)) continue;
          if (t - at > STALE_MS) {
            device.sent[r.id] = t; // too late to be useful: never send it
            changed = true;
            continue;
          }
          const result = await send(device.subscription, notificationFor(r));
          if (result === 'gone') {
            store.remove(id);
            changed = true;
            log(`device ${shortId(id)} unsubscribed, removed`);
            break;
          }
          if (result === 'retry') continue;
          if (result === 'failed') log(`device ${shortId(id)} reminder refused by the push service`);
          else sent += 1;
          device.sent[r.id] = t;
          changed = true;
        }
      }
      if (changed) await store.save();
      return { sent, skipped: false };
    } finally {
      running = false;
    }
  }

  return { tick };
}
```

- [ ] **Step 6: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0 (server: 3 files, 20 tests).

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: store push devices in a JSON file and send due reminders once

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Push service HTTP API, Web Push sender, entry point and systemd unit

`createApp` is a plain `node:http` handler. CORS allows the app's origin plus the two local origins; a browser call from anywhere else gets 403, and a call without an `Origin` header (curl on the server) is allowed. `PUT` needs `application/json` (which also makes browsers send a preflight), a body of at most 128 KB, a valid device id and a valid body; a new device beyond 50 gets 503. The test route sends through the same sender as the scheduler and maps `'gone'` to 410 (and forgets the device). `createSender` wraps the `web-push` module, passed in so tests never need it (or the network); it never rejects and never logs, because `web-push` errors carry the endpoint. `main.js` wires it together from environment variables (systemd reads them from `/etc/reptender-push.env`) and listens on `127.0.0.1:8787` only. The systemd unit is part of the repo so the controller can copy it as is (Task 11).

**Files:**
- Create: `server/src/push.js`, `server/src/app.js`, `server/src/main.js`, `server/deploy/reptender-push.service`
- Modify: `.gitignore` (`server/data/`: the default data folder of a local run)
- Test: `server/test/push.test.js`, `server/test/app.test.js`

**Interfaces:**
- Consumes: `validateDevicePut`, `isDeviceId`, `LIMITS`, `ValidationError` (Task 1); `openStore` (only in tests and `main.js`), `upsertDevice`, `createScheduler`, `TICK_MS` (Task 2)
- Produces:
  - `server/src/push.js`: `TTL_SECONDS = 21600`; `createSender(webpush, { publicKey, privateKey, subject }) → send(subscription, payload)`
  - `server/src/app.js`: `MAX_DEVICES = 50`; `TEST_NOTIFICATION = { title: 'RepTender', body: 'Test notification: reminders will arrive like this.', url: '#/settings', tag: 'reptender-test' }`; `createApp({ store, send, publicKey, allowedOrigins, now?, log? }) → (req, res) => Promise<void>`
  - HTTP: `GET /api/health`, `GET /api/vapid-public-key`, `PUT|DELETE /api/devices/:id`, `POST /api/devices/:id/test` (spec §4.1)
  - Environment for `main.js`: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (required), `VAPID_SUBJECT` (default `https://josephsester.github.io/RepTender/`), `HOST` (`127.0.0.1`), `PORT` (`8787`), `DATA_DIR` (`./data`), `ALLOWED_ORIGINS` (default `https://josephsester.github.io,http://localhost:5173,http://localhost:4173`)

- [ ] **Step 1: Write the failing tests in `server/test/push.test.js`**

```js
import { expect, it } from 'vitest';
import { createSender, TTL_SECONDS } from '../src/push.js';

const keys = { publicKey: 'PUBLIC', privateKey: 'PRIVATE', subject: 'https://josephsester.github.io/RepTender/' };
const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'p', auth: 'a' } };

/** A stand-in for the web-push module: records calls, fails with `status` when given one. */
function fakeWebPush(outcomes = []) {
  const calls = { vapid: [], sent: [] };
  return {
    calls,
    setVapidDetails: (...args) => calls.vapid.push(args),
    sendNotification: async (sub, body, options) => {
      calls.sent.push({ sub, body, options });
      const next = outcomes.shift();
      if (next instanceof Error) throw next;
      if (typeof next === 'number') throw Object.assign(new Error(`Received unexpected response code ${sub.endpoint}`), { statusCode: next });
      return { statusCode: 201 };
    },
  };
}

it('sets the VAPID details once and sends the payload as JSON with a TTL', async () => {
  const lib = fakeWebPush();
  const send = createSender(lib, keys);
  expect(lib.calls.vapid).toEqual([[keys.subject, 'PUBLIC', 'PRIVATE']]);
  expect(await send(subscription, { title: 'Feed Noodle', tag: 'r1' })).toBe('ok');
  expect(lib.calls.sent).toEqual([
    { sub: subscription, body: '{"title":"Feed Noodle","tag":"r1"}', options: { TTL: TTL_SECONDS, urgency: 'high', timeout: 15_000 } },
  ]);
});

it('sorts failures into gone, retry and failed', async () => {
  const lib = fakeWebPush([404, 410, 429, 500, 503, new Error('socket hang up'), 400, 403, 413]);
  const send = createSender(lib, keys);
  const results = [];
  for (let i = 0; i < 9; i++) results.push(await send(subscription, {}));
  expect(results).toEqual(['gone', 'gone', 'retry', 'retry', 'retry', 'retry', 'failed', 'failed', 'failed']);
});
```

- [ ] **Step 2: Write the failing tests in `server/test/app.test.js`**

```js
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';
import { createApp, MAX_DEVICES, TEST_NOTIFICATION } from '../src/app.js';
import { LIMITS } from '../src/validate.js';

const APP = 'https://josephsester.github.io';
const ID = '0123456789abcdef0123456789abcdef';
const NOW = Date.parse('2026-11-22T18:00:00.000Z');
const subscription = { endpoint: 'https://web.push.apple.com/QAbc', expirationTime: null, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } };
const reminder = { id: 'feed:p1:2026-11-23T00:00:00.000Z', at: '2026-11-23T00:00:00.000Z', title: 'Feed Noodle · 1 Pinky mouse', body: 'Tap to log the feeding.', url: '#/pets/p1' };

let dir;
let store;
let server;
let base;
let sent;
let sendResult;
let logs;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'reptender-push-'));
  store = await openStore(path.join(dir, 'state.json'));
  sent = [];
  sendResult = 'ok';
  logs = [];
  const send = async (sub, payload) => {
    sent.push({ sub, payload });
    return sendResult;
  };
  const handler = createApp({ store, send, publicKey: 'PUBLIC-KEY', allowedOrigins: [APP, 'http://localhost:5173'], now: () => NOW, log: (l) => logs.push(l) });
  server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

const call = (pathname, { method = 'GET', body, origin = APP, type = 'application/json' } = {}) =>
  fetch(`${base}${pathname}`, {
    method,
    headers: { ...(origin ? { Origin: origin } : {}), ...(body !== undefined ? { 'Content-Type': type } : {}) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

const put = (body, id = ID) => call(`/api/devices/${id}`, { method: 'PUT', body });

describe('CORS', () => {
  it('answers the preflight for the app and for local dev', async () => {
    for (const origin of [APP, 'http://localhost:5173']) {
      const res = await call(`/api/devices/${ID}`, { method: 'OPTIONS', origin });
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
      expect(res.headers.get('access-control-allow-methods')).toBe('GET, PUT, POST, DELETE');
      expect(res.headers.get('access-control-allow-headers')).toBe('Content-Type');
    }
  });

  it('refuses other sites, but allows calls without an Origin (curl)', async () => {
    const evil = await call('/api/vapid-public-key', { origin: 'https://evil.example' });
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
    await put({ subscription, reminders: [] });
    expect((await call(`/api/devices/${ID}`, { method: 'DELETE', origin: 'https://evil.example' })).status).toBe(403);
    expect(store.get(ID)).toBeDefined();
    const curl = await call('/api/vapid-public-key', { origin: null });
    expect(curl.status).toBe(200);
  });
});

it('GET /api/vapid-public-key and /api/health', async () => {
  const res = await call('/api/vapid-public-key');
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ publicKey: 'PUBLIC-KEY' });
  expect(await (await call('/api/health')).json()).toEqual({ ok: true });
});

describe('PUT /api/devices/:id', () => {
  it('stores the subscription and reminders, and saves them to disk', async () => {
    const res = await put({ subscription, reminders: [reminder], tz: 'America/New_York' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, reminders: 1 });
    const device = (await openStore(path.join(dir, 'state.json'))).get(ID);
    expect(device).toEqual({
      subscription: { endpoint: subscription.endpoint, keys: subscription.keys },
      reminders: [reminder], tz: 'America/New_York', sent: {}, createdAt: NOW, updatedAt: NOW,
    });
  });

  it('rejects bad ids, bad bodies and the wrong content type', async () => {
    expect((await put({ subscription, reminders: [] }, 'not-a-device')).status).toBe(400);
    expect((await put({ subscription, reminders: [] }, 'A'.repeat(32))).status).toBe(400);
    const bad = await put({ subscription: { ...subscription, endpoint: 'https://evil.example/x' }, reminders: [] });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'subscription.endpoint is not a known push service' });
    expect((await put('{ nope')).status).toBe(400);
    expect((await call(`/api/devices/${ID}`, { method: 'PUT', body: '{}', type: 'text/plain' })).status).toBe(415);
    expect(store.size()).toBe(0);
  });

  it('refuses a body over the size limit', async () => {
    const res = await put({ subscription, reminders: [], padding: 'x'.repeat(LIMITS.maxBodyBytes) });
    expect(res.status).toBe(413);
    expect(store.size()).toBe(0);
  });

  it('caps the number of devices', async () => {
    for (let i = 0; i < MAX_DEVICES; i++) expect((await put({ subscription, reminders: [] }, i.toString(16).padStart(32, '0'))).status).toBe(200);
    expect((await put({ subscription, reminders: [] }, 'f'.repeat(32))).status).toBe(503);
    expect((await put({ subscription, reminders: [reminder] }, '0'.repeat(32))).status).toBe(200); // a known phone can still update
  });
});

it('DELETE /api/devices/:id forgets the device (and is fine when it is unknown)', async () => {
  await put({ subscription, reminders: [reminder] });
  expect((await call(`/api/devices/${ID}`, { method: 'DELETE' })).status).toBe(204);
  expect(store.get(ID)).toBeUndefined();
  expect((await openStore(path.join(dir, 'state.json'))).get(ID)).toBeUndefined();
  expect((await call(`/api/devices/${ID}`, { method: 'DELETE' })).status).toBe(204);
});

describe('POST /api/devices/:id/test', () => {
  it('sends the test notification to the stored subscription', async () => {
    await put({ subscription, reminders: [] });
    const res = await call(`/api/devices/${ID}/test`, { method: 'POST' });
    expect(res.status).toBe(200);
    expect(sent).toEqual([{ sub: { endpoint: subscription.endpoint, keys: subscription.keys }, payload: TEST_NOTIFICATION }]);
  });

  it('404 for an unknown device, 410 (and forgets it) when the subscription is gone, 502 when refused', async () => {
    expect((await call(`/api/devices/${ID}/test`, { method: 'POST' })).status).toBe(404);
    await put({ subscription, reminders: [] });
    sendResult = 'failed';
    expect((await call(`/api/devices/${ID}/test`, { method: 'POST' })).status).toBe(502);
    sendResult = 'gone';
    expect((await call(`/api/devices/${ID}/test`, { method: 'POST' })).status).toBe(410);
    expect(store.get(ID)).toBeUndefined();
  });
});

it('404 for other paths and 405 for other methods', async () => {
  expect((await call('/')).status).toBe(404);
  expect((await call('/api/devices')).status).toBe(404);
  expect((await call(`/api/devices/${ID}`)).status).toBe(405);
  expect((await call(`/api/devices/${ID}/test`)).status).toBe(405);
  expect(logs).toEqual([]);
});
```

- [ ] **Step 3: Run them and confirm they fail**

Run: `npm run test:server`
Expected: FAIL: `Cannot find module '../src/app.js'` (app.test.js) and `Cannot find module '../src/push.js'` (push.test.js); the 20 earlier server tests still pass.

- [ ] **Step 4: Create `server/src/push.js`**

```js
/** How long the push service keeps a message for a phone that is offline. */
export const TTL_SECONDS = 6 * 60 * 60;

/**
 * Wraps the web-push library (passed in, so tests never need it) as `send(subscription, payload)`.
 * Resolves to 'ok', 'gone' (404/410: the subscription is dead), 'retry' (429, 5xx, network) or 'failed' (any other refusal).
 * Never rejects, and never logs: errors carry the endpoint, which is a secret.
 */
export function createSender(webpush, { publicKey, privateKey, subject }) {
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return async function send(subscription, payload) {
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), { TTL: TTL_SECONDS, urgency: 'high', timeout: 15_000 });
      return 'ok';
    } catch (err) {
      const status = err?.statusCode;
      if (status === 404 || status === 410) return 'gone';
      if (typeof status !== 'number' || status === 429 || status >= 500) return 'retry';
      return 'failed';
    }
  };
}
```

- [ ] **Step 5: Create `server/src/app.js`**

```js
import { isDeviceId, LIMITS, validateDevicePut, ValidationError } from './validate.js';
import { upsertDevice } from './scheduler.js';

/** A handful of phones use this service; the cap only stops a stranger from filling the disk. */
export const MAX_DEVICES = 50;

export const TEST_NOTIFICATION = Object.freeze({
  title: 'RepTender',
  body: 'Test notification: reminders will arrive like this.',
  url: '#/settings',
  tag: 'reptender-test',
});

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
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

/**
 * The HTTP API (node:http request handler). Browsers may only call it from `allowedOrigins`;
 * requests without an Origin header (curl on the server) are allowed.
 */
export function createApp({ store, send, publicKey, allowedOrigins, now = Date.now, log = () => {} }) {
  return async function handle(req, res) {
    const origin = req.headers.origin;
    const allowed = typeof origin === 'string' && allowedOrigins.includes(origin);
    const reply = (status, body, extra = {}) => {
      const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra };
      if (allowed) Object.assign(headers, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' });
      if (body === undefined) {
        res.writeHead(status, headers).end();
      } else {
        res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
      }
    };

    try {
      if (origin !== undefined && !allowed) throw new HttpError(403, 'origin not allowed');
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');

      if (req.method === 'OPTIONS') {
        reply(204, undefined, {
          'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        });
        return;
      }
      if (pathname === '/api/health' && req.method === 'GET') {
        reply(200, { ok: true });
        return;
      }
      if (pathname === '/api/vapid-public-key' && req.method === 'GET') {
        reply(200, { publicKey });
        return;
      }

      const match = DEVICE_PATH.exec(pathname);
      if (!match) throw new HttpError(404, 'not found');
      const [, id, test] = match;
      if (!isDeviceId(id)) throw new HttpError(400, 'device id is not valid');

      if (test) {
        if (req.method !== 'POST') throw new HttpError(405, 'use POST');
        const device = store.get(id);
        if (!device) throw new HttpError(404, 'unknown device');
        const result = await send(device.subscription, TEST_NOTIFICATION);
        if (result === 'gone') {
          store.remove(id);
          await store.save();
          throw new HttpError(410, 'this phone is no longer subscribed');
        }
        if (result !== 'ok') throw new HttpError(502, 'the push service did not take the message');
        reply(200, { ok: true });
        return;
      }

      if (req.method === 'PUT') {
        const input = validateDevicePut(await readJson(req));
        if (!store.get(id) && store.size() >= MAX_DEVICES) throw new HttpError(503, 'too many devices');
        upsertDevice(store, id, input, now());
        await store.save();
        reply(200, { ok: true, reminders: input.reminders.length });
        return;
      }
      if (req.method === 'DELETE') {
        if (store.remove(id)) await store.save();
        reply(204);
        return;
      }
      throw new HttpError(405, 'use PUT or DELETE');
    } catch (err) {
      if (err instanceof ValidationError) {
        reply(400, { error: err.message });
      } else if (err instanceof HttpError) {
        reply(err.status, { error: err.message }, err.status === 413 ? { Connection: 'close' } : {});
      } else {
        log(`request failed: ${err?.message ?? err}`);
        reply(500, { error: 'server error' });
      }
    }
  };
}
```

- [ ] **Step 6: Create `server/src/main.js`**

```js
// RepTender push service: `node src/main.js`. Settings come from the environment (systemd: /etc/reptender-push.env).
import http from 'node:http';
import path from 'node:path';
import webpush from 'web-push';
import { openStore } from './store.js';
import { createScheduler, TICK_MS } from './scheduler.js';
import { createSender } from './push.js';
import { createApp } from './app.js';

const env = process.env;
const log = (line) => console.log(line);

function required(name) {
  const value = env[name];
  if (!value) {
    console.error(`${name} is not set (see /etc/reptender-push.env)`);
    process.exit(1);
  }
  return value;
}

const publicKey = required('VAPID_PUBLIC_KEY');
const privateKey = required('VAPID_PRIVATE_KEY');
const subject = env.VAPID_SUBJECT || 'https://josephsester.github.io/RepTender/';
const host = env.HOST || '127.0.0.1';
const port = Number(env.PORT || 8787);
const dataDir = env.DATA_DIR || path.resolve('data');
const allowedOrigins = (env.ALLOWED_ORIGINS || 'https://josephsester.github.io,http://localhost:5173,http://localhost:4173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const store = await openStore(path.join(dataDir, 'state.json'), log);
const send = createSender(webpush, { publicKey, privateKey, subject });
const scheduler = createScheduler({ store, send, log });
const server = http.createServer(createApp({ store, send, publicKey, allowedOrigins, log }));
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;

const tick = () => scheduler.tick().catch((err) => log(`tick failed: ${err?.message ?? err}`));
const timer = setInterval(tick, TICK_MS);
server.listen(port, host, () => {
  log(`reptender-push listening on http://${host}:${port} (${store.size()} devices)`);
  void tick();
});

function stop() {
  clearInterval(timer);
  server.close();
  store.save().finally(() => process.exit(0));
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
```

- [ ] **Step 7: Create `server/deploy/reptender-push.service`**

```ini
[Unit]
Description=RepTender push reminders (Web Push)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=reptender-push
Group=reptender-push
WorkingDirectory=/opt/reptender-push
EnvironmentFile=/etc/reptender-push.env
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=8787
Environment=DATA_DIR=/var/lib/reptender-push
ExecStart=/usr/bin/node src/main.js
Restart=always
RestartSec=5
UMask=0077
MemoryMax=256M

# Hardening: read-only system, no home dirs, only its data folder is writable.
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/reptender-push
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
RestrictSUIDSGID=true
RestrictRealtime=true
RestrictNamespaces=true
LockPersonality=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=
SystemCallArchitectures=native

[Install]
WantedBy=multi-user.target
```

- [ ] **Step 8: In `.gitignore`, replace**

```
dev-dist/
```

with:

```
dev-dist/
server/data/
```

- [ ] **Step 9: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0 (server: 5 files, 33 tests).

- [ ] **Step 10: Run the service once on this machine (Git Bash, from the repo root)**

This checks the real `web-push` wiring end to end: keys load, the API answers, and a test send to a made-up FCM endpoint comes back as 404/410 from Google, so the service answers 410 and forgets the device. The keys are throwaway and stay in the ignored `server/data/` folder.

```bash
cd server
mkdir -p data
node -e "const k = require('web-push').generateVAPIDKeys(); console.log('VAPID_PUBLIC_KEY=' + k.publicKey); console.log('VAPID_PRIVATE_KEY=' + k.privateKey)" > data/dev.env
set -a; . data/dev.env; set +a
PORT=8787 node src/main.js &
SERVER=$!
sleep 1
curl -s http://127.0.0.1:8787/api/vapid-public-key; echo
curl -s -X PUT -H 'Content-Type: application/json' \
  -d '{"subscription":{"endpoint":"https://fcm.googleapis.com/fcm/send/fake-endpoint","keys":{"p256dh":"BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM","auth":"tBHItJI5svbpez7KI4CCXg"}},"reminders":[],"tz":"UTC"}' \
  http://127.0.0.1:8787/api/devices/0123456789abcdef0123456789abcdef; echo
curl -s -i -X POST http://127.0.0.1:8787/api/devices/0123456789abcdef0123456789abcdef/test | head -1
curl -s -X POST http://127.0.0.1:8787/api/devices/0123456789abcdef0123456789abcdef/test; echo
kill $SERVER
cat data/state.json; echo
cd ..
```

Expected, in order: `reptender-push listening on http://127.0.0.1:8787 (0 devices)`; `{"publicKey":"B…"}` (an 87-character key); `{"ok":true,"reminders":0}`; `HTTP/1.1 410 Gone` (FCM rejected the fake endpoint); `{"error":"unknown device"}` (the 410 removed it); `{"version":1,"devices":{}}`. `git status` shows nothing from `server/data/`.

- [ ] **Step 11: Commit**

```bash
git add -A
git commit -m "feat: add the push service HTTP API, Web Push sender and systemd unit

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The reminder list (domain)

`buildPushReminders` turns the same sources the Schedule tab and the badge use, plus the active pets' vet visits, into the list the phone hands to the server: everything from 10 minutes ago to 14 days ahead, sorted, at most 100. It reuses the existing rules and event builders, so a reminder's title matches the Calendar event's ("Feed Noodle · 1 Pinky mouse", "Mist · Noodle", "Vet · …" times). Each occurrence has a stable id (`kind:entity:ISO time`); logging a feeding moves the due date, so both feeding reminders change id and the stale "1 day late" disappears from the next sync. The 10-minute grace keeps a reminder that has just passed in the list, so a sync can't pull it before the server's 60 s tick has sent it (the server's "sent" marks stop it from going out twice). Text is cut to the server's limits and odd ids from an imported backup are made safe, because one invalid reminder would make the server reject the whole list.

**Files:**
- Create: `src/domain/pushReminders.ts`
- Test: `src/domain/pushReminders.test.ts`

**Interfaces:**
- Consumes: `nextFeedingDue` (`src/domain/feeding.ts`), `careNextDue` (`src/domain/care.ts`), `feedingEvent`, `careEvent`, `vetEvent` (`src/domain/reminders.ts`), `atTime` (`src/domain/dates.ts`), `FeedingSource`, `CareSource` (`src/domain/schedule.ts`)
- Produces (`src/domain/pushReminders.ts`):
  - `interface PushReminder { id: string; at: string; title: string; body: string; url: string }`
  - `interface VetSource { pet: Pick<Pet, 'id' | 'name'>; visits: readonly VetVisit[] }`
  - `PUSH_WINDOW_DAYS = 14`, `PUSH_GRACE_MINUTES = 10`, `MAX_PUSH_REMINDERS = 100`, `LATE_REMINDER_TIME = '09:00'`, `VET_EVENING_TIME = '18:00'`, `VET_HOURS_BEFORE = 2`
  - `buildPushReminders(feedings: readonly FeedingSource[], care: readonly CareSource[], vets: readonly VetSource[], now: Date): PushReminder[]`

- [ ] **Step 1: Write the failing tests in `src/domain/pushReminders.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import type { CareCompletion, CareTask, Feeding, Pet, VetVisit } from './types';
import { buildPushReminders, MAX_PUSH_REMINDERS, type PushReminder } from './pushReminders';

const now = new Date(2026, 10, 22, 12, 0); // Sun Nov 22 2026, noon
const local = (d: number, h = 0, m = 0) => new Date(2026, 10, d, h, m);
const iso = (d: number, h = 0, m = 0) => local(d, h, m).toISOString();
const base = { createdAt: iso(1, 8), updatedAt: iso(1, 8) };

const pet = (id: string, over: Partial<Pet> = {}): Pet => ({
  ...base, id, name: id, species: 'Corn Snake', sex: 'unknown', origin: 'unknown', birthDateApprox: false,
  feedingIntervalDays: 7, usualQuantity: 1, usualFoodItem: 'Pinky mouse', usualFeedTime: '18:00', habitatTargets: {}, ...over,
});
const ate = (petId: string, at: string): Feeding => ({ ...base, id: `${petId}-${at}`, petId, at, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
const task = (id: string, over: Partial<CareTask> = {}): CareTask => ({ ...base, id, name: id, intervalDays: 1, ...over });
const done = (taskId: string, at: string): CareCompletion => ({ ...base, id: `${taskId}-${at}`, taskId, at });
const visit = (id: string, petId: string, nextAppointment?: string, over: Partial<VetVisit> = {}): VetVisit => ({
  ...base, id, petId, date: '2026-11-01', photoIds: [], nextAppointment, ...over,
});

const summary = (list: PushReminder[]) => list.map((r) => [r.at, r.title]);

describe('feeding reminders', () => {
  it('reminds at the due time and once more at 09:00 the next morning', () => {
    const noodle = pet('noodle', { name: 'Noodle' });
    const list = buildPushReminders([{ pet: noodle, feedings: [ate('noodle', iso(17, 18))] }], [], [], now);
    expect(list).toEqual([
      { id: `feed:noodle:${iso(24, 18)}`, at: iso(24, 18), title: 'Feed Noodle · 1 Pinky mouse', body: 'Tap to log the feeding.', url: '#/pets/noodle' },
      { id: `late:noodle:${iso(25, 9)}`, at: iso(25, 9), title: 'Noodle is 1 day late', body: 'Feed Noodle · 1 Pinky mouse was due yesterday.', url: '#/pets/noodle' },
    ]);
  });

  it('keeps only the follow-up when the pet was due yesterday, and nothing once it is further behind', () => {
    const basil = pet('basil', { name: 'Basil', feedingIntervalDays: 3 });
    const yesterday = buildPushReminders([{ pet: basil, feedings: [ate('basil', iso(18, 18))] }], [], [], local(22, 7));
    expect(summary(yesterday)).toEqual([[iso(22, 9), 'Basil is 1 day late']]);
    expect(buildPushReminders([{ pet: basil, feedings: [ate('basil', iso(17, 18))] }], [], [], now)).toEqual([]);
  });

  it('moves with the data: a logged feeding replaces both reminders', () => {
    const noodle = pet('noodle', { name: 'Noodle' });
    const before = buildPushReminders([{ pet: noodle, feedings: [ate('noodle', iso(17, 18))] }], [], [], now);
    const after = buildPushReminders([{ pet: noodle, feedings: [ate('noodle', iso(17, 18)), ate('noodle', iso(22, 11))] }], [], [], now);
    expect(after.map((r) => r.at)).toEqual([iso(29, 18), iso(30, 9)]);
    expect(after.some((r) => before.some((b) => b.id === r.id))).toBe(false);
  });

  it('skips pets never fed, uses the push-back date, and leaves out reminders past 14 days', () => {
    const list = buildPushReminders(
      [
        { pet: pet('new'), feedings: [] },
        { pet: pet('pushed', { name: 'Pushed', nextFeedingOverride: iso(23, 18) }), feedings: [ate('pushed', iso(20, 18))] },
        { pet: pet('monthly', { feedingIntervalDays: 30 }), feedings: [ate('monthly', iso(21, 18))] },
      ],
      [], [], now,
    );
    expect(summary(list)).toEqual([[iso(23, 18), 'Feed Pushed · 1 Pinky mouse'], [iso(24, 9), 'Pushed is 1 day late']]);
  });

  it('keeps a reminder that passed under 10 minutes ago (the server may not have sent it yet)', () => {
    const noodle = pet('noodle', { name: 'Noodle' });
    const sources = [{ pet: noodle, feedings: [ate('noodle', iso(15, 18))] }];
    expect(buildPushReminders(sources, [], [], local(22, 18, 9))[0].at).toBe(iso(22, 18));
    expect(buildPushReminders(sources, [], [], local(22, 18, 10))[0].at).toBe(iso(23, 9));
  });
});

describe('care reminders', () => {
  it('reminds each occurrence in the window, at its time of day or 09:00', () => {
    const mist = task('mist', { name: 'Mist', intervalDays: 7, timeOfDay: '07:30' });
    const uvb = task('uvb', { name: 'Replace UVB bulb', intervalDays: 180 });
    const water = task('water', { name: 'Fresh water', intervalDays: 5 });
    const noodle = pet('noodle', { name: 'Noodle' });
    const list = buildPushReminders(
      [],
      [
        { task: mist, pet: noodle, completions: [done('mist', iso(20, 8))] },
        { task: uvb, completions: [done('uvb', iso(1, 9))] },
        { task: water, completions: [done('water', iso(21, 9))] },
      ],
      [], now,
    );
    expect(summary(list)).toEqual([
      [iso(26, 9), 'Fresh water · All pets'],
      [iso(27, 7, 30), 'Mist · Noodle'],
      [new Date(2026, 11, 1, 9).toISOString(), 'Fresh water · All pets'],
      [new Date(2026, 11, 4, 7, 30).toISOString(), 'Mist · Noodle'],
      [new Date(2026, 11, 6, 9).toISOString(), 'Fresh water · All pets'],
    ]);
    expect(list[0]).toMatchObject({ id: `care:water:${iso(26, 9)}`, body: 'Tap to tick it off on the Schedule.', url: '#/schedule' });
  });

  it('keeps reminding a late daily task every day', () => {
    const spot = task('spot', { name: 'Spot clean' });
    const list = buildPushReminders([], [{ task: spot, completions: [done('spot', iso(10, 9))] }], [], now);
    expect(list).toHaveLength(14);
    expect(list[0].at).toBe(iso(23, 9)); // today's 09:00 has passed
    expect(list[13].at).toBe(new Date(2026, 11, 6, 9).toISOString());
  });
});

describe('vet reminders', () => {
  it('reminds at 18:00 the day before and 2 hours before, with the clinic', () => {
    const list = buildPushReminders([], [], [
      { pet: { id: 'ziggy', name: 'Ziggy' }, visits: [visit('v1', 'ziggy', iso(25, 10, 30), { clinic: 'Exotic Vets' }), visit('v0', 'ziggy', iso(2, 10))] },
    ], now);
    expect(list).toEqual([
      { id: `vet-eve:ziggy:${iso(25, 10, 30)}:${iso(24, 18)}`, at: iso(24, 18), title: 'Vet tomorrow · Ziggy', body: '10:30 AM at Exotic Vets', url: '#/pets/ziggy/vet' },
      { id: `vet-soon:ziggy:${iso(25, 10, 30)}:${iso(25, 8, 30)}`, at: iso(25, 8, 30), title: 'Vet in 2 hours · Ziggy', body: '10:30 AM at Exotic Vets', url: '#/pets/ziggy/vet' },
    ]);
  });

  it('reminds an appointment named by two visits once, and skips unreadable dates', () => {
    const list = buildPushReminders([], [], [
      { pet: { id: 'ziggy', name: 'Ziggy' }, visits: [visit('v1', 'ziggy', iso(25, 10)), visit('v2', 'ziggy', iso(25, 10)), visit('v3', 'ziggy', 'garbage')] },
    ], now);
    expect(summary(list)).toEqual([[iso(24, 18), 'Vet tomorrow · Ziggy'], [iso(25, 8), 'Vet in 2 hours · Ziggy']]);
  });
});

describe('the whole list', () => {
  it('is sorted by time, capped, and fits the server limits', () => {
    const tasks = Array.from({ length: 10 }, (_, i) => ({ task: task(`t${i}`, { name: `Task ${i}` }), completions: [done(`t${i}`, iso(22, 9))] }));
    const longName = pet('long', { name: 'N'.repeat(150) });
    const list = buildPushReminders([{ pet: longName, feedings: [ate('long', iso(20, 18))] }], tasks, [], now);
    expect(list).toHaveLength(MAX_PUSH_REMINDERS);
    expect(list.map((r) => r.at)).toEqual([...list.map((r) => r.at)].sort());
    expect(new Set(list.map((r) => r.id)).size).toBe(list.length);
    for (const r of list) {
      expect(r.title.length).toBeLessThanOrEqual(120);
      expect(r.body.length).toBeLessThanOrEqual(240);
      expect(r.id).toMatch(/^[A-Za-z0-9:._-]{1,120}$/);
      expect(r.url).toMatch(/^#\/[A-Za-z0-9/_-]*$/);
    }
    expect(list.find((r) => r.title.startsWith('Feed N'))!.title).toMatch(/…$/);
  });

  it('makes safe ids and routes from odd imported ids', () => {
    const odd = pet('id with spaces/../x', { name: 'Odd' });
    const [r] = buildPushReminders([{ pet: odd, feedings: [ate(odd.id, iso(16, 18))] }], [], [], now);
    expect(r.id).toBe(`feed:id_with_spaces____x:${iso(23, 18)}`);
    expect(r.url).toBe('#/');
  });

  it('never throws on an out-of-range interval', () => {
    const broken = pet('broken', { feedingIntervalDays: 999999999 });
    const brokenTask = task('broken', { intervalDays: 999999999 });
    expect(buildPushReminders([{ pet: broken, feedings: [ate('broken', iso(20, 18))] }], [{ task: brokenTask, completions: [] }], [], now)).toEqual([]);
  });
});
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `npm run test:app -- src/domain/pushReminders.test.ts`
Expected: FAIL: `Failed to resolve import "./pushReminders" from "src/domain/pushReminders.test.ts". Does the file exist?`

- [ ] **Step 3: Create `src/domain/pushReminders.ts`**

```ts
import { addDays, differenceInCalendarDays, format, isValid, subDays, subHours, subMinutes } from 'date-fns';
import type { Pet, VetVisit } from './types';
import { atTime } from './dates';
import { nextFeedingDue } from './feeding';
import { careNextDue } from './care';
import { careEvent, feedingEvent, vetEvent } from './reminders';
import type { CareSource, FeedingSource } from './schedule';

/** One notification for the push server to send at `at` (ISO). The id is stable per occurrence, so a re-sync never repeats one. */
export interface PushReminder {
  id: string;
  at: string;
  title: string;
  body: string;
  /** Where a tap on the notification opens the app (a hash route). */
  url: string;
}

/** An active pet and its vet visits (for their next appointments). */
export interface VetSource {
  pet: Pick<Pet, 'id' | 'name'>;
  visits: readonly VetVisit[];
}

/** How far ahead the phone hands reminders to the server. */
export const PUSH_WINDOW_DAYS = 14;
/** A reminder that just passed stays in the list this long, so a re-sync can't remove it before the server's 60 s tick sends it. */
export const PUSH_GRACE_MINUTES = 10;
/** The server takes at most 200; the phone sends the earliest 100. */
export const MAX_PUSH_REMINDERS = 100;
/** The one "N is 1 day late" follow-up goes out the morning after the due day. */
export const LATE_REMINDER_TIME = '09:00';
/** A vet appointment is reminded the evening before, and again 2 hours before. */
export const VET_EVENING_TIME = '18:00';
export const VET_HOURS_BEFORE = 2;

/** The server's limits (server/src/validate.js): longer text is cut, odd characters in ids are replaced. */
const MAX_TITLE = 120;
const MAX_BODY = 240;
const SAFE_ID = /^[A-Za-z0-9_-]{1,60}$/;
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const idPart = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60);
/** A hash route to `path`, or Home when an (imported) id can't be part of one. */
const route = (id: string, path: string) => (SAFE_ID.test(id) ? `#/pets/${id}${path}` : '#/');

/**
 * Push plan, reminder content: every reminder from now (minus the grace) to PUSH_WINDOW_DAYS ahead, sorted by time.
 * - Feeding: "Feed Noodle · 1 Pinky mouse" at the next due time, plus "Noodle is 1 day late" at 09:00 the next morning.
 *   Both drop out once a feeding is logged, because the list is rebuilt from the new due date.
 * - Care task: each occurrence in the window (its time of day, or 09:00), assuming it is done on its due day.
 * - Vet appointment: 18:00 the day before, and 2 hours before.
 * Pets that were never fed have no due time, so they get no feeding reminder.
 */
export function buildPushReminders(
  feedings: readonly FeedingSource[],
  care: readonly CareSource[],
  vets: readonly VetSource[],
  now: Date,
): PushReminder[] {
  const from = subMinutes(now, PUSH_GRACE_MINUTES).getTime();
  const until = addDays(now, PUSH_WINDOW_DAYS).getTime();
  const out = new Map<string, PushReminder>();
  const add = (kind: string, key: string, at: Date, title: string, body: string, url: string) => {
    if (!isValid(at) || at.getTime() <= from || at.getTime() > until) return;
    const iso = at.toISOString();
    const id = `${kind}:${key}:${iso}`;
    out.set(id, { id, at: iso, title: clip(title, MAX_TITLE), body: clip(body, MAX_BODY), url });
  };

  for (const { pet, feedings: list } of feedings) {
    const due = nextFeedingDue(pet, list);
    if (!due || !isValid(due)) continue;
    const { title } = feedingEvent(pet, due);
    const url = route(pet.id, '');
    add('feed', idPart(pet.id), due, title, 'Tap to log the feeding.', url);
    add('late', idPart(pet.id), atTime(addDays(due, 1), LATE_REMINDER_TIME), `${pet.name} is 1 day late`, `${title} was due yesterday.`, url);
  }

  for (const { task, pet, completions } of care) {
    const due = careNextDue(task, completions);
    if (!isValid(due) || task.intervalDays < 1) continue;
    // Late tasks: skip whole intervals up to the window, then every occurrence inside it.
    const behind = Math.max(0, differenceInCalendarDays(new Date(from), due));
    let day = addDays(due, Math.floor(behind / task.intervalDays) * task.intervalDays);
    for (let i = 0; i <= PUSH_WINDOW_DAYS + 1 && isValid(day); i++, day = addDays(day, task.intervalDays)) {
      const event = careEvent(task, pet?.name, day);
      if (event.start.getTime() > until) break;
      add('care', idPart(task.id), event.start, event.title, 'Tap to tick it off on the Schedule.', '#/schedule');
    }
  }

  for (const { pet, visits } of vets) {
    for (const visit of visits) {
      const event = vetEvent(pet.name, visit);
      if (!event || event.start.getTime() <= from) continue;
      const when = `${format(event.start, 'h:mm a')}${event.location ? ` at ${event.location}` : ''}`;
      const url = route(pet.id, '/vet');
      const key = `${idPart(pet.id)}:${event.start.toISOString()}`; // two visits naming the same appointment remind once
      add('vet-eve', key, atTime(subDays(event.start, 1), VET_EVENING_TIME), `Vet tomorrow · ${pet.name}`, when, url);
      add('vet-soon', key, subHours(event.start, VET_HOURS_BEFORE), `Vet in ${VET_HOURS_BEFORE} hours · ${pet.name}`, when, url);
    }
  }

  return [...out.values()]
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
    .slice(0, MAX_PUSH_REMINDERS);
}
```

- [ ] **Step 4: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: build the next 14 days of push reminders from the schedule

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Service worker push handlers and the notification badge

The generated service worker stays as it is (`generateSW`, `registerType: 'prompt'`); Workbox's `importScripts` option adds one line, `importScripts("push-sw.js")`, which loads `public/push-sw.js` from next to `sw.js` (`/RepTender/push-sw.js`). That file is plain JavaScript in an IIFE (no names leak into the worker's global scope). Every push shows a notification, even an empty or broken one, because iOS stops delivering to web apps whose pushes show nothing. The tag is the reminder id, so a repeated send replaces instead of stacking. A tap focuses the open app and posts `{ type: 'reptender-open', url }` (Task 9 navigates), or opens the app at that hash route. Only hash routes are accepted.

Android draws the notification's `badge` image as a one-color silhouette in the status bar, so the colored app icon would be a white square: `badge.svg` is the eye with its slit pupil cut out, rendered to a 96 px PNG by the existing icon script (re-running it leaves the other icons byte-identical).

The test runs the real file against a fake service-worker global (`?raw` import + `new Function('self', source)`).

**Files:**
- Create: `public/push-sw.js`, `public/icons/badge.svg`, `public/icons/badge-96.png` (generated)
- Modify: `scripts/make-icons.mjs`, `vite.config.ts` (`workbox.importScripts`)
- Test: `src/app/pushSw.test.ts`

**Interfaces:**
- Consumes: the push payload `{ title, body, url, tag }` (`notificationFor`, Task 2; `TEST_NOTIFICATION`, Task 3)
- Produces:
  - `push` → `registration.showNotification(title || 'RepTender', { body, icon: <scope>icons/icon-192.png, badge: <scope>icons/badge-96.png, tag?, data: { url } })`
  - `notificationclick` → open client: `focus()` + `postMessage({ type: 'reptender-open', url })`; none: `clients.openWindow(<scope><url>)`
  - `public/icons/badge-96.png` (96×96, white on transparent)

- [ ] **Step 1: Write the failing tests in `src/app/pushSw.test.ts`**

```ts
import { describe, expect, it, vi } from 'vitest';
import pushSwSource from '../../public/push-sw.js?raw';

const SCOPE = 'https://josephsester.github.io/RepTender/';
type Handler = (event: unknown) => void;

/** Runs public/push-sw.js against a fake service worker global and returns what it registered. */
function loadPushSw(windows: { url: string; focus: () => Promise<unknown>; postMessage: (m: unknown) => void }[] = []) {
  const handlers: Record<string, Handler> = {};
  const showNotification = vi.fn(async (_title: string, _options?: NotificationOptions) => {});
  const openWindow = vi.fn(async (_url: string) => null);
  const matchAll = vi.fn(async () => windows);
  const fakeSelf = {
    registration: { scope: SCOPE, showNotification },
    clients: { matchAll, openWindow },
    addEventListener: (type: string, fn: Handler) => {
      handlers[type] = fn;
    },
  };
  new Function('self', pushSwSource)(fakeSelf);
  return { handlers, showNotification, openWindow, matchAll };
}

/** Fires an event and waits for the promise it passed to waitUntil. */
async function fire(handler: Handler, event: Record<string, unknown>) {
  let work: Promise<unknown> = Promise.resolve();
  handler({ ...event, waitUntil: (p: Promise<unknown>) => (work = p) });
  await work;
}

const pushEvent = (payload: unknown) => ({
  data: { json: () => (typeof payload === 'string' ? JSON.parse(payload) : payload) },
});

describe('push', () => {
  it('shows the reminder with the app icon, the badge, its tag and where to open', async () => {
    const sw = loadPushSw();
    await fire(sw.handlers.push, pushEvent({ title: 'Feed Noodle · 1 Pinky mouse', body: 'Tap to log the feeding.', url: '#/pets/p1', tag: 'feed:p1:x' }));
    expect(sw.showNotification).toHaveBeenCalledWith('Feed Noodle · 1 Pinky mouse', {
      body: 'Tap to log the feeding.',
      icon: `${SCOPE}icons/icon-192.png`,
      badge: `${SCOPE}icons/badge-96.png`,
      tag: 'feed:p1:x',
      data: { url: '#/pets/p1' },
    });
  });

  it('still shows a notification for an empty, broken or odd message', async () => {
    const sw = loadPushSw();
    await fire(sw.handlers.push, { data: null });
    await fire(sw.handlers.push, pushEvent('{ broken'));
    await fire(sw.handlers.push, pushEvent({ title: 5, url: 'https://evil.example/' }));
    expect(sw.showNotification).toHaveBeenCalledTimes(3);
    for (const [title, options] of sw.showNotification.mock.calls) {
      expect(title).toBe('RepTender');
      expect(options).toMatchObject({ body: '', data: { url: '#/' } });
      expect(options).not.toHaveProperty('tag');
    }
  });
});

describe('notificationclick', () => {
  const click = (url?: string) => ({ notification: { close: vi.fn(), data: url === undefined ? undefined : { url } } });

  it('focuses the open app and tells it which screen to show', async () => {
    const postMessage = vi.fn();
    const app = { url: `${SCOPE}#/schedule`, focus: vi.fn(async () => app), postMessage };
    const sw = loadPushSw([{ url: 'https://other.example/', focus: vi.fn(), postMessage: vi.fn() }, app]);
    const event = click('#/pets/p1');
    await fire(sw.handlers.notificationclick, event);
    expect(event.notification.close).toHaveBeenCalled();
    expect(sw.matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    expect(app.focus).toHaveBeenCalled();
    expect(postMessage).toHaveBeenCalledWith({ type: 'reptender-open', url: '#/pets/p1' });
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it('still sends the screen when focus is refused', async () => {
    const postMessage = vi.fn();
    const sw = loadPushSw([{ url: SCOPE, focus: vi.fn(async () => Promise.reject(new Error('not allowed'))), postMessage }]);
    await fire(sw.handlers.notificationclick, click('#/schedule'));
    expect(postMessage).toHaveBeenCalledWith({ type: 'reptender-open', url: '#/schedule' });
  });

  it('opens the app at that screen when it is not running, and at Home for an odd url', async () => {
    const sw = loadPushSw();
    await fire(sw.handlers.notificationclick, click('#/pets/p1/vet'));
    await fire(sw.handlers.notificationclick, click('javascript:alert(1)'));
    await fire(sw.handlers.notificationclick, click());
    expect(sw.openWindow.mock.calls).toEqual([[`${SCOPE}#/pets/p1/vet`], [`${SCOPE}#/`], [`${SCOPE}#/`]]);
  });
});
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `npm run test:app -- src/app/pushSw.test.ts`
Expected: FAIL: `Failed to resolve import "../../public/push-sw.js?raw" from "src/app/pushSw.test.ts". Does the file exist?`

- [ ] **Step 3: Create `public/push-sw.js`**

```js
/* RepTender push notifications. The generated service worker loads this file with importScripts (vite.config.ts). */
(() => {
  const APP_ROUTE = /^#\/[A-Za-z0-9/_-]*$/;
  const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

  // Every push shows a notification: iOS stops delivering to web apps whose pushes show nothing.
  self.addEventListener('push', (event) => {
    let data = {};
    try {
      data = event.data ? event.data.json() : {};
    } catch {
      data = {};
    }
    if (typeof data !== 'object' || data === null) data = {};
    const scope = self.registration.scope;
    const tag = text(data.tag, 120);
    event.waitUntil(
      self.registration.showNotification(text(data.title, 120) || 'RepTender', {
        body: text(data.body, 240),
        icon: `${scope}icons/icon-192.png`,
        badge: `${scope}icons/badge-96.png`,
        ...(tag ? { tag } : {}),
        data: { url: APP_ROUTE.test(data.url) ? data.url : '#/' },
      }),
    );
  });

  // A tap focuses the open app and asks it to show the reminder's screen (NotificationOpen), or opens the app there.
  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const scope = self.registration.scope;
    const wanted = event.notification.data && event.notification.data.url;
    const url = APP_ROUTE.test(wanted) ? wanted : '#/';
    event.waitUntil(
      (async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const open = windows.find((client) => client.url.startsWith(scope));
        if (open) {
          let client = open;
          try {
            client = (await open.focus()) || open;
          } catch {
            // focus() is not always allowed; the message still moves the app to the right screen.
          }
          client.postMessage({ type: 'reptender-open', url });
          return;
        }
        await self.clients.openWindow(`${scope}${url}`);
      })(),
    );
  });
})();
```

- [ ] **Step 4: Create `public/icons/badge.svg`**

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <!-- Android draws a notification badge as a one-color silhouette (alpha only): the eye with its slit pupil cut out. -->
  <path fill="#fff" fill-rule="evenodd" d="M4 50 Q50 2 96 50 Q50 98 4 50 Z M50 24 A7 26 0 1 1 50 76 A7 26 0 1 1 50 24 Z"/>
</svg>
```

- [ ] **Step 5: In `scripts/make-icons.mjs`, replace**

```js
console.log('icons written to public/icons/');
```

with:

```js
// Notification badge (Android status bar): a white eye silhouette on transparent, since only its alpha is shown.
await sharp(await readFile(file('badge.svg')), { density: 1024 }).resize(96, 96).png().toFile(file('badge-96.png'));

console.log('icons written to public/icons/');
```

- [ ] **Step 6: Render the badge**

Run: `node scripts/make-icons.mjs` then `git status --short public/icons`
Expected: `icons written to public/icons/`; git lists only `?? public/icons/badge-96.png` and `?? public/icons/badge.svg` (the existing PNGs are rewritten byte-identical). `node -e "require('sharp')('public/icons/badge-96.png').metadata().then(m => console.log(m.width, m.height, m.hasAlpha))"` prints `96 96 true`.

- [ ] **Step 7: In `vite.config.ts`, replace**

```ts
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
      },
```

with:

```ts
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // Push notifications: the push and notificationclick handlers live in public/push-sw.js.
        importScripts: ['push-sw.js'],
      },
```

- [ ] **Step 8: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0.

- [ ] **Step 9: Check the built service worker**

Run: `npm run build`, then `node -e "const s = require('fs').readFileSync('dist/sw.js', 'utf8'); console.log(s.startsWith('if(!self.define)'), s.includes('importScripts(\"push-sw.js\")'), require('fs').existsSync('dist/push-sw.js'), require('fs').existsSync('dist/icons/badge-96.png'))"`
Expected: the build ends with `mode generateSW` and lists `dist/sw.js`; the check prints `true true true true`.

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "feat: show push notifications from the service worker and open the right screen

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: This phone's push settings, kept out of backups

Two optional fields on the existing Settings row hold this phone's push state: `pushDeviceId` (made at the first "Turn on", reused afterwards) and `pushEnabled`. They are not indexed, so the database stays at schema version 2 and `updateSettings` stores them as is. **Backups leave them out, and a restore keeps this phone's own values**: restored on the other phone (or a new one), the same device id would make both phones share one entry on the server and overwrite each other's subscription and reminders, and "on" would be wrong without that phone's own browser subscription. The crash screen's export uses the same `buildBackup`, so it is covered too.

**Files:**
- Modify: `src/domain/types.ts` (`Settings`), `src/db/settings.ts`, `src/db/backup.ts`
- Test: `src/db/deviceSettings.test.ts`

**Interfaces:**
- Consumes: `buildBackup`, `createBackup`, `parseBackup`, `restoreBackup` (`src/db/backup.ts`, Plan 3), `updateSettings`, `getSettings`
- Produces:
  - `Settings.pushDeviceId?: string`, `Settings.pushEnabled?: boolean`
  - `src/db/settings.ts`: `type DeviceSettings = Pick<Settings, 'pushDeviceId' | 'pushEnabled'>`; `withoutDeviceSettings(s: Settings): Settings`; `deviceSettings(s: Settings | undefined): DeviceSettings` (only the fields that are set)
  - `buildBackup` exports settings without the push fields; `restoreBackup` keeps the current row's push fields and ignores the file's

- [ ] **Step 1: Write the failing tests in `src/db/deviceSettings.test.ts`**

```ts
import { beforeEach, expect, it } from 'vitest';
import { resetDb } from './db';
import { deviceSettings, getSettings, updateSettings, withoutDeviceSettings } from './settings';
import { createBackup, parseBackup, restoreBackup } from './backup';
import type { Settings } from '../domain/types';

const now = new Date(2026, 10, 22, 9, 0);
const PHONE_A = 'a'.repeat(32);
const PHONE_B = 'b'.repeat(32);

beforeEach(async () => {
  await resetDb();
});

it('splits the push fields from the other settings', () => {
  const s: Settings = { id: 'settings', theme: 'dark', tempUnit: 'C', weightUnit: 'g', lengthUnit: 'cm', pushDeviceId: PHONE_A, pushEnabled: true };
  expect(withoutDeviceSettings(s)).toEqual({ id: 'settings', theme: 'dark', tempUnit: 'C', weightUnit: 'g', lengthUnit: 'cm' });
  expect(deviceSettings(s)).toEqual({ pushDeviceId: PHONE_A, pushEnabled: true });
  expect(deviceSettings(undefined)).toEqual({});
  expect(Object.keys(deviceSettings({ ...s, pushDeviceId: undefined, pushEnabled: undefined }))).toEqual([]);
});

it('stores the push fields in the settings row (no schema change)', async () => {
  await updateSettings({ pushDeviceId: PHONE_A, pushEnabled: true });
  expect(await getSettings()).toMatchObject({ theme: 'auto', pushDeviceId: PHONE_A, pushEnabled: true });
});

it('leaves the push fields out of a backup', async () => {
  await updateSettings({ theme: 'dark', pushDeviceId: PHONE_A, pushEnabled: true });
  const backup = await createBackup(now);
  expect(backup.tables.settings).toEqual([expect.objectContaining({ theme: 'dark' })]);
  expect(backup.tables.settings[0]).not.toHaveProperty('pushDeviceId');
  expect(backup.tables.settings[0]).not.toHaveProperty('pushEnabled');
  expect(await getSettings()).toMatchObject({ pushDeviceId: PHONE_A, pushEnabled: true }); // the database keeps them
});

it("keeps this phone's push settings on restore and ignores any in the file", async () => {
  await updateSettings({ theme: 'dark' });
  const backup = await createBackup(now);
  backup.tables.settings[0] = { ...backup.tables.settings[0], pushDeviceId: PHONE_B, pushEnabled: false }; // a hand-made file
  await updateSettings({ theme: 'light', pushDeviceId: PHONE_A, pushEnabled: true });
  await restoreBackup(parseBackup(JSON.stringify(backup)));
  expect(await getSettings()).toMatchObject({ theme: 'dark', pushDeviceId: PHONE_A, pushEnabled: true, lastBackupAt: now.toISOString() });
});

it('restores without push settings on a phone that never turned notifications on', async () => {
  await updateSettings({ pushDeviceId: PHONE_B, pushEnabled: true });
  const backup = await createBackup(now);
  await resetDb();
  await restoreBackup(parseBackup(JSON.stringify(backup)));
  const settings = await getSettings();
  expect(settings).not.toHaveProperty('pushDeviceId');
  expect(settings).not.toHaveProperty('pushEnabled');
});
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `npm run test:app -- src/db/deviceSettings.test.ts`
Expected: FAIL: 4 of 5 tests: `TypeError: withoutDeviceSettings is not a function`; the backup still has `pushDeviceId`; the restore takes the file's push settings; the last restore keeps them. ("stores the push fields in the settings row" already passes: no schema change is needed.)

- [ ] **Step 3: In `src/domain/types.ts`, replace**

```ts
  lengthUnit: LengthUnit;
  lastBackupAt?: string;
}
```

with:

```ts
  lengthUnit: LengthUnit;
  lastBackupAt?: string;
  /** This phone's id on the push server: 32 hex digits, made on the first "Turn on notifications". Never in a backup. */
  pushDeviceId?: string;
  /** Notifications are turned on for this phone. Never in a backup. */
  pushEnabled?: boolean;
}
```

- [ ] **Step 4: In `src/db/settings.ts`, replace**

```ts
import type { Settings } from '../domain/types';
import { db, DEFAULT_SETTINGS } from './db';
```

with:

```ts
import type { Settings } from '../domain/types';
import { db, DEFAULT_SETTINGS } from './db';

/** Settings that belong to this phone rather than to the pet data (the push device). */
export type DeviceSettings = Pick<Settings, 'pushDeviceId' | 'pushEnabled'>;

/**
 * A copy without the push fields. Backups leave them out: restored on another phone, the device id would make
 * both phones share (and overwrite) one entry on the push server, and "on" would be wrong without a subscription.
 */
export function withoutDeviceSettings(s: Settings): Settings {
  const { pushDeviceId: _id, pushEnabled: _on, ...rest } = s;
  return rest;
}

/** Just the push fields that are set (a restore keeps this phone's own). */
export function deviceSettings(s: Settings | undefined): DeviceSettings {
  const out: DeviceSettings = {};
  if (s?.pushDeviceId !== undefined) out.pushDeviceId = s.pushDeviceId;
  if (s?.pushEnabled !== undefined) out.pushEnabled = s.pushEnabled;
  return out;
}
```

- [ ] **Step 5: In `src/db/backup.ts`, replace**

```ts
import { updateSettings } from './settings';
```

with:

```ts
import { deviceSettings, updateSettings, withoutDeviceSettings } from './settings';
```

- [ ] **Step 6: In `src/db/backup.ts`, replace**

```ts
    backup: { app: BACKUP_APP, schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), tables: { ...kept, photos } },
```

with:

```ts
    backup: {
      app: BACKUP_APP,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: now.toISOString(),
      tables: { ...kept, settings: kept.settings.map(withoutDeviceSettings), photos },
    },
```

- [ ] **Step 7: In `src/db/backup.ts`, replace**

```ts
/** Spec §9: replace all data in one transaction. Any failure leaves the current data as it was. */
export async function restoreBackup(b: ParsedBackup): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear();
```

with:

```ts
/**
 * Spec §9: replace all data in one transaction. Any failure leaves the current data as it was.
 * This phone's push settings stay as they were; any in the file are ignored.
 */
export async function restoreBackup(b: ParsedBackup): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    const device = deviceSettings(await db.settings.get('settings'));
    for (const table of db.tables) await table.clear();
```

- [ ] **Step 8: In `src/db/backup.ts`, replace**

```ts
    await db.settings.put({ ...DEFAULT_SETTINGS, ...b.tables.settings[0], id: 'settings', lastBackupAt: b.exportedAt });
```

with:

```ts
    const restored = b.tables.settings[0];
    await db.settings.put({
      ...DEFAULT_SETTINGS,
      ...(restored ? withoutDeviceSettings(restored) : {}),
      ...device,
      id: 'settings',
      lastBackupAt: b.exportedAt,
    });
```

- [ ] **Step 9: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0 (the existing backup round-trip tests still pass: settings rows without push fields are unchanged).

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "feat: keep the push device settings on this phone, out of backups

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Push client: the server API and the browser push helpers

`src/lib/pushApi.ts` holds the one server address (`PUSH_SERVER_URL`, overridable with `VITE_PUSH_SERVER_URL` for a local run) and the four calls. Failures become `PushApiError` with a message that can be shown as is and the HTTP status (none when offline). `src/lib/pushClient.ts` wraps the browser: `pushSupport()` says `'needs-home-screen'` for an iPhone/iPad outside the Home Screen app (Safari tabs have no `PushManager`), `pushRegistration()` waits a bounded time for an installing service worker (and finds none on the dev server), `subscribePush()` reuses a subscription made with the same server key and replaces one made with another key (`subscribe()` would throw), and `newDeviceId()` makes the 128-bit id.

`src/test/push.ts` is the shared test helper for Tasks 7–9: `mockPush()` installs a working fake `Notification`, `PushManager` and `navigator.serviceWorker` (with a registration, a push manager and a message channel), `mockPushServer()` stubs `fetch` with the server's routes and records the calls. Both are undone by `unmockPush()`.

**Files:**
- Create: `src/lib/pushApi.ts`, `src/lib/pushClient.ts`, `src/test/push.ts`
- Modify: `src/env.d.ts`
- Test: `src/lib/pushApi.test.ts`, `src/lib/pushClient.test.ts`

**Interfaces:**
- Consumes: `PushReminder` (type, Task 4); server routes (Task 3)
- Produces:
  - `src/lib/pushApi.ts`: `PUSH_SERVER_URL`; `class PushApiError extends Error { status?: number }`; `interface DevicePayload { subscription: PushSubscriptionJSON; reminders: PushReminder[]; tz: string }`; `fetchVapidKey(): Promise<string>`; `putDevice(deviceId, payload): Promise<void>`; `deleteDevice(deviceId): Promise<void>`; `sendTestPush(deviceId): Promise<void>`; `timeZone(): string`
  - `src/lib/pushClient.ts`: `type PushSupport = 'supported' | 'needs-home-screen' | 'unsupported'`; `isIos()`, `isStandalone()`, `pushSupport()`, `notificationPermission()`; `pushRegistration(waitMs = 10000): Promise<ServiceWorkerRegistration | undefined>`; `currentPushSubscription(): Promise<PushSubscription | undefined>`; `urlBase64ToBytes(s): Uint8Array<ArrayBuffer>`; `subscribePush(reg, vapidKey): Promise<PushSubscription>`; `newDeviceId(): string`
  - `src/test/push.ts`: `TEST_VAPID_KEY`, `TEST_ENDPOINT`, `mockPush({ permission?, answer?, subscribed?, noRegistration? })` → `{ state, pushManager, registration, requestPermission, serviceWorker, postFromWorker, listeners }`; `unmockPush()`; `mockPushServer(status?)` → `{ calls: ServerCall[], fetchMock }` (status keys like `'GET'`, `'PUT'` or `'POST /api/devices/…/test'`; `0` = network failure)

- [ ] **Step 1: Replace the whole of `src/env.d.ts`**

```ts
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** The push server's address for local runs, e.g. `http://localhost:8787` (src/lib/pushApi.ts). */
  readonly VITE_PUSH_SERVER_URL?: string;
}
```

- [ ] **Step 2: Create `src/test/push.ts`**

```ts
import { vi } from 'vitest';
import { urlBase64ToBytes } from '../lib/pushClient';
import { PUSH_SERVER_URL } from '../lib/pushApi';

/** A real-looking VAPID public key (65 bytes, base64url). */
export const TEST_VAPID_KEY = 'BKG8elCS_lGr4GZa8kxK-2BGKNqafDs_vpxnyY18bmkYvxikrZKwXnLNMe5mPDhwkPShesQAhzWDceDSvk8w21g';
export const TEST_ENDPOINT = 'https://fcm.googleapis.com/fcm/send/test-endpoint';

interface MockPushOptions {
  /** Notification.permission before the tap. */
  permission?: NotificationPermission;
  /** What Notification.requestPermission() answers. */
  answer?: NotificationPermission;
  /** Start with a subscription made with TEST_VAPID_KEY. */
  subscribed?: boolean;
  /** navigator.serviceWorker.getRegistration() finds nothing (dev server). */
  noRegistration?: boolean;
}

/**
 * Stubs Notification, PushManager and navigator.serviceWorker with a working fake.
 * Undo with unmockPush() in afterEach.
 */
export function mockPush({ permission = 'default', answer = 'granted', subscribed = false, noRegistration = false }: MockPushOptions = {}) {
  const state: { permission: NotificationPermission; subscription: ReturnType<typeof makeSubscription> | undefined } = {
    permission,
    subscription: undefined,
  };
  let count = 0;
  function makeSubscription(key: ArrayBuffer) {
    count += 1;
    const endpoint = count === 1 ? TEST_ENDPOINT : `${TEST_ENDPOINT}-${count}`;
    const sub = {
      endpoint,
      options: { applicationServerKey: key, userVisibleOnly: true },
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } }),
      unsubscribe: vi.fn(async () => {
        if (state.subscription === sub) state.subscription = undefined;
        return true;
      }),
    };
    return sub;
  }
  const pushManager = {
    getSubscription: vi.fn(async () => state.subscription ?? null),
    subscribe: vi.fn(async (options: PushSubscriptionOptionsInit) => {
      state.subscription = makeSubscription((options.applicationServerKey as Uint8Array).slice().buffer as ArrayBuffer);
      return state.subscription;
    }),
  };
  const registration = { active: {}, pushManager };
  const requestPermission = vi.fn(async () => {
    state.permission = answer;
    return answer;
  });
  class FakeNotification {
    static get permission() {
      return state.permission;
    }
    static requestPermission = requestPermission;
  }
  const listeners = new Set<(e: MessageEvent) => void>();
  const serviceWorker = {
    getRegistration: vi.fn(async () => (noRegistration ? undefined : registration)),
    ready: new Promise(() => {}), // never needed: the fake registration is already active
    addEventListener: vi.fn((type: string, fn: (e: MessageEvent) => void) => type === 'message' && listeners.add(fn)),
    removeEventListener: vi.fn((type: string, fn: (e: MessageEvent) => void) => type === 'message' && listeners.delete(fn)),
    startMessages: vi.fn(),
  };
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true });
  if (subscribed) state.subscription = makeSubscription(urlBase64ToBytes(TEST_VAPID_KEY).buffer);
  /** A message from the service worker to the page. */
  const postFromWorker = (data: unknown) => listeners.forEach((fn) => fn(new MessageEvent('message', { data })));
  return { state, pushManager, registration, requestPermission, serviceWorker, postFromWorker, listeners };
}

export function unmockPush() {
  vi.unstubAllGlobals();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
}

export interface ServerCall {
  method: string;
  path: string;
  body?: unknown;
}

/**
 * Stubs fetch with the push server: GET key, PUT/DELETE device, POST test.
 * `status` overrides the answer for a path ("PUT /api/devices/…" style keys use the method and path).
 */
export function mockPushServer(status: Record<string, number> = {}) {
  const calls: ServerCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (!url.startsWith(PUSH_SERVER_URL)) throw new TypeError(`unexpected fetch ${url}`);
    const path = url.slice(PUSH_SERVER_URL.length);
    const method = init.method ?? 'GET';
    calls.push({ method, path, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
    const code = status[`${method} ${path}`] ?? status[method] ?? (method === 'DELETE' ? 204 : 200);
    if (code === 0) throw new TypeError('Failed to fetch');
    if (code === 204) return new Response(null, { status: 204 });
    const body = path === '/api/vapid-public-key' ? { publicKey: TEST_VAPID_KEY } : code < 300 ? { ok: true } : { error: 'nope' };
    return new Response(JSON.stringify(body), { status: code, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}
```

- [ ] **Step 3: Write the failing tests in `src/lib/pushClient.test.ts`**

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  currentPushSubscription, newDeviceId, notificationPermission, pushRegistration, pushSupport, subscribePush, urlBase64ToBytes,
} from './pushClient';
import { mockPush, TEST_ENDPOINT, TEST_VAPID_KEY, unmockPush } from '../test/push';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
type Nav = { userAgent?: string; standalone?: boolean };

function pretend(userAgent: string, standalone?: boolean) {
  Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });
  if (standalone !== undefined) Object.defineProperty(navigator, 'standalone', { value: standalone, configurable: true });
}

afterEach(() => {
  delete (navigator as Nav).userAgent;
  delete (navigator as Nav).standalone;
  unmockPush();
  vi.restoreAllMocks();
});

describe('pushSupport', () => {
  it('is unsupported without the Push API (jsdom, old browsers)', () => {
    expect(pushSupport()).toBe('unsupported');
    expect(notificationPermission()).toBe('default');
  });

  it('is supported with service workers, PushManager and Notification', () => {
    mockPush({ permission: 'denied' });
    expect(pushSupport()).toBe('supported');
    expect(notificationPermission()).toBe('denied');
  });

  it('asks for the Home Screen app on an iPhone in Safari', () => {
    pretend(IPHONE, false);
    expect(pushSupport()).toBe('needs-home-screen');
    mockPush();
    expect(pushSupport()).toBe('needs-home-screen');
    pretend(IPHONE, true);
    expect(pushSupport()).toBe('supported');
  });
});

describe('subscriptions', () => {
  it('turns the base64url key into its 65 bytes', () => {
    const bytes = urlBase64ToBytes(TEST_VAPID_KEY);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4); // an uncompressed P-256 point
    expect(Array.from(urlBase64ToBytes('_-8'))).toEqual([0xff, 0xef]);
  });

  it('subscribes with the key, and reuses a subscription made with the same key', async () => {
    const push = mockPush();
    const reg = (await pushRegistration())!;
    const first = await subscribePush(reg, TEST_VAPID_KEY);
    expect(first.endpoint).toBe(TEST_ENDPOINT);
    expect(push.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(TEST_VAPID_KEY) });
    expect(await subscribePush(reg, TEST_VAPID_KEY)).toBe(first);
    expect(push.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect((await currentPushSubscription())?.endpoint).toBe(TEST_ENDPOINT);
  });

  it('replaces a subscription made with another server key', async () => {
    const push = mockPush({ subscribed: true });
    const old = push.state.subscription!;
    const reg = (await pushRegistration())!;
    const other = `${TEST_VAPID_KEY.slice(0, -2)}AA`;
    const fresh = await subscribePush(reg, other);
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(fresh).not.toBe(old);
    expect(push.pushManager.subscribe).toHaveBeenCalledTimes(1);
  });

  it('finds no registration or subscription where there is no service worker', async () => {
    expect(await pushRegistration()).toBeUndefined();
    expect(await currentPushSubscription()).toBeUndefined();
    mockPush({ noRegistration: true });
    expect(await pushRegistration()).toBeUndefined();
    expect(await currentPushSubscription()).toBeUndefined();
  });

  it('waits a bounded time for a worker that is still installing', async () => {
    const push = mockPush();
    const installing = { active: null, pushManager: push.pushManager };
    push.serviceWorker.getRegistration.mockResolvedValue(installing as never);
    expect(await pushRegistration(20)).toBeUndefined();
    push.serviceWorker.ready = Promise.resolve(push.registration);
    expect(await pushRegistration(20)).toBe(push.registration);
  });
});

it('makes 128-bit device ids as 32 hex digits', () => {
  const a = newDeviceId();
  expect(a).toMatch(/^[0-9a-f]{32}$/);
  expect(newDeviceId()).not.toBe(a);
});
```

- [ ] **Step 4: Write the failing tests in `src/lib/pushApi.test.ts`**

```ts
import { afterEach, expect, it, vi } from 'vitest';
import { deleteDevice, fetchVapidKey, PUSH_SERVER_URL, PushApiError, putDevice, sendTestPush, timeZone } from './pushApi';
import { mockPushServer, TEST_ENDPOINT, TEST_VAPID_KEY } from '../test/push';

const ID = '0123456789abcdef0123456789abcdef';
const subscription = { endpoint: TEST_ENDPOINT, expirationTime: null, keys: { p256dh: 'p', auth: 'a' } };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('talks to the RepTender push server', () => {
  expect(PUSH_SERVER_URL).toBe('https://reptender.178-104-195-69.sslip.io');
  expect(timeZone()).toEqual(expect.any(String));
});

it('reads the VAPID key and sends the device, the test and the delete', async () => {
  const server = mockPushServer();
  expect(await fetchVapidKey()).toBe(TEST_VAPID_KEY);
  const reminders = [{ id: 'r1', at: '2026-11-23T00:00:00.000Z', title: 'Feed Noodle', body: '', url: '#/pets/p1' }];
  await putDevice(ID, { subscription, reminders, tz: 'America/New_York' });
  await sendTestPush(ID);
  await deleteDevice(ID);
  expect(server.calls).toEqual([
    { method: 'GET', path: '/api/vapid-public-key' },
    { method: 'PUT', path: `/api/devices/${ID}`, body: { subscription, reminders, tz: 'America/New_York' } },
    { method: 'POST', path: `/api/devices/${ID}/test` },
    { method: 'DELETE', path: `/api/devices/${ID}` },
  ]);
  const [, init] = server.fetchMock.mock.calls[1];
  expect(init).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, cache: 'no-store' });
});

it('turns failures into PushApiError with a message to show', async () => {
  mockPushServer({ GET: 0, PUT: 503, POST: 410 });
  await expect(fetchVapidKey()).rejects.toThrow("Couldn't reach the reminder server");
  await expect(putDevice(ID, { subscription, reminders: [], tz: 'UTC' })).rejects.toMatchObject({ name: 'PushApiError', status: 503 });
  const err = await sendTestPush(ID).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(PushApiError);
  expect((err as PushApiError).status).toBe(410);
  expect((err as PushApiError).message).toBe('The reminder server answered with an error (410). Please try again later.');
});
```

- [ ] **Step 5: Run them and confirm they fail**

Run: `npm run test:app -- src/lib/pushClient.test.ts src/lib/pushApi.test.ts`
Expected: FAIL: `Failed to resolve import "./pushClient" from "src/lib/pushClient.test.ts"` and the same for `"./pushApi"`.

- [ ] **Step 6: Create `src/lib/pushApi.ts`**

```ts
import type { PushReminder } from '../domain/pushReminders';

/** The RepTender push service (server/ in this repo). `VITE_PUSH_SERVER_URL` overrides it for local runs. */
export const PUSH_SERVER_URL: string = (import.meta.env.VITE_PUSH_SERVER_URL || 'https://reptender.178-104-195-69.sslip.io').replace(/\/+$/, '');

/** A failed call to the push service. `message` can be shown as is; `status` is the HTTP status (none when offline). */
export class PushApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'PushApiError';
    this.status = status;
  }
}

/** What the phone sends with PUT /api/devices/:id. */
export interface DevicePayload {
  subscription: PushSubscriptionJSON;
  reminders: PushReminder[];
  tz: string;
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${PUSH_SERVER_URL}${path}`, { ...init, cache: 'no-store' });
  } catch {
    throw new PushApiError("Couldn't reach the reminder server. Check the internet connection and try again.");
  }
  if (!res.ok) throw new PushApiError(`The reminder server answered with an error (${res.status}). Please try again later.`, res.status);
  return res;
}

export async function fetchVapidKey(): Promise<string> {
  const res = await call('/api/vapid-public-key');
  const json: unknown = await res.json().catch(() => undefined);
  const key = (json as { publicKey?: unknown } | undefined)?.publicKey;
  if (typeof key !== 'string' || key === '') throw new PushApiError('The reminder server sent no key. Please try again later.');
  return key;
}

export async function putDevice(deviceId: string, payload: DevicePayload): Promise<void> {
  await call(`/api/devices/${deviceId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
}

export async function deleteDevice(deviceId: string): Promise<void> {
  await call(`/api/devices/${deviceId}`, { method: 'DELETE' });
}

export async function sendTestPush(deviceId: string): Promise<void> {
  await call(`/api/devices/${deviceId}/test`, { method: 'POST' });
}

/** The phone's time zone, sent along for reference (reminder times are absolute). */
export const timeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
```

- [ ] **Step 7: Create `src/lib/pushClient.ts`**

```ts
/** Browser side of push: support checks, the service worker registration, the push subscription. No React, no DB. */

export type PushSupport = 'supported' | 'needs-home-screen' | 'unsupported';

type IosNavigator = Navigator & { standalone?: boolean };

export function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Opened from the Home Screen icon (iOS) or as an installed app (Android). */
export function isStandalone(): boolean {
  return (navigator as IosNavigator).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

/** iOS only offers web push to a web app opened from the Home Screen (iOS 16.4+). */
export function pushSupport(): PushSupport {
  if (isIos() && !isStandalone()) return 'needs-home-screen';
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  return supported ? 'supported' : 'unsupported';
}

/** Notification.permission, or 'default' where there is no Notification API. */
export function notificationPermission(): NotificationPermission {
  return 'Notification' in window ? Notification.permission : 'default';
}

/**
 * The app's service worker registration once it is active, or undefined when there is none
 * (the dev server, or the very first load still installing) within `waitMs`.
 */
export async function pushRegistration(waitMs = 10_000): Promise<ServiceWorkerRegistration | undefined> {
  if (!('serviceWorker' in navigator)) return undefined;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg || reg.active) return reg ?? undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), waitMs);
  });
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** This phone's current push subscription, if any. */
export async function currentPushSubscription(): Promise<PushSubscription | undefined> {
  if (!('serviceWorker' in navigator)) return undefined;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager?.getSubscription()) ?? undefined;
}

/** A base64url VAPID key as bytes, for pushManager.subscribe(). */
export function urlBase64ToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameBytes(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false;
  const view = new Uint8Array(a);
  return view.every((x, i) => x === b[i]);
}

/** Subscribes with the server's key, reusing a subscription made with the same key (a new server key replaces it). */
export async function subscribePush(reg: ServiceWorkerRegistration, vapidKey: string): Promise<PushSubscription> {
  const key = urlBase64ToBytes(vapidKey);
  const existing = await reg.pushManager.getSubscription();
  if (existing && sameBytes(existing.options.applicationServerKey, key)) return existing;
  if (existing) await existing.unsubscribe();
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/** 128 random bits as 32 hex digits: this phone's id (and secret) on the push server. */
export function newDeviceId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
```

- [ ] **Step 8: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0.

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat: add the push server client and browser push helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Settings → Notifications card

The card sits between Units and "Reminders & data". It shows one of: the Home Screen explanation (iPhone in Safari), "can't show notifications" (no Push API), "Checking…", **Off** with **Turn on notifications** (and, when the phone blocks notifications, where to allow them), or **On** with **Send a test notification** and **Turn off notifications**. "On" means all three agree: `pushEnabled`, a browser subscription, and permission `granted`; anything else is Off, and turning on again repairs it with the same device id.

`turnOnPush` must be called straight from the tap: `Notification.requestPermission()` is its first await (iOS). It then waits for the active service worker, fetches the key, subscribes, registers the phone with an empty list and saves `pushDeviceId` + `pushEnabled`; `PushSync` (Task 9) sends the real list right after. `turnOffPush` stops syncing first, then unsubscribes and deletes the server's copy, both best effort (a dropped subscription makes the push service answer 410, and the server then forgets the phone). The test goes through the server, the same path as reminders. A privacy line says what the server keeps.

**Files:**
- Create: `src/features/push/pushActions.ts`, `src/features/push/NotificationsCard.tsx`
- Modify: `src/features/settings/SettingsScreen.tsx`
- Test: `src/features/push/NotificationsCard.test.tsx`

**Interfaces:**
- Consumes: `getSettings`, `updateSettings`; `fetchVapidKey`, `putDevice`, `deleteDevice`, `sendTestPush`, `PushApiError`, `timeZone` (Task 7); `pushSupport`, `notificationPermission`, `pushRegistration`, `currentPushSubscription`, `subscribePush`, `newDeviceId` (Task 7); `PUSH_WINDOW_DAYS` (Task 4); `Card`
- Produces:
  - `src/features/push/pushActions.ts`: `class PushError extends Error`; `BLOCKED_TEXT`; `pushErrorText(err): string`; `turnOnPush(): Promise<void>`; `turnOffPush(): Promise<void>`; `sendTestNotification(): Promise<void>`
  - `NotificationsCard({ settings }: { settings: Settings })`, rendered by `SettingsScreen`

- [ ] **Step 1: Write the failing tests in `src/features/push/NotificationsCard.test.tsx`**

```tsx
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLiveQuery } from 'dexie-react-hooks';
import { NotificationsCard } from './NotificationsCard';
import { BLOCKED_TEXT } from './pushActions';
import { resetDb } from '../../db/db';
import { getSettings, updateSettings } from '../../db/settings';
import { mockPush, mockPushServer, TEST_ENDPOINT, unmockPush } from '../../test/push';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const DEVICE = '0123456789abcdef0123456789abcdef';

/** The card with live settings, as SettingsScreen renders it. */
function Harness() {
  const settings = useLiveQuery(() => getSettings(), []);
  return settings ? <NotificationsCard settings={settings} /> : null;
}

beforeEach(async () => {
  await resetDb();
});

afterEach(() => {
  delete (navigator as { userAgent?: string }).userAgent;
  delete (navigator as { standalone?: boolean }).standalone;
  unmockPush();
  vi.restoreAllMocks();
});

describe('where push is not available', () => {
  it('explains the browser cannot do it', async () => {
    render(<Harness />);
    expect(await screen.findByText(/This browser can't show notifications from RepTender/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('on an iPhone in Safari, explains the Home Screen app is needed', async () => {
    Object.defineProperty(navigator, 'userAgent', { value: IPHONE, configurable: true });
    mockPush();
    render(<Harness />);
    expect(await screen.findByText(/only work in the RepTender app on your Home Screen/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('turning on', () => {
  it('asks permission, subscribes, registers this phone and shows On', async () => {
    const push = mockPush();
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are on.');
    expect(await screen.findByText(/This phone gets feeding, care and vet reminders for the next 14 days/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send a test notification' })).toBeEnabled();
    expect(push.requestPermission).toHaveBeenCalledTimes(1);

    const settings = await getSettings();
    expect(settings.pushEnabled).toBe(true);
    expect(settings.pushDeviceId).toMatch(/^[0-9a-f]{32}$/);
    expect(server.calls).toEqual([
      { method: 'GET', path: '/api/vapid-public-key' },
      {
        method: 'PUT',
        path: `/api/devices/${settings.pushDeviceId}`,
        body: { subscription: expect.objectContaining({ endpoint: TEST_ENDPOINT }), reminders: [], tz: expect.any(String) },
      },
    ]);
  });

  it('keeps the device id from before', async () => {
    await updateSettings({ pushDeviceId: DEVICE, pushEnabled: false });
    mockPush();
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are on.');
    expect(server.calls[1].path).toBe(`/api/devices/${DEVICE}`);
  });

  it('shows how to unblock when permission is denied, and changes nothing', async () => {
    mockPush({ answer: 'denied' });
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(BLOCKED_TEXT);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Turn on notifications' })).toBeEnabled());
    expect(server.calls).toEqual([]);
    expect((await getSettings()).pushEnabled).toBeUndefined();
  });

  it('says so when the reminder server cannot be reached', async () => {
    mockPush();
    mockPushServer({ GET: 0 });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the reminder server.");
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Turn on notifications' })).toBeEnabled());
    expect((await getSettings()).pushEnabled).toBeUndefined();
  });

  it('ignores a second tap while the first is running', async () => {
    const push = mockPush();
    mockPushServer();
    render(<Harness />);
    const button = await screen.findByRole('button', { name: 'Turn on notifications' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are on.');
    expect(push.requestPermission).toHaveBeenCalledTimes(1);
    expect(push.pushManager.subscribe).toHaveBeenCalledTimes(1);
  });

  it('shows the blocked help before the tap when notifications are blocked', async () => {
    mockPush({ permission: 'denied', answer: 'denied' });
    render(<Harness />);
    expect(await screen.findByText(BLOCKED_TEXT)).toBeInTheDocument();
  });
});

describe('when on', () => {
  beforeEach(async () => {
    await updateSettings({ pushDeviceId: DEVICE, pushEnabled: true });
  });

  it('sends a test notification through the server', async () => {
    mockPush({ permission: 'granted', subscribed: true });
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Send a test notification' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Test sent. It should arrive in a few seconds.');
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Send a test notification' })).toBeEnabled());
    expect(server.calls).toEqual([{ method: 'POST', path: `/api/devices/${DEVICE}/test` }]);
  });

  it('explains what to do when the server no longer knows this phone', async () => {
    mockPush({ permission: 'granted', subscribed: true });
    mockPushServer({ POST: 410 });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Send a test notification' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("The reminder server doesn't know this phone any more.");
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Send a test notification' })).toBeEnabled());
  });

  it('turns off: unsubscribes, tells the server and shows Off', async () => {
    const push = mockPush({ permission: 'granted', subscribed: true });
    const subscription = push.state.subscription!;
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn off notifications' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are off for this phone.');
    expect(await screen.findByRole('button', { name: 'Turn on notifications' })).toBeEnabled();
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(server.calls).toEqual([{ method: 'DELETE', path: `/api/devices/${DEVICE}` }]);
    expect(await getSettings()).toMatchObject({ pushEnabled: false, pushDeviceId: DEVICE });
  });

  it('turns off even when the server cannot be reached', async () => {
    mockPush({ permission: 'granted', subscribed: true });
    mockPushServer({ DELETE: 0 });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn off notifications' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are off for this phone.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows Off when the phone lost its subscription (blocked in the phone settings)', async () => {
    mockPush({ permission: 'denied' });
    render(<Harness />);
    expect(await screen.findByRole('button', { name: 'Turn on notifications' })).toBeInTheDocument();
    expect(screen.getByText(BLOCKED_TEXT)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `npm run test:app -- src/features/push/NotificationsCard.test.tsx`
Expected: FAIL: `Failed to resolve import "./NotificationsCard" from "src/features/push/NotificationsCard.test.tsx". Does the file exist?`

- [ ] **Step 3: Create `src/features/push/pushActions.ts`**

```ts
import { getSettings, updateSettings } from '../../db/settings';
import { deleteDevice, fetchVapidKey, PushApiError, putDevice, sendTestPush, timeZone } from '../../lib/pushApi';
import { currentPushSubscription, newDeviceId, pushRegistration, subscribePush } from '../../lib/pushClient';

/** A push step that failed in a way the user can act on. `message` is shown as is. */
export class PushError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PushError';
  }
}

export const BLOCKED_TEXT =
  'Notifications are blocked for RepTender. Allow them in the phone settings (iPhone: Settings → Notifications → RepTender; ' +
  'Android: long-press the RepTender icon → App info → Notifications), then try again.';

/** The text for an inline role="alert" message. */
export function pushErrorText(err: unknown): string {
  return err instanceof PushError || err instanceof PushApiError ? err.message : 'Something went wrong. Please try again.';
}

/**
 * "Turn on notifications": permission → subscription with the server's key → register this phone.
 * Call it straight from the tap: iOS only shows the permission prompt while the tap is being handled,
 * so requestPermission() runs before anything else is awaited. The reminder list follows from PushSync.
 */
export async function turnOnPush(): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission === 'denied') throw new PushError(BLOCKED_TEXT);
  if (permission !== 'granted') throw new PushError('Notifications were not allowed. Tap Turn on notifications again and choose Allow.');
  const reg = await pushRegistration();
  if (!reg) throw new PushError('RepTender is still setting up offline use. Close and reopen the app, then try again.');
  const key = await fetchVapidKey();
  let subscription: PushSubscription;
  try {
    subscription = await subscribePush(reg, key);
  } catch {
    throw new PushError("This phone couldn't set up notifications. Please try again.");
  }
  const deviceId = (await getSettings()).pushDeviceId ?? newDeviceId();
  await putDevice(deviceId, { subscription: subscription.toJSON(), reminders: [], tz: timeZone() });
  await updateSettings({ pushDeviceId: deviceId, pushEnabled: true });
}

/**
 * "Turn off": stops syncing first, then removes the subscription and the server's copy.
 * The last two are best effort: the push service refuses a dropped subscription, and the server then forgets the phone.
 */
export async function turnOffPush(): Promise<void> {
  const { pushDeviceId } = await getSettings();
  await updateSettings({ pushEnabled: false });
  const subscription = await currentPushSubscription().catch(() => undefined);
  await subscription?.unsubscribe().catch(() => false);
  if (pushDeviceId) await deleteDevice(pushDeviceId).catch(() => {});
}

/** "Send a test notification" through the server, the same path the reminders take. */
export async function sendTestNotification(): Promise<void> {
  const { pushDeviceId } = await getSettings();
  if (!pushDeviceId) throw new PushError('Turn on notifications first.');
  try {
    await sendTestPush(pushDeviceId);
  } catch (err) {
    if (err instanceof PushApiError && (err.status === 404 || err.status === 410)) {
      throw new PushError("The reminder server doesn't know this phone any more. Tap Turn off, then Turn on notifications again.");
    }
    throw err;
  }
}
```

- [ ] **Step 4: Create `src/features/push/NotificationsCard.tsx`**

```tsx
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Settings } from '../../domain/types';
import { PUSH_WINDOW_DAYS } from '../../domain/pushReminders';
import { currentPushSubscription, notificationPermission, pushSupport } from '../../lib/pushClient';
import { Card } from '../../ui/Card';
import { BLOCKED_TEXT, pushErrorText, sendTestNotification, turnOffPush, turnOnPush } from './pushActions';

type Action = 'on' | 'off' | 'test';

const PRIVACY =
  'To send reminders while RepTender is closed, the titles and times of the next two weeks of reminders ' +
  '(like "Feed Noodle · 1 Pinky mouse") are kept on the RepTender reminder server. Nothing else leaves this phone.';

/** Settings → Notifications: turn push on or off for this phone, and send a test. */
export function NotificationsCard({ settings }: { settings: Settings }) {
  const support = pushSupport();
  const [subscribed, setSubscribed] = useState<boolean>();
  const [checks, setChecks] = useState(0);
  const [pending, setPending] = useState<Action>();
  const busy = useRef(false);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();

  useEffect(() => {
    if (support !== 'supported') return;
    let live = true;
    currentPushSubscription()
      .then((sub) => live && setSubscribed(sub !== undefined))
      .catch(() => live && setSubscribed(false));
    return () => {
      live = false;
    };
  }, [support, settings.pushEnabled, checks]);

  const run = (action: Action, work: () => Promise<void>, done?: string) => {
    if (busy.current) return;
    busy.current = true;
    setPending(action);
    setError(undefined);
    setNote(undefined);
    // work() starts inside the tap (iOS permission prompt), before any await here.
    work()
      .then(() => setNote(done))
      .catch((err: unknown) => setError(pushErrorText(err)))
      .finally(() => {
        busy.current = false;
        setPending(undefined);
        setChecks((n) => n + 1);
      });
  };

  let body: ReactNode;
  if (support === 'needs-home-screen') {
    body = (
      <p className="setting-note" style={{ marginTop: 0 }}>
        On iPhone, notifications only work in the RepTender app on your Home Screen. In Safari, tap Share → Add to Home
        Screen, open RepTender from its icon, then turn notifications on here.
      </p>
    );
  } else if (support === 'unsupported') {
    body = (
      <p className="setting-note" style={{ marginTop: 0 }}>
        This browser can't show notifications from RepTender. On iPhone this needs iOS 16.4 or later and the Home Screen app.
      </p>
    );
  } else if (subscribed === undefined) {
    body = <p className="muted setting-note" style={{ marginTop: 0 }}>Checking…</p>;
  } else if (subscribed && settings.pushEnabled && notificationPermission() === 'granted') {
    body = (
      <div className="data-actions">
        <p className="setting-note" style={{ marginTop: 0 }}>
          <b>On.</b> This phone gets feeding, care and vet reminders for the next {PUSH_WINDOW_DAYS} days, even when RepTender is closed.
        </p>
        <button type="button" className="btn-ghost" disabled={pending !== undefined} onClick={() => run('test', sendTestNotification, 'Test sent. It should arrive in a few seconds.')}>
          {pending === 'test' ? 'Sending…' : 'Send a test notification'}
        </button>
        <button type="button" className="btn-ghost" disabled={pending !== undefined} onClick={() => run('off', turnOffPush, 'Notifications are off for this phone.')}>
          {pending === 'off' ? 'Turning off…' : 'Turn off notifications'}
        </button>
      </div>
    );
  } else {
    body = (
      <div className="data-actions">
        <p className="setting-note" style={{ marginTop: 0 }}>
          <b>Off.</b> Turn on to get feeding, care and vet reminders on this phone, even when RepTender is closed.
        </p>
        {notificationPermission() === 'denied' && <p className="warn setting-note">{BLOCKED_TEXT}</p>}
        <button type="button" className="btn-primary" disabled={pending !== undefined} onClick={() => run('on', turnOnPush, 'Notifications are on.')}>
          {pending === 'on' ? 'Turning on…' : 'Turn on notifications'}
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="label">Notifications</div>
      <Card role="group" aria-label="Notifications">
        {error && <div role="alert" className="form-error">{error}</div>}
        {body}
        {note && <p role="status" className="muted setting-note">{note}</p>}
        {support === 'supported' && <p className="muted setting-note">{PRIVACY}</p>}
      </Card>
    </>
  );
}
```

- [ ] **Step 5: In `src/features/settings/SettingsScreen.tsx`, replace**

```tsx
import { RemindersButton } from '../reminders/RemindersButton';
```

with:

```tsx
import { NotificationsCard } from '../push/NotificationsCard';
import { RemindersButton } from '../reminders/RemindersButton';
```

- [ ] **Step 6: In `src/features/settings/SettingsScreen.tsx`, replace**

```tsx
      <UnitsCard settings={settings} />
```

with:

```tsx
      <UnitsCard settings={settings} />

      <NotificationsCard settings={settings} />
```

- [ ] **Step 7: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0. The existing Settings tests are unchanged: in jsdom the card shows "This browser can't show notifications…" and starts no async work.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat: turn push notifications on and off in Settings, with a test notification

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Keep the server's reminder list in sync, and open the tapped reminder

`PushSync` is a root-level component like `AppBadge`: it renders nothing, and while notifications are on it builds the list from `useScheduleSources()` and the active pets' vet visits (`useVetSources`) and PUTs `{ subscription, reminders, tz }` 2 s after the last change. It skips the request when the JSON matches the last successful send, sends on app start (nothing sent yet), and sends again, even unchanged, when the app comes back to the foreground or online (the server may have lost the list, or a send failed). The current subscription is read on every sync, so a renewed subscription reaches the server too; without one (blocked in the phone settings) nothing is sent. Requests run one at a time, in order, so an older list never lands after a newer one. `useNow` ticks every minute, so reminders that have passed drop out of the list on the next change.

`NotificationOpen` listens for the service worker's `reptender-open` message (Task 5) and navigates; `startMessages()` makes sure queued messages are delivered.

**Files:**
- Create: `src/features/push/pushSources.ts`, `src/features/push/PushSync.tsx`, `src/features/push/NotificationOpen.tsx`
- Modify: `src/app/App.tsx`
- Test: `src/features/push/PushSync.test.tsx`, `src/features/push/NotificationOpen.test.tsx`

**Interfaces:**
- Consumes: `useScheduleSources` (Plan 3), `listActivePets`, `listVetVisits`, `getSettings`, `buildPushReminders`, `VetSource`, `PushReminder` (Task 4), `putDevice`, `timeZone` (Task 7), `currentPushSubscription` (Task 7), `useNow`
- Produces:
  - `src/features/push/pushSources.ts`: `loadVetSources(): Promise<VetSource[]>`, `useVetSources()`
  - `PushSync` (default export, props `{ now?: Date; delayMs?: number }`, `SYNC_DELAY_MS = 2000`), rendered once in `App`
  - `NotificationOpen` (default export), rendered once in `App` inside the router; `openRoute(data: unknown): string | undefined`

- [ ] **Step 1: Write the failing tests in `src/features/push/PushSync.test.tsx`**

```tsx
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import PushSync from './PushSync';
import { resetDb } from '../../db/db';
import { updateSettings } from '../../db/settings';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { createVetVisit } from '../../db/vetVisits';
import { mockPush, mockPushServer, TEST_ENDPOINT, unmockPush, type ServerCall } from '../../test/push';

const now = new Date(2026, 10, 22, 12, 0);
const DEVICE = '0123456789abcdef0123456789abcdef';
const iso = (d: number, h: number) => new Date(2026, 10, d, h, 0).toISOString();
const pause = (ms = 50) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const titles = (call: ServerCall) => (call.body as { reminders: { title: string; at: string }[] }).reminders.map((r) => [r.at, r.title]);

let noodleId: string;

beforeEach(async () => {
  await resetDb();
  const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7, usualFoodItem: 'Pinky mouse' });
  noodleId = noodle.id;
  await logFeeding({ petId: noodle.id, at: iso(17, 18), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
});

afterEach(() => {
  unmockPush();
  vi.restoreAllMocks();
});

async function turnedOn() {
  await updateSettings({ pushDeviceId: DEVICE, pushEnabled: true });
  mockPush({ permission: 'granted', subscribed: true });
  return mockPushServer();
}

it('sends the subscription and the next 14 days of reminders once', async () => {
  const server = await turnedOn();
  await createVetVisit({ petId: noodleId, date: '2026-11-01', nextAppointment: iso(30, 10), clinic: 'Exotic Vets' });
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(server.calls).toHaveLength(1));
  expect(server.calls[0]).toMatchObject({
    method: 'PUT',
    path: `/api/devices/${DEVICE}`,
    body: { subscription: { endpoint: TEST_ENDPOINT }, tz: expect.any(String) },
  });
  expect(titles(server.calls[0])).toEqual([
    [iso(24, 18), 'Feed Noodle · 1 Pinky mouse'],
    [iso(25, 9), 'Noodle is 1 day late'],
    [iso(29, 18), 'Vet tomorrow · Noodle'],
    [iso(30, 8), 'Vet in 2 hours · Noodle'],
  ]);
  await pause();
  expect(server.calls).toHaveLength(1); // nothing changed: no second request
});

it('sends the new list after a feeding is logged', async () => {
  const server = await turnedOn();
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(server.calls).toHaveLength(1));
  await logFeeding({ petId: noodleId, at: iso(22, 11), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await vi.waitFor(() => expect(server.calls).toHaveLength(2));
  expect(titles(server.calls[1])).toEqual([
    [iso(29, 18), 'Feed Noodle · 1 Pinky mouse'],
    [iso(30, 9), 'Noodle is 1 day late'],
  ]);
});

it('sends again when the app comes back to the foreground', async () => {
  const server = await turnedOn();
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(server.calls).toHaveLength(1));
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await vi.waitFor(() => expect(server.calls).toHaveLength(2));
  expect(server.calls[1].body).toEqual(server.calls[0].body);
});

it('tries again when the phone goes back online after a failed send', async () => {
  await updateSettings({ pushDeviceId: DEVICE, pushEnabled: true });
  mockPush({ permission: 'granted', subscribed: true });
  const server = mockPushServer({ PUT: 0 });
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(server.fetchMock).toHaveBeenCalledTimes(1));
  const ok = mockPushServer();
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await vi.waitFor(() => expect(ok.calls).toHaveLength(1));
});

it('does nothing while notifications are off or the subscription is gone', async () => {
  await updateSettings({ pushDeviceId: DEVICE, pushEnabled: false });
  mockPush({ permission: 'granted', subscribed: true });
  const server = mockPushServer();
  const { unmount } = render(<PushSync now={now} delayMs={0} />);
  await pause();
  expect(server.calls).toEqual([]);
  unmount();

  unmockPush();
  await updateSettings({ pushEnabled: true });
  const push = mockPush({ permission: 'denied' });
  const again = mockPushServer();
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(push.pushManager.getSubscription).toHaveBeenCalled());
  await pause();
  expect(again.calls).toEqual([]);
});
```

- [ ] **Step 2: Write the failing tests in `src/features/push/NotificationOpen.test.tsx`**

```tsx
import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import NotificationOpen, { openRoute } from './NotificationOpen';
import { mockPush, unmockPush } from '../../test/push';

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

afterEach(() => {
  unmockPush();
  vi.restoreAllMocks();
});

it('reads only reptender-open messages with an app route', () => {
  expect(openRoute({ type: 'reptender-open', url: '#/pets/p1' })).toBe('/pets/p1');
  expect(openRoute({ type: 'reptender-open', url: '#/' })).toBe('/');
  expect(openRoute({ type: 'reptender-open', url: 'https://evil.example/' })).toBeUndefined();
  expect(openRoute({ type: 'reptender-open', url: '#/pets/<x>' })).toBeUndefined();
  expect(openRoute({ type: 'other', url: '#/pets/p1' })).toBeUndefined();
  expect(openRoute('#/pets/p1')).toBeUndefined();
  expect(openRoute(null)).toBeUndefined();
});

it("opens the tapped reminder's screen", () => {
  const push = mockPush();
  const { unmount } = render(
    <MemoryRouter initialEntries={['/settings']}>
      <NotificationOpen />
      <Where />
    </MemoryRouter>,
  );
  expect(push.serviceWorker.startMessages).toHaveBeenCalled();
  act(() => push.postFromWorker({ type: 'reptender-open', url: '#/pets/p1/vet' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/pets/p1/vet');
  act(() => push.postFromWorker({ type: 'something-else', url: '#/schedule' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/pets/p1/vet');
  unmount();
  expect(push.listeners.size).toBe(0);
});

it('renders nothing and does nothing without service workers', () => {
  render(
    <MemoryRouter>
      <NotificationOpen />
      <Where />
    </MemoryRouter>,
  );
  expect(screen.getByTestId('where')).toHaveTextContent('/');
});
```

- [ ] **Step 3: Run them and confirm they fail**

Run: `npm run test:app -- src/features/push/PushSync.test.tsx src/features/push/NotificationOpen.test.tsx`
Expected: FAIL: `Failed to resolve import "./PushSync"` and `Failed to resolve import "./NotificationOpen"`.

- [ ] **Step 4: Create `src/features/push/pushSources.ts`**

```ts
import { useLiveQuery } from 'dexie-react-hooks';
import { listActivePets } from '../../db/pets';
import { listVetVisits } from '../../db/vetVisits';
import type { VetSource } from '../../domain/pushReminders';

/** Active pets with their vet visits (for the next appointments). */
export async function loadVetSources(): Promise<VetSource[]> {
  const pets = await listActivePets();
  return Promise.all(pets.map(async (pet) => ({ pet, visits: await listVetVisits(pet.id) })));
}

export function useVetSources(): VetSource[] | undefined {
  return useLiveQuery(loadVetSources, []);
}
```

- [ ] **Step 5: Create `src/features/push/PushSync.tsx`**

```tsx
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getSettings } from '../../db/settings';
import { buildPushReminders, type PushReminder } from '../../domain/pushReminders';
import { putDevice, timeZone } from '../../lib/pushApi';
import { currentPushSubscription } from '../../lib/pushClient';
import { useNow } from '../../ui/useNow';
import { useScheduleSources } from '../schedule/scheduleSources';
import { useVetSources } from './pushSources';

/** Changes are sent this long after the last one, so a burst of edits makes one request. */
export const SYNC_DELAY_MS = 2000;

/** Sends this phone's subscription and reminder list; skips the request when it matches the last one sent. */
async function sync(deviceId: string, list: string, lastSent: { current: string | undefined }): Promise<void> {
  const subscription = await currentPushSubscription();
  if (!subscription) return; // blocked or removed in the phone settings: Settings shows Off
  const payload = { subscription: subscription.toJSON(), reminders: JSON.parse(list) as PushReminder[], tz: timeZone() };
  const text = JSON.stringify(payload);
  if (text === lastSent.current) return;
  try {
    await putDevice(deviceId, payload);
    lastSent.current = text;
  } catch {
    lastSent.current = undefined; // offline or server down: sent again when the app comes back or goes online
  }
}

/**
 * While notifications are on, keeps the push server's copy of the next 14 days of reminders equal to the data
 * (like AppBadge, a root-level component that renders nothing). It sends on app start, after any change
 * (debounced), and whenever the app returns to the foreground or goes back online.
 */
export default function PushSync({ now: fixedNow, delayMs = SYNC_DELAY_MS }: { now?: Date; delayMs?: number }) {
  const now = useNow(fixedNow);
  const settings = useLiveQuery(() => getSettings(), []);
  const sources = useScheduleSources();
  const vets = useVetSources();
  const [wake, setWake] = useState(0);
  const lastSent = useRef<string | undefined>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const deviceId = settings?.pushEnabled ? settings.pushDeviceId : undefined;
  const list = deviceId && sources && vets ? JSON.stringify(buildPushReminders(sources.feedings, sources.care, vets, now)) : undefined;

  useEffect(() => {
    const wakeUp = () => {
      if (document.visibilityState !== 'visible') return;
      lastSent.current = undefined; // send even if nothing changed: the server may have lost it
      setWake((n) => n + 1);
    };
    document.addEventListener('visibilitychange', wakeUp);
    window.addEventListener('online', wakeUp);
    return () => {
      document.removeEventListener('visibilitychange', wakeUp);
      window.removeEventListener('online', wakeUp);
    };
  }, []);

  useEffect(() => {
    if (!deviceId || list === undefined) {
      lastSent.current = undefined;
      return;
    }
    const timer = window.setTimeout(() => {
      // One request at a time, in order, so an older list never lands after a newer one.
      queue.current = queue.current.then(() => sync(deviceId, list, lastSent)).catch(() => {});
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [deviceId, list, wake, delayMs]);

  return null;
}
```

- [ ] **Step 6: Create `src/features/push/NotificationOpen.tsx`**

```tsx
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

const APP_ROUTE = /^#(\/[A-Za-z0-9/_-]*)$/;

/** The route in a `{ type: 'reptender-open', url: '#/…' }` message from public/push-sw.js, or undefined. */
export function openRoute(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { type, url } = data as { type?: unknown; url?: unknown };
  if (type !== 'reptender-open' || typeof url !== 'string') return undefined;
  return APP_ROUTE.exec(url)?.[1];
}

/** A tapped notification while the app is open: the service worker asks for the reminder's screen. Renders nothing. */
export default function NotificationOpen() {
  const navigate = useNavigate();
  useEffect(() => {
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;
    if (!sw) return;
    const onMessage = (event: MessageEvent) => {
      const route = openRoute(event.data);
      if (route) navigate(route);
    };
    sw.addEventListener('message', onMessage);
    sw.startMessages();
    return () => sw.removeEventListener('message', onMessage);
  }, [navigate]);
  return null;
}
```

- [ ] **Step 7: In `src/app/App.tsx`, replace**

```tsx
import AppBadge from '../features/schedule/AppBadge';
```

with:

```tsx
import AppBadge from '../features/schedule/AppBadge';
import PushSync from '../features/push/PushSync';
import NotificationOpen from '../features/push/NotificationOpen';
```

- [ ] **Step 8: In `src/app/App.tsx`, replace**

```tsx
      <AppBadge />
      <AppRoutes />
```

with:

```tsx
      <AppBadge />
      <PushSync />
      <NotificationOpen />
      <AppRoutes />
```

- [ ] **Step 9: Run everything**

Run: `npm test && npm run typecheck`
Expected: all pass, exit 0.

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "feat: sync the push reminder list and open the tapped reminder

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Phone checklist, build, local rehearsal, hand-off

The notifications have to be seen on both phones, with the app closed. The checklist gains items 26–32 for the iPhone and the Android phone. Before the hand-off, a local rehearsal runs the real service worker against a local push service: desktop Chrome supports Web Push, so a real test notification can be received on the developer machine.

**Files:**
- Modify: `docs/iphone-checklist.md`

**Interfaces:**
- Consumes: everything above
- Produces: checklist items 26–32

- [ ] **Step 1: In `docs/iphone-checklist.md`, replace**

```markdown
25. **Storage:** Settings shows no storage warning (it only appears above 80% full).
```

with:

```markdown
25. **Storage:** Settings shows no storage warning (it only appears above 80% full).

**Notifications (Plan 4).** Run 26–32 on **both** phones: the iPhone (Home Screen app) and the Android phone (Chrome, or the installed app). Each phone keeps its own pets and turns notifications on for itself.

26. **Turn on:** open RepTender (iPhone: from the Home Screen icon, not Safari) → Settings → **Notifications** says "Off." → **Turn on notifications** → the phone asks to allow notifications → **Allow** → the card says "On. This phone gets feeding, care and vet reminders for the next 14 days…". In Safari on the iPhone the card instead explains that the Home Screen app is needed, with no buttons. If you tapped **Don't Allow**, the card shows where to allow it again (iPhone: Settings → Notifications → RepTender; Android: long-press the icon → App info → Notifications).
27. **Test notification:** **Send a test notification** → "Test sent." Lock the phone: within about 10 seconds "RepTender · Test notification: reminders will arrive like this." arrives (Android: the status bar shows the white eye icon). Tap it: RepTender opens on Settings.
28. **Real reminder with the app closed:** pick a pet → **Vet visits** → add a visit with **Next appointment** today at the current time + 2 hours 5 minutes. Wait 5 seconds (the list is sent 2 seconds after a change), then close RepTender completely (swipe it away). About 5 minutes later "Vet in 2 hours · <pet>" arrives, within a minute of the time. Tap it: the app opens on that pet's **Vet visits** screen. Delete the test visit afterwards.
29. **Tap with the app open:** with RepTender open on another tab (e.g. Schedule), repeat 28 with a new test visit (or 27, which opens Settings): tapping the notification switches the app to that screen. Delete the test visit.
30. **Feeding reminders (next real due feeding):** at the pet's next due time "Feed <pet> · <qty> <food>" arrives; tapping it opens the pet's profile. If you don't log the feeding, "<pet> is 1 day late" arrives at 9:00 AM the next morning. Log a feeding before 9:00 AM another time: that follow-up never comes. Care tasks arrive at their time (or 9:00 AM) as "<task> · <pet or All pets>" and open the Schedule.
31. **Turn off:** Settings → **Turn off notifications** → "Off." and "Notifications are off for this phone." The next due reminder doesn't arrive. Turn notifications on again afterwards (26).
32. **Badge and backups after turning on:** recheck item 21 (on iOS the badge may only appear once notifications are allowed). Then export a backup and import that same file on the same phone (as in item 23): afterwards the Notifications card still says "On." and **Send a test notification** still works (backups never carry the notification settings).
```

- [ ] **Step 2: Run everything, then build**

Run: `npm test && npm run typecheck && npm run build`
Expected: all tests pass (app and server); the build has no chunk-size warning and lists `dist/sw.js`; `dist/push-sw.js` and `dist/icons/badge-96.png` exist. Run `npm test` two more times: it must pass every time, with no "not wrapped in act(...)" warnings and no unhandled errors in the output.

- [ ] **Step 3: Rehearse on localhost (Git Bash, desktop Chrome)**

A service worker only exists in a build, so this uses `vite preview` (port 4173, allowed by the service's default `ALLOWED_ORIGINS`) and a local push service with the throwaway keys from Task 3 (`server/data/dev.env`; make them again as in Task 3's local run if the file is gone).

```bash
VITE_PUSH_SERVER_URL=http://localhost:8787 npm run build
(cd server && set -a && . data/dev.env && set +a && PORT=8787 node src/main.js) &
npm run preview
```

Open `http://localhost:4173/RepTender/` in desktop **Chrome** (not the Claude browser pane: it can't register service workers, and it blocks notifications). Add a pet by hand (Load sample pets only exists in dev builds). Then:
1. Settings → **Notifications** says "Off." → **Turn on notifications** → Chrome asks → **Allow** → "On." and "Notifications are on." About 2 s later `server/data/state.json` has one device.
2. **Send a test notification** → "Test sent." and a desktop notification "RepTender · Test notification: reminders will arrive like this." Click it: the tab shows Settings.
3. The pet → **Vet visits** → add a visit with **Next appointment** today at the current time + 2 hours 3 minutes. Within 5 seconds `state.json` lists "Vet in 2 hours · <pet>". About 3 minutes later that notification appears (within a minute of its time), also with the tab closed as long as Chrome runs. Click it: Chrome opens the pet's **Vet visits** screen.
4. Settings → **Turn off notifications** → "Off."; `state.json` has no devices.
5. DevTools → Application → Service workers: `sw.js` is activated and running with no errors; the Network panel shows `push-sw.js` loaded by the worker.

Stop both servers (Ctrl+C, then `kill %1`). Run `npm run build` once more **without** `VITE_PUSH_SERVER_URL` so `dist/` points at the real server, and `git status`: nothing to commit from the rehearsal (`dist/` and `server/data/` are ignored).

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "docs: add the notification checks to the phone checklist

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 5: Hand off for deploy (do not push, no server work)**

Report the final commit SHA and the `npm test` counts (app and server). **Do not push, do not merge, and do not touch the server.** The controller merges the branch to `main` locally, then runs Task 11: it deploys the push service first and pushes the app last, because the published app talks to `https://reptender.178-104-195-69.sslip.io` as soon as someone taps Turn on. There is no schema change in Plan 4 (still Dexie version 2), so the phones' data is untouched by the update.

---

### Task 11: Controller runbook: deploy the push service, then the app

**Who:** the controller only, never an implementer. It runs from Git Bash on the Windows machine, in the repo root (`/c/Users/seste/OneDrive/Desktop/Joseph/RepTender`), on `main` with Tasks 1–10 merged and committed. The server is the Hetzner VPS (Ubuntu 24.04, Node v22.23.1, Caddy 2.6.2), reached as `ssh root@178.104.195.69` (key `~/.ssh/id_ed25519`).

**Ground rules on that server:**
- StockDash runs there (services `stockdash`, `stockdash-frontend`, `stockdash-auth`, `caddy`), and its trading bots may be live. **Never restart, stop or edit any StockDash service or file.** Caddy is only *reloaded* (graceful, no dropped connections), and only after `caddy validate` passes.
- **Never use `sed` there** (commands passed through it lose their `$` signs). Files go by `scp` or `git archive | tar`; multi-line scripts go through `ssh … 'bash -s' <<'EOF'` with a **quoted** delimiter, so nothing is expanded on the Windows side.
- Never print or copy the VAPID private key. Never overwrite an existing `/etc/reptender-push.env` (new keys would break every phone's subscription).
- If a step's check fails, stop and use the rollback at the end; don't improvise on the live server.

**Files:**
- Uses: `server/` (committed), `server/deploy/reptender-push.service`
- Server: `/opt/reptender-push/` (code, root-owned), `/var/lib/reptender-push/` (state, service user), `/etc/reptender-push.env` (keys, root 0600), `/etc/systemd/system/reptender-push.service`, `/etc/caddy/Caddyfile` (+ one site block)

**Interfaces:**
- Consumes: the push service (Tasks 1–3), the app build (Tasks 4–10)
- Produces: `https://reptender.178-104-195-69.sslip.io/api/…` live; the app live at `https://josephsester.github.io/RepTender/`

- [ ] **Step 1: Pre-flight (read only)**

```bash
git status --short && git log --oneline -1
npm test && npm run build
curl -sS -o /dev/null -w 'StockDash before: %{http_code}\n' https://178-104-195-69.sslip.io/
ssh root@178.104.195.69 'bash -s' <<'EOF'
node -v
command -v node
caddy version
systemctl is-active caddy stockdash stockdash-frontend stockdash-auth
ss -ltn | grep -c ':8787 ' || true
id reptender-push 2>/dev/null || echo "no reptender-push user yet"
ls -l /etc/reptender-push.env 2>/dev/null || echo "no env file yet"
grep -n 'reptender' /etc/caddy/Caddyfile || echo "no reptender block yet"
EOF
```

Expected: a clean tree on the merged commit; tests and build pass; StockDash's status code (write it down for Step 7); `v22.23.1`; `/usr/bin/node`; `v2.6.2 …`; four lines `active`; `0` (port 8787 free); and the three "not yet" lines on a first deploy. **If `command -v node` prints another path**, change `ExecStart=/usr/bin/node src/main.js` in `server/deploy/reptender-push.service` to that path, commit it (`fix: use the server's node path in the push unit`), and continue.

- [ ] **Step 2: Create the service user and folders**

```bash
ssh root@178.104.195.69 'bash -s' <<'EOF'
set -euo pipefail
id reptender-push >/dev/null 2>&1 || useradd --system --home-dir /var/lib/reptender-push --no-create-home --shell /usr/sbin/nologin reptender-push
install -d -o root -g root -m 755 /opt/reptender-push
install -d -o reptender-push -g reptender-push -m 700 /var/lib/reptender-push
id reptender-push
ls -ld /opt/reptender-push /var/lib/reptender-push
EOF
```

Expected: `uid=… (reptender-push) gid=… (reptender-push)`; `/opt/reptender-push` owned by root (`drwxr-xr-x`), `/var/lib/reptender-push` owned by reptender-push (`drwx------`).

- [ ] **Step 3: Copy the code and install its dependency**

`git archive` sends exactly the committed `server/` folder (no `node_modules`, no `server/data`).

```bash
git archive --format=tar HEAD server | ssh root@178.104.195.69 'tar -x -C /opt/reptender-push --strip-components=1 --no-same-owner && ls /opt/reptender-push'
ssh root@178.104.195.69 'bash -s' <<'EOF'
set -euo pipefail
cd /opt/reptender-push
npm ci --omit=dev
node -e "require('web-push'); console.log('web-push ok')"
chown -R root:root /opt/reptender-push
EOF
```

Expected: `deploy  package-lock.json  package.json  src  test  vitest.config.js`; `added … packages`; `web-push ok`.

- [ ] **Step 4: Generate the VAPID keys on the server (only if there are none)**

Same keys as `npx web-push generate-vapid-keys`, written straight into the env file so the private key never appears on screen or leaves the server.

```bash
ssh root@178.104.195.69 'bash -s' <<'EOF'
set -euo pipefail
cd /opt/reptender-push
if [ -e /etc/reptender-push.env ]; then
  echo "env file exists: keeping its keys"
else
  umask 077
  node -e "const k = require('web-push').generateVAPIDKeys(); console.log('VAPID_PUBLIC_KEY=' + k.publicKey); console.log('VAPID_PRIVATE_KEY=' + k.privateKey); console.log('VAPID_SUBJECT=https://josephsester.github.io/RepTender/')" > /etc/reptender-push.env
  echo "env file written"
fi
chown root:root /etc/reptender-push.env
chmod 600 /etc/reptender-push.env
ls -l /etc/reptender-push.env
grep -c '^VAPID_' /etc/reptender-push.env
EOF
```

Expected: `env file written` (first deploy); `-rw------- 1 root root …`; `3`. (systemd reads the file as root before starting the service as `reptender-push`, so 0600 root is enough.)

- [ ] **Step 5: Install and start the systemd unit**

```bash
scp server/deploy/reptender-push.service root@178.104.195.69:/etc/systemd/system/reptender-push.service
ssh root@178.104.195.69 'bash -s' <<'EOF'
set -euo pipefail
systemd-analyze verify /etc/systemd/system/reptender-push.service || echo "verify: see the lines above"
systemctl daemon-reload
systemctl enable --now reptender-push
sleep 2
systemctl is-active reptender-push
journalctl -u reptender-push -n 5 --no-pager
curl -sS http://127.0.0.1:8787/api/health; echo
curl -sS http://127.0.0.1:8787/api/vapid-public-key; echo
ss -ltn | grep ':8787 '
ls -l /var/lib/reptender-push
EOF
```

Expected: no complaint about `reptender-push.service` from `systemd-analyze verify` (lines about other units can be ignored); `active`; the journal shows `reptender-push listening on http://127.0.0.1:8787 (0 devices)`; `{"ok":true}`; `{"publicKey":"B…"}`; the listener is `127.0.0.1:8787` only (not `0.0.0.0`); the state folder is still empty (the file appears with the first device). If it isn't active: `journalctl -u reptender-push -n 30 --no-pager`, fix, `systemctl restart reptender-push`.

- [ ] **Step 6: Add the Caddy site block (back up, validate, reload)**

The new block gets its own hostname (sslip.io resolves `reptender.178-104-195-69.sslip.io` to the server), so Caddy obtains a separate certificate and StockDash's blocks, its `forward_auth` login gate and the global options (HTTP/3 off) are untouched. No `log` directive: access logs would record device ids.

```bash
ssh root@178.104.195.69 'bash -s' <<'EOF'
set -euo pipefail
BACKUP=/etc/caddy/Caddyfile.bak-$(date +%F-%H%M)-before-reptender
cp -a /etc/caddy/Caddyfile "$BACKUP"
echo "backup: $BACKUP"
if grep -q 'reptender.178-104-195-69.sslip.io' /etc/caddy/Caddyfile; then
  echo "block already present"
else
  cat >> /etc/caddy/Caddyfile <<'CADDY'

# RepTender push reminders (server/ in github.com/JosephSester/RepTender). Public API, no StockDash login.
reptender.178-104-195-69.sslip.io {
	reverse_proxy 127.0.0.1:8787
}
CADDY
fi
if caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile; then
  systemctl reload caddy
  systemctl is-active caddy
else
  cp -a "$BACKUP" /etc/caddy/Caddyfile
  echo "VALIDATE FAILED: Caddyfile restored, caddy not reloaded"
  exit 1
fi
tail -6 /etc/caddy/Caddyfile
EOF
```

Expected: `backup: /etc/caddy/Caddyfile.bak-…-before-reptender`; `Valid configuration`; `active`; the tail shows the new block. Caddy now requests the certificate for the new name over port 80 (already open; ufw allows 22, 80, 443/tcp, nothing to change).

- [ ] **Step 7: Verify the new hostname and StockDash from outside**

```bash
curl -sS --retry 6 --retry-delay 10 --retry-all-errors https://reptender.178-104-195-69.sslip.io/api/vapid-public-key; echo
curl -sS -o /dev/null -w 'preflight %{http_code}\n' -X OPTIONS -H 'Origin: https://josephsester.github.io' -H 'Access-Control-Request-Method: PUT' -H 'Access-Control-Request-Headers: content-type' https://reptender.178-104-195-69.sslip.io/api/devices/0123456789abcdef0123456789abcdef
curl -sS -D - -o /dev/null -X OPTIONS -H 'Origin: https://josephsester.github.io' -H 'Access-Control-Request-Method: PUT' https://reptender.178-104-195-69.sslip.io/api/devices/0123456789abcdef0123456789abcdef | grep -i '^access-control-allow-origin'
curl -sS -o /dev/null -w 'other origin %{http_code}\n' -H 'Origin: https://evil.example' https://reptender.178-104-195-69.sslip.io/api/vapid-public-key
curl -sS -o /dev/null -w 'test unknown device %{http_code}\n' -X POST https://reptender.178-104-195-69.sslip.io/api/devices/0123456789abcdef0123456789abcdef/test
curl -sS -o /dev/null -w 'StockDash %{http_code}\n' https://178-104-195-69.sslip.io/
curl -sS -o /dev/null -w 'StockDash http %{http_code}\n' http://178.104.195.69/
ssh root@178.104.195.69 'systemctl is-active stockdash stockdash-frontend stockdash-auth caddy reptender-push'
```

Expected: `{"publicKey":"B…"}` (the same key as Step 5; the first call may take up to a minute while the certificate is issued); `preflight 204`; `access-control-allow-origin: https://josephsester.github.io`; `other origin 403`; `test unknown device 404`; StockDash answers with the same code as in Step 1; five lines `active`. If StockDash answers differently from before, restore the Caddyfile backup (rollback below) and stop.

- [ ] **Step 8: Push the app**

```bash
GH_TOKEN="$(gh auth token --user JosephSester)" git push
GH_TOKEN="$(gh auth token --user JosephSester)" gh run watch --repo JosephSester/RepTender --exit-status
curl -s https://josephsester.github.io/RepTender/sw.js | grep -o 'importScripts("push-sw.js")'
curl -s -o /dev/null -w 'push-sw.js %{http_code}\n' https://josephsester.github.io/RepTender/push-sw.js
curl -s -o /dev/null -w 'badge %{http_code}\n' https://josephsester.github.io/RepTender/icons/badge-96.png
```

Expected: the push succeeds; the workflow (now with `npm ci --prefix server --omit=dev`, then app and server tests) is green; `importScripts("push-sw.js")`; `push-sw.js 200`; `badge 200` (GitHub Pages can take a minute or two to serve the new files).

- [ ] **Step 9: First phone check, then the checklist**

Open the app on a phone, accept "Update available — tap to refresh", then Settings → Notifications → Turn on → Send a test notification (checklist items 26–27). On the server, `ssh root@178.104.195.69 'journalctl -u reptender-push -n 20 --no-pager; ls -l /var/lib/reptender-push'` shows no errors and a `state.json` (0600, owner reptender-push). The user then runs `docs/iphone-checklist.md` items 26–32 on both phones; results (especially the iOS open items in spec §11) go in the Plan 4 ledger.

- [ ] **Step 10: Later updates and rollback (reference)**

- **Update the push service** after a change in `server/`: Step 3 (archive + `npm ci --omit=dev`), then `scp` the unit again only if it changed (`systemctl daemon-reload`), then `ssh root@178.104.195.69 'systemctl restart reptender-push && systemctl is-active reptender-push'`. Keys and `state.json` stay. Never re-run Step 4 with the env file removed.
- **Logs:** `ssh root@178.104.195.69 'journalctl -u reptender-push -n 50 --no-pager'`.
- **Rollback of the server part** (StockDash keeps running throughout):

```bash
ssh root@178.104.195.69 'bash -s' <<'EOF'
set -euo pipefail
systemctl disable --now reptender-push || true
LATEST=$(ls -1t /etc/caddy/Caddyfile.bak-*-before-reptender | head -1)
cp -a "$LATEST" /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && systemctl reload caddy
systemctl is-active caddy stockdash stockdash-frontend stockdash-auth
EOF
```

  The app keeps working without the server: the Notifications card then says "Couldn't reach the reminder server", and everything else (badge, Calendar reminders, data) is unaffected.

---

## Plan 4 done when

- `npm test` (app and server suites), `npm run typecheck` and `npm run build` pass; the GitHub Actions deploy is green.
- The push service runs on the VPS as `reptender-push.service` (user `reptender-push`, `127.0.0.1:8787`), `https://reptender.178-104-195-69.sslip.io/api/vapid-public-key` answers, and StockDash answers exactly as before.
- On localhost (Task 10 Step 3): turn on, a real test notification, a reminder at its time, click-through to the right screen, turn off.
- On both phones: checklist items 26–32 pass, or their outcome is recorded in the Plan 4 ledger.

**After Plan 4:** possible follow-ups depend on the phone results: notification actions ("Fed it" / "Done") that log from the notification, a per-kind on/off (feedings / care / vet), and quiet hours.

## Spec coverage (self-review)

| Spec (`2026-11-22-reptender-push-notifications-design.md`) | Where |
|---|---|
| §3 own hostname behind the existing Caddy, no StockDash login, StockDash unaffected | Task 11 Steps 6–7 |
| §3 Node 22 service, `web-push`, systemd unit with a dedicated user and hardening, secrets in `/etc/reptender-push.env` | Tasks 1, 3, 11 |
| §4.1 API, CORS (app + local origins), device id format, validation, body limit, max reminders, device cap | Tasks 1, 3 |
| §4.2 JSON state that survives restarts, atomic saves, corrupt file handling | Task 2 |
| §4.3 scheduler: every 60 s, once per reminder, re-PUT safe, stale skip, 404/410 removes the device, retries | Task 2 (+ `main.js`, Task 3) |
| §4.4 no secrets in logs, no Caddy access log | Tasks 2, 3, 11 |
| §5.1 reminder content: feeding due, one late follow-up at 09:00, care at time of day or 09:00, vet 18:00 the day before and 2 h before, stable ids, 14-day window | Task 4 |
| §5.2 root-level sync, debounced 2 s, only when changed, on start / foreground / online | Task 9 |
| §5.3 Settings card: status, turn on (permission → subscribe → PUT), test, turn off, iOS Home Screen and unsupported texts, `role="alert"`, double-tap guards, privacy line | Tasks 7, 8 |
| §5.4 device fields in Settings without a schema bump, excluded from backups, kept on restore | Task 6 |
| §5.5 service worker via `importScripts`: notification with icon, badge, tag; click focuses or opens the hash route | Tasks 5, 9 |
| §3 server URL as one constant, overridable via Vite env | Task 7 |
| §9 tests for the builder, server validation/store/scheduler/sender/API, card, sync, open, service worker; CI runs both | Tasks 1–9 |
| §10 controller deploy runbook, app pushed last | Task 11 |
| Phone checklist (turn on, test, real reminder with the app closed, tap opens the right pet, turn off) | Task 10 |

## Spec ambiguities resolved in this plan

- **Server language and store:** plain JavaScript ES modules (no build step, runs directly on Node 22) with a JSON file store (a handful of devices; `node:sqlite` is still experimental on Node 22).
- **Server tests:** run by the root Vitest (`vitest run --root server`, node environment); `npm test` runs both suites; `server/` has no devDependencies. CI additionally runs `npm ci --prefix server --omit=dev` to check the lockfile the server installs.
- **CORS:** `http://localhost:4173` (`vite preview`) is allowed besides `:5173`, because only a build has a service worker. Calls without an `Origin` header are allowed (curl), browser calls from other origins get 403.
- **Endpoint allow-list:** subscriptions must point at FCM, Apple, Mozilla or Windows push hosts, so the service can't be used to send requests elsewhere.
- **Stale window:** 12 hours instead of the suggested ~36 h (a late "Vet in 2 hours" is wrong; feedings have their next-morning follow-up). "Sent" marks are kept 2 days; devices idle for 60 days are dropped and re-added by their next sync.
- **Refused sends:** 404/410 remove the device; 429/5xx/network retry next minute; any other 4xx gives up on that reminder (no retry loop).
- **Grace:** the phone keeps reminders up to 10 minutes past in its list, so a sync can't remove one before the server's tick sends it.
- **Care occurrences:** every occurrence in the 14 days, assuming each is done on its due day (a late daily task keeps reminding daily). Feedings get only the next due + one late follow-up, as decided. Pets never fed get no feeding reminder.
- **Ids and text:** `kind:entity:ISO time` ids; vet ids include the appointment so two visits naming one appointment remind once; text cut to the server's limits; odd imported ids sanitized (Home as the route).
- **Card status "On":** `pushEnabled` and a live browser subscription and permission `granted`; otherwise Off, and Turn on repairs it with the same device id.
- **Initial PUT:** Turn on registers the device with an empty list; `PushSync` sends the real list right after (one place builds the list).
- **"Payload hash":** the JSON text of the last successful send is compared instead of a hash (same effect, simpler). The current subscription is read on every sync.
- **Turn off order:** stop syncing first, then unsubscribe and DELETE, best effort (a dead subscription makes the server forget the device anyway).
- **Backups:** push fields excluded from export, ignored on import, and this phone's values kept on restore.
- **Badge image:** a new monochrome `badge-96.png` rendered by the existing icon script.
- **Key generation:** `web-push`'s `generateVAPIDKeys()` (what `npx web-push generate-vapid-keys` runs), written straight into the env file so the private key is never shown; an existing env file is never overwritten.
