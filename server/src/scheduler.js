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
          const sentTo = device.subscription.endpoint;
          const result = await send(device.subscription, notificationFor(r));
          if (result === 'gone') {
            // A re-PUT during the send may have replaced the subscription: only forget the one that failed.
            if (store.get(id)?.subscription.endpoint === sentTo) {
              store.remove(id);
              changed = true;
              log(`device ${shortId(id)} unsubscribed, removed`);
            }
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
