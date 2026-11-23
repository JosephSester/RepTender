# RepTender: Push Notifications Design

**Date:** 2026-11-22
**Status:** Approved by the user (design decided 2026-11-22). Implemented by Plan 4 (`docs/superpowers/plans/2026-11-22-reptender-plan-4-push-notifications.md`).
**Extends:** `docs/superpowers/specs/2026-11-08-reptender-design.md` §8 Reminders, whose "Future (not v1)" note planned real push through a free scheduler and Web Push. This replaces that note; the badge and the `.ics` Calendar reminders stay as they are.

## 1. Summary

RepTender sends real notifications for feedings, care tasks and vet appointments, also when the app is closed. Each phone still keeps its own data on the device. When notifications are turned on, the phone hands the **next 14 days of reminders** (title, short text, time, screen to open) to a small push service on the user's existing Hetzner VPS. The service sends each reminder at its time through the standard **Web Push** protocol (VAPID). It is the same path on both phones: Chrome on the owner's Android phone, and the Home Screen web app on the kid's iPhone (iOS 16.4+).

## 2. Goals and non-goals

**Goals**
- Notifications at the right time with the app closed: feeding due, one "N is 1 day late" follow-up, care tasks, and vet appointments (the evening before and 2 hours before).
- One tap in Settings to turn notifications on, send a test, or turn them off, per phone.
- Tapping a notification opens the app on the right screen.
- No accounts, no sync of pet data, nothing new to pay for. StockDash on the same server must not be affected.

**Non-goals**
- Syncing data between phones, or sending one phone's reminders to the other phone.
- Reminders computed on the server. The server never sees pet records, only the finished reminder list.
- Repeating reminders. The one late follow-up is the only nag.
- Snooze or "mark as done" buttons on the notification (possible later via notification actions).

## 3. Architecture

```
Phone (RepTender PWA)                                     Hetzner VPS (Ubuntu 24.04)
  Dexie data ──► buildPushReminders() ──► PushSync ──PUT──► Caddy  reptender.178-104-195-69.sslip.io
                                                              │   (Let's Encrypt, no StockDash login)
  Settings → Notifications ── turn on / test / off ──────────►│
                                                              ▼
                                                     reptender-push (Node 22, 127.0.0.1:8787)
                                                       JSON store /var/lib/reptender-push/state.json
                                                       scheduler: every 60 s, send what is due
                                                              │ Web Push (VAPID, web-push library)
  Service worker  ◄── push ── FCM (Android) / Apple Web Push (iPhone) ◄──┘
  (public/push-sw.js: show notification; on tap open/focus the app at the reminder's screen)
```

