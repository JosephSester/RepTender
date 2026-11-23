# SDD ledger — plan: docs/superpowers/plans/2026-11-22-reptender-plan-4-push-notifications.md

Spec: docs/superpowers/specs/2026-11-22-reptender-push-notifications-design.md (+ 2026-11-08-reptender-design.md)
Branch: feat/plan-4-push (from main 96dd094)

## Pre-flight scan
Plan author applied tasks 1–10 in order to a fresh clone of main (5e63865) in %TEMP%: every old_string matched once, every RED step failed as described, tsc clean after each task, app tests 394→449 and server tests 8→33 all green, build clean with importScripts("push-sw.js") in dist/sw.js, 3 consecutive green runs (no act()/stderr/unhandled), reminder tests green under UTC/London/Tokyo, re-applying the plan text reproduced the same tree; local push-service run with real VAPID keys exercised GET key, PUT device, test send → 410 → device removed, 60 s tick, CORS from a preview build. Not covered: a real notification on a device; runbook commands only syntax-checked.

| Pair / task | Finding |
|---|---|
| T1 validation ↔ T2 store/scheduler ↔ T3 API | consistent (validated) |
| T4 pushReminders ↔ T9 PushSync | consistent (validated) |
| T5 push-sw.js ↔ T9 NotificationOpen | consistent (validated) |
| T6 settings fields ↔ T7 client ↔ T8 card ↔ T9 sync | consistent (validated) |
| T11 runbook | controller-only (SSH to shared Hetzner server) |

Ruling: accept the plan author's resolutions (plain-JS server + JSON store, root Vitest for server tests, CORS incl. localhost:4173 and no-Origin, endpoint host allow-list, 50-device cap / 128 KB bodies, 12 h stale cutoff, 2-day sent marks, 60-day device expiry, retry policy, 10-min past window on the phone, care every occurrence, push fields excluded from backups, generateSW+importScripts, tap destinations) — consistent with the approved design and validated — cost if wrong: targeted follow-up edits.
Ruling: batch Tasks 1–3 (server package, store/scheduler, API — one plain-JS module tree with its own tests) into one implementer + one review; batch 5+6 (small, independent app pieces). Others one per dispatch.
Ruling: Task 10's localhost Chrome rehearsal and Task 11's runbook are done by the controller.

## Progress
Ruling: run Task 4 implementer concurrently with the read-only Tasks 1–3 review — disjoint files (src/domain vs server/), reviewer works from a pre-built diff file — cost if wrong: a fix round on 1–3 must rebase trivially (no file overlap)
Task 4: implemented 4e46475 (review running)
Task 4: complete (commits ddbd2b5..4e46475, review clean)
Task 4: ⚠️ resolved: archived pets — caller uses loadScheduleSources (listActivePets + task filter), verified in Plan 3 review; carry check to Task 9 review
Task 4: minor (deferred): vet body lacks clinic fallback; superseded later appointments still remind; Map id collision overwrite; clip may split surrogate; no DST-window test
Task 1-3: review — Important #1 (plan-mandated): WHATWG URL allows * ! $ & in hostnames while web-push uses legacy url.parse → potential SSRF. Controller check on server Node 22.23.1: url.parse keeps the full hostname for both PoCs → NOT exploitable there; fix anyway (defense in depth).
Ruling: fix #1 (hostname charset /^[a-z0-9.-]+$/), #2 (__proto__ reminder id / null-proto sent map), #3 (catch handler promise + process unhandledRejection logger), #4 (gone result removes device only if endpoint unchanged), #7 (malformed request target → 400, Allow header on 405) — cheap hardening of an internet-facing service — cost if wrong: small diff
Task 1-3: minor (deferred / runbook): #5 crash window double send; #6 streaming-limit untested; #8 state shape check; #9 no fsync; #10 EnvironmentFile can override HOST (runbook: never put HOST in env file); #11 device-cap lockout by junk registrations (runbook: how to clear); #12 CI only Node 24
Task 5-6: complete (commits baf4dfa..bc7a14b, review clean)
Task 5-6: minor (deferred): APP_ROUTE.test coerces non-strings (data.url may be stored as an array; click handler still safe); no truncation / tag-less push test; rejected openWindow just rejects waitUntil
Ruling: hold Task 7 dispatch until the server fix round commits — two implementers committing in one working tree risk index/lock collisions — cost if wrong: a few minutes of wall clock
Task 1-3: fix round 1 committed dcc8a8d (all 5 fixes; app 416 / server 36 tests green); scoped re-review running
Ruling: dispatch Task 7 implementer concurrently with the read-only server re-review — disjoint files — cost if wrong: trivial rebase
Task 1-3: re-review — fixes 2–5 ✅; #1 partial: %2e in host decoded by WHATWG but not url.parse (127.0.0.1%2e.fcm.googleapis.com → url.parse host 127.0.0.1) — confirmed locally
Ruling: controller fixes it directly (raw endpoint must match /^https:\/\/[a-z0-9.-]+\//i) + res.destroy when headers already sent + Allow: POST test — 4-line change while Task 7 runs — cost if wrong: one more review pass
Task 1-3: fix round 2 committed by controller (server tests 36/36); verified-by-reasoning: plain-host prefix means both parsers see the same host; final review re-checks
Task 7: implemented 6ba645b (app 428 / server 36); review running; Task 8 dispatched concurrently (disjoint files)
Task 7: review — Approved; Important #1 (plan-mandated): no fetch timeout → button can stay stuck. Ruling: controller adds a 15 s AbortController timeout (clears in finally) + VAPID key shape check (87 base64url chars) with 2 tests — cost if wrong: tiny
Task 7: complete (6ba645b + controller fix)
Task 7: minor (deferred): null applicationServerKey on some browsers → resubscribe each call; matchMedia unguarded; mock ready never resolves
Task 8: implemented 3d88362 (app 443 / server 36); review running; Task 9 dispatched concurrently
Task 8: review — Needs fixes: Important #1 (plan-mandated): pushDeviceId saved only after PUT succeeds → timed-out PUT + retry registers the phone twice (duplicate reminders, orphan never deleted). Minor #1 setState after unmount; #4 three tests end before settled state.
Ruling: controller fixes #1 (save new id before PUT, pushEnabled only after) + new test, #1-minor (mounted ref in run()), #4 (waitFor settled buttons) — small, same files — cost if wrong: final review catches
Task 8: complete (3d88362 + controller fix; card tests 14/14)
Task 8: minor (deferred): BLOCKED_TEXT shown twice after deny; permission read in render is not reactive; brief Off flicker during turn on/off
Task 9: implemented 277e556 (app 451 / server 36); review running
Task 9: review — Approved (archived pets excluded via listActivePets; cleanup complete). Minor: no unmount guard; no retry until next trigger; online ignored while hidden (untested); tests end at call count; debounce untested
Ruling: controller adds a 60 s retry after a failed sync + unmount guard + debounce test (Task 9 minors #1, #2, #5) — a server restart during deploy would otherwise leave a phone's list stale until the next change — cost if wrong: small
Task 9: complete (277e556 + controller fix); suite 3× green (app 454 / server 36)
Task 10: checklist items 26–32 committed (controller); build + localhost rehearsal next (controller)
Task 10: localhost rehearsal (controller, CDP-driven throwaway Chrome 157 profile, window offscreen): turn on → FCM endpoint registered, reminders on server; test push received+decrypted+displayed <1 s; "Vet in 2 hours · Noodle" displayed 8 s after its minute; turn off → 0 devices. Headless Chrome: subscribe() never answers (no GCM) — and once in headful too → ruling: 60 s subscribe timeout (adf8cbf). Not covered: clicking the OS notification (unit-tested), real phones (checklist 26–32).
Final review (Opus): Needs fixes — Important: re-enable while pushEnabled already true left server with empty list (PushSync deps unchanged). Fixed by PUSH_TURNED_ON window event (first attempt — toggling pushEnabled false→true — was racy under liveQuery coalescing; test proved it). Minors fixed: key lengths 87–88/22–24, server push timeout 10 s, keepAliveTimeout 125 s, .gitignore tsbuildinfo. Minors accepted: turn-off racing an in-flight PUT (self-heals via 410); permanent 4xx retried each minute while open.
Ruling: no scoped re-review of the final fix wave beyond the controller's RED/GREEN evidence — 3 small, test-covered changes; suite 3× green (app 456 / server 36) — cost if wrong: a follow-up fix after phone testing
Ruling (supersedes the line above): run a quick scoped re-review of a04a86a concurrently with deploy pre-flight — cheap, server code is in the deploy — cost if wrong: none
Final fix re-review: Approved (minor: theoretical race in the length-1 assertion; unpadded 88-char p256dh accepted, harmless)

## Deploy (Task 11, controller) — 2026-11-23 03:40–03:43 UTC
Pre-flight: StockDash https/http 302 before; node v22.23.1 at /usr/bin/node; caddy 2.6.2; 4 StockDash/caddy services active; :8787 free; no prior user/env/block.
Server: user reptender-push (uid 996); /opt/reptender-push from git archive of a04a86a, npm ci --omit=dev; /etc/reptender-push.env generated on the server (3 lines, root 0600, key never displayed); unit enabled+active, listening 127.0.0.1:8787 only; health ok; public key 87 chars.
Caddy: backup /etc/caddy/Caddyfile.bak-2026-11-23-0341-before-reptender; block appended; validate ok; graceful reload.
Outside checks: https://reptender.178-104-195-69.sslip.io/api/vapid-public-key ok (cert issued); preflight 204 with ACAO josephsester.github.io; other origin 403; unknown device test 404; StockDash https/http 302 (unchanged); 5 services active.
App: main fast-forwarded 96dd094..a04a86a, pushed; Pages deploy green; live sw.js has importScripts("push-sw.js"); push-sw.js 200; badge 200; live bundle index-Cc7nsX_9.js points at the sslip server (no localhost).
Pending: phone checklist 26–32 on both phones (user); first real-phone test also proves outbound sends from inside the systemd sandbox (if /test → 502, check journalctl and consider AF_NETLINK).
Runbook notes for later: device-cap lockout (503 too many devices) → stop service, remove unknown ids from /var/lib/reptender-push/state.json (or delete it; phones re-send on next foreground), start; env file must stay 3 lines (never HOST/DATA_DIR); Caddy's error log can record device ids during restarts (known gap vs spec §4.4); don't pipe `caddy validate` into tail inside an if (masks failure).