| Piece | Where | Choice |
|---|---|---|
| Push service | `server/` in this repo, own `package.json` | Node 22, plain `node:http`, one dependency: `web-push@3.6.7` (VAPID). Plain JavaScript (ES modules), so it runs without a build step. |
| Process | systemd `reptender-push.service` | Dedicated system user `reptender-push`, `Restart=always`, listens on `127.0.0.1:8787` only, hardening (`NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, private /tmp and devices, only `/var/lib/reptender-push` writable). |
| Secrets | `/etc/reptender-push.env` (root, 0600) | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, generated on the server, never committed. |
| HTTPS | Existing Caddy 2.6.2 | A new site block `reptender.178-104-195-69.sslip.io { reverse_proxy 127.0.0.1:8787 }`. sslip.io resolves any `*.178-104-195-69.sslip.io` name to the server; Caddy gets the certificate itself. The StockDash blocks, its login gate and the global options are not touched. |
| Server address in the app | `src/lib/pushApi.ts` | One constant `https://reptender.178-104-195-69.sslip.io`, overridable with `VITE_PUSH_SERVER_URL` for local runs. |
| Service worker | `vite-plugin-pwa` `generateSW`, `registerType: 'prompt'` (unchanged) | `workbox.importScripts: ['push-sw.js']` loads a small static `public/push-sw.js` with the `push` and `notificationclick` handlers. `injectManifest` is not needed. |

## 4. Push service

### 4.1 API

All responses are JSON with `Cache-Control: no-store`. CORS allows only `https://josephsester.github.io`, plus `http://localhost:5173` (dev) and `http://localhost:4173` (`vite preview`, the only local mode with a service worker), configurable with `ALLOWED_ORIGINS`. A browser request from any other origin gets 403. Requests without an `Origin` header (curl on the server) are allowed.

| Method and path | Body | Answer |
|---|---|---|
| `GET /api/health` | | `{ ok: true }` |
| `GET /api/vapid-public-key` | | `{ publicKey }` |
| `PUT /api/devices/:deviceId` | `{ subscription, reminders: [{ id, at, title, body?, url? }], tz? }` | 200 `{ ok, reminders: n }`. Replaces the device's subscription and list. |
| `DELETE /api/devices/:deviceId` | | 204 (also for an unknown device) |
| `POST /api/devices/:deviceId/test` | | 200 sent · 404 unknown device · 410 subscription gone (device removed) · 502 push service refused |

**Device id:** 128 random bits made on the phone at the first "Turn on", sent as 32 lowercase hex digits. It is the only credential (a bearer secret in the URL), so the format is checked strictly (`^[0-9a-f]{32}$`) and it is never logged in full (6 characters at most).

**Validation (400 with a message):** `Content-Type: application/json` (else 415); body at most 128 KB (413); `subscription.endpoint` must be `https:` on a known push service host (`fcm.googleapis.com`, `*.push.apple.com`, `*.push.services.mozilla.com`, `*.notify.windows.com`), with no port or credentials, at most 1024 characters, so the server never sends requests anywhere else; `keys.p256dh` and `keys.auth` base64url of plausible length; at most 200 reminders with unique ids (`[A-Za-z0-9:._-]`, up to 120 characters), a parseable `at` (stored as ISO UTC), a non-blank title up to 120 characters, a body up to 240, and a `url` that is an app hash route (`#/…`, letters, digits, `/ _ -` only); `tz` a string up to 64 characters (kept for reference only: reminder times are absolute). At most 50 devices (503), so a stranger can't fill the disk.

### 4.2 Data

One JSON file, `/var/lib/reptender-push/state.json`:
`{ version: 1, devices: { [deviceId]: { subscription: { endpoint, keys }, reminders, tz, sent: { [reminderId]: sentAtMs }, createdAt, updatedAt } } }`.
A handful of devices makes a database unnecessary. Every change is saved by writing a temp file and renaming it over the old one (no half-written file after a crash), one save at a time. An unreadable file is moved aside (`state.json.corrupt-<time>`) and the service starts empty; the phones re-send everything on their next sync.

### 4.3 Scheduler

Every 60 s (and once at start), for each device and each reminder whose `at` has passed and that has no "sent" mark:
- Older than **12 hours** (the server was down): marked as sent without sending. A stale "Vet in 2 hours" is wrong, and a missed feeding still gets its next-morning follow-up. (The brief suggested about 36 h; 12 h was chosen for this reason.)
- Otherwise it is sent: `{ title, body, url, tag: id }`, TTL 6 hours, urgency high.
- Result **ok** → marked as sent. **404/410** → the subscription is dead: the device is removed. **429, 5xx or a network error** → retried on the next tick (until it turns stale). **Any other refusal** (400, 403, 413) → marked as sent and logged, so it isn't retried every minute.

"Sent" marks are kept for 2 days, so a phone that re-sends a list containing a reminder already sent never gets it twice, also across restarts (the marks are saved). A device that hasn't synced for 60 days is removed; its next sync adds it back. Only one tick runs at a time.

### 4.4 Logs

journald gets the start line, device ids cut to 6 characters with "unsubscribed, removed" / "idle, removed" / "reminder refused", and request failures. No subscription endpoints, keys or reminder texts. The Caddy site block has no `log` directive (access logs would hold device ids).

## 5. App changes

### 5.1 Reminder content (`src/domain/pushReminders.ts`, pure)

`buildPushReminders(feedings, care, vets, now)` reuses the existing rules (`nextFeedingDue`, `careNextDue`, `feedingEvent`, `careEvent`, `vetEvent`) and returns every reminder from `now − 10 min` to `now + 14 days`, sorted, at most 100:

| Reminder | When | Title / text | Opens |
|---|---|---|---|
| Feeding due | next due time (`usualFeedTime`, the push-back override, …) | "Feed Noodle · 1 Pinky mouse" / "Tap to log the feeding." | `#/pets/<id>` |
| Feeding late | 09:00 the morning after the due day | "Basil is 1 day late" / "Feed Basil · 2 Crickets was due yesterday." | `#/pets/<id>` |
| Care task | every occurrence in the window, at its time of day or 09:00, assuming it is done on its due day (a late daily task keeps reminding daily) | "Spot clean · Noodle" (or "· All pets") / "Tap to tick it off on the Schedule." | `#/schedule` |
| Vet, evening before | 18:00 the day before | "Vet tomorrow · Ziggy" / "10:30 AM at Exotic Vets" | `#/pets/<id>/vet` |
| Vet, soon | 2 hours before | "Vet in 2 hours · Ziggy" / same | `#/pets/<id>/vet` |

Ids are stable per occurrence: `<kind>:<pet or task id>:<ISO time>` (vet: `<kind>:<pet id>:<appointment ISO>:<ISO time>`, so two visits naming the same appointment remind once). Logging a feeding moves the due date, so both feeding reminders get new ids and the old ones disappear from the list: the late follow-up never fires for a pet that was fed. Pets never fed (no due time), archived pets and tasks of archived pets get no reminders. The 10-minute grace keeps a reminder that has just passed in the list, so a re-sync can't remove it before the server's 60 s tick sends it. Titles and texts are cut to the server's limits, and ids from odd imported data are made safe.

### 5.2 Sync (`src/features/push/PushSync.tsx`)

A root-level component like `AppBadge` (renders nothing, mounted in `App`). While notifications are on, it builds the list from `useScheduleSources()` plus the active pets' vet visits, and PUTs `{ subscription, reminders, tz }` **2 s after the last change**, only when the JSON differs from the last successful send. It also sends on app start, and again (even if unchanged) when the app returns to the foreground or goes back online. Requests run one at a time, in order. Failures are silent and retried on the next foreground/online. Without a browser subscription (blocked in the phone settings) it sends nothing.

### 5.3 Settings → Notifications card (`src/features/push/NotificationsCard.tsx`)

- **iPhone in Safari (not the Home Screen app):** explains that notifications only work from the Home Screen icon, and how to add it. No buttons.
- **No Push API:** "This browser can't show notifications from RepTender. On iPhone this needs iOS 16.4 or later and the Home Screen app."
- **Off:** "Turn on notifications". The tap calls `Notification.requestPermission()` first (iOS only prompts inside the tap), then waits for the active service worker, fetches the VAPID key, subscribes (reusing a subscription made with the same key, replacing one made with another key), PUTs the device and saves `pushDeviceId` + `pushEnabled: true`. If permission is blocked, the card shows where to allow it.
- **On:** "Send a test notification" (through the server, the same path as reminders) and "Turn off notifications" (stops syncing, unsubscribes, DELETE; the last two are best effort).
- A privacy line says what is kept on the server. Errors show inline in `role="alert"`, success notes in `role="status"`. Every button is guarded against double taps.

### 5.4 Device settings and backups

`Settings` gains two optional fields in the existing single row: `pushDeviceId` and `pushEnabled`. They are not indexed, so the Dexie schema stays at version 2 (no upgrade). **Backups leave them out, and a restore keeps this phone's own values** and ignores any in the file. Restoring a backup on the other phone (or a new phone) must not make two phones share one server entry (each would overwrite the other's subscription and reminders), and "on" would be wrong without that phone's own browser subscription.

### 5.5 Service worker (`public/push-sw.js`)

- `push`: always shows a notification (iOS stops delivering to web apps whose pushes show nothing): title, body, the app icon, a monochrome `icons/badge-96.png` (Android status bar), `tag` = reminder id (a re-send replaces rather than stacks), `data.url`. A broken payload still shows "RepTender".
- `notificationclick`: closes the notification. If the app is open, focuses it and posts `{ type: 'reptender-open', url }`; `NotificationOpen` (mounted in `App`) navigates there. Otherwise opens `<scope><url>`. Only hash routes are accepted.
- It loads through Workbox `importScripts`, so it ships with the app's normal update prompt. Because the page code itself comes from the precache, the new Notifications card only appears once the new service worker (with the push handlers) is active.

## 6. Privacy

The server stores, per phone: the random device id, the browser push subscription (endpoint URL and its encryption keys), the phone's time zone name, and the next 14 days of reminders: title (contains pet names, food items, care task names), short text (a vet appointment's time and clinic name), time, and screen route. It stores no pet records, photos, notes, weights, backups or anything identifying the person. Push messages are end-to-end encrypted to the phone (Web Push encryption), so Google and Apple relay but can't read them. Turning notifications off deletes the phone's entry. Nothing is logged that could identify a subscription. The card explains this in one sentence.

## 7. Platform constraints

- **iPhone:** web push needs iOS/iPadOS 16.4+ and the app opened from the Home Screen icon. Safari tabs have no `PushManager`. Permission must be requested inside a tap. Every push must show a notification. The Home Screen app's badge (spec §8) may only appear after notification permission is granted, so checklist item 21 is re-checked after turning notifications on.
- **Android (Chrome):** works in the browser and in the installed app. The status-bar icon uses the badge image's alpha channel (white eye silhouette).
- **Clock:** reminder times are absolute (ISO UTC) and were computed in the phone's time zone. A phone that changes time zone re-syncs on the next foreground.
- **Freshness:** the server only knows what the phone sent last. If the app isn't opened for two weeks, the list runs out (the late follow-up and care occurrences still cover the first days). Data changed on the phone reaches the server ~2 s later, while the app is open.

## 8. Failure modes

| Failure | Effect | Handling |
|---|---|---|
| Server or Caddy down | No notifications; Turn on / test show "Couldn't reach the reminder server" | systemd restarts it; missed reminders under 12 h old are sent after restart; the app re-sends on the next foreground |
| Push service says 404/410 (unsubscribed, app deleted, permission revoked) | | Device removed on the server. If the phone turns on again, the same device id is re-registered |
| Phone offline at reminder time | Delivered when it comes back, within the 6 h TTL | |
| Phone offline when data changes | Server keeps the old list (e.g. a late follow-up for a pet already fed) | Re-sent on `online` / foreground; the follow-up is at most one wrong notification |
| VAPID keys regenerated | Old subscriptions stop working (403 → "failed") | Never regenerate (the runbook keeps an existing env file). If it happens: each phone turns notifications off and on |
| State file corrupt | Service starts empty | File kept aside; phones re-send on next sync |
| Abuse with a guessed device id | 2^128 ids; at most 50 devices; strict validation; endpoints only on known push hosts | |
| Old app version (service worker without push handlers) | | The card only exists in the build that also ships the handlers (see §5.5) |

## 9. Testing

- **Vitest, pure logic:** `buildPushReminders` (each reminder kind, late follow-up appearing and disappearing, window and grace, care occurrences, vet dedupe, caps and server limits, odd ids, invalid dates, several time zones).
- **Vitest, push service (`npm run test:server`, node environment):** validation; the JSON store (restart, ordered saves, corrupt file); the scheduler with a fake clock and a stubbed sender (once per reminder, re-PUT, restart, stale, gone/retry/failed, idle devices, no overlapping ticks); the sender's status mapping with a fake `web-push`; the HTTP API on an ephemeral port (CORS, routes, limits, 413/415/503, persistence).
- **Component tests:** the Notifications card with stubbed `Notification`, `PushManager`, `navigator.serviceWorker` and `fetch` (unsupported, iPhone Safari, turn on, permission denied, server down, double tap, test, 410, turn off), `PushSync` (first send, re-send on data change, no re-send when unchanged, foreground, online retry, off), `NotificationOpen`, and `push-sw.js` run against a fake service worker global. Every test waits for in-flight work before it ends.
- `npm test` runs both suites; CI also runs `npm ci --prefix server --omit=dev` so the server's lockfile is checked on every push.
- **On the phones:** `docs/iphone-checklist.md` items 26–32.

## 10. Deployment

The controller does the server work over SSH as root (Plan 4, final task): create the user and folders, copy `server/` with `git archive`, `npm ci --omit=dev`, generate VAPID keys into `/etc/reptender-push.env` only if it doesn't exist, install and start the systemd unit, back up the Caddyfile, append the site block, `caddy validate`, `systemctl reload caddy`, and check both the new hostname and StockDash. Only then is the app pushed to `main` (GitHub Pages). No sed is used on the server (it strips `$` there): files go by scp, and scripts by quoted heredocs.

## 11. Open items to check on the device

- iOS: that the permission prompt appears when the tap first awaits nothing but `requestPermission()`, and that `pushManager.subscribe()` after the key fetch still succeeds.
- iOS: that tapping a notification with the app closed opens the Home Screen app at the reminder's screen (`clients.openWindow`).
- Android: the badge icon shows as the white eye.
