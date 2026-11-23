import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getSettings } from '../../db/settings';
import { buildPushReminders, type PushReminder } from '../../domain/pushReminders';
import { putDevice, timeZone } from '../../lib/pushApi';
import { currentPushSubscription } from '../../lib/pushClient';
import { useNow } from '../../ui/useNow';
import { useScheduleSources } from '../schedule/scheduleSources';
import { useVetSources } from './pushSources';
import { PUSH_TURNED_ON } from './pushActions';

/** Changes are sent this long after the last one, so a burst of edits makes one request. */
export const SYNC_DELAY_MS = 2000;

/** A failed send is tried again this long after, while the app stays open (the server may be restarting). */
export const RETRY_DELAY_MS = 60_000;

/** Sends this phone's subscription and reminder list; skips the request when it matches the last one sent. False when the send failed. */
async function sync(deviceId: string, list: string, lastSent: { current: string | undefined }): Promise<boolean> {
  const subscription = await currentPushSubscription();
  if (!subscription) return true; // blocked or removed in the phone settings: Settings shows Off
  const payload = { subscription: subscription.toJSON(), reminders: JSON.parse(list) as PushReminder[], tz: timeZone() };
  const text = JSON.stringify(payload);
  if (text === lastSent.current) return true;
  try {
    await putDevice(deviceId, payload);
    lastSent.current = text;
    return true;
  } catch {
    lastSent.current = undefined; // offline or server down: sent again later, or when the app comes back or goes online
    return false;
  }
}

/**
 * While notifications are on, keeps the push server's copy of the next 14 days of reminders equal to the data
 * (like AppBadge, a root-level component that renders nothing). It sends on app start, after any change
 * (debounced), and whenever the app returns to the foreground or goes back online.
 */
export default function PushSync({
  now: fixedNow,
  delayMs = SYNC_DELAY_MS,
  retryMs = RETRY_DELAY_MS,
}: {
  now?: Date;
  delayMs?: number;
  retryMs?: number;
}) {
  const now = useNow(fixedNow);
  const settings = useLiveQuery(() => getSettings(), []);
  const sources = useScheduleSources();
  const vets = useVetSources();
  const [wake, setWake] = useState(0);
  const lastSent = useRef<string | undefined>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true);
  const retry = useRef<number | undefined>(undefined);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(retry.current);
    };
  }, []);

  const deviceId = settings?.pushEnabled ? settings.pushDeviceId : undefined;
  const list = deviceId && sources && vets ? JSON.stringify(buildPushReminders(sources.feedings, sources.care, vets, now)) : undefined;

  useEffect(() => {
    const wakeUp = () => {
      if (document.visibilityState !== 'visible') return;
      lastSent.current = undefined; // send even if nothing changed: the server may have lost it
      setWake((n) => n + 1);
    };
    const turnedOn = () => {
      lastSent.current = undefined;
      setWake((n) => n + 1);
    };
    document.addEventListener('visibilitychange', wakeUp);
    window.addEventListener('online', wakeUp);
    window.addEventListener(PUSH_TURNED_ON, turnedOn);
    return () => {
      document.removeEventListener('visibilitychange', wakeUp);
      window.removeEventListener('online', wakeUp);
      window.removeEventListener(PUSH_TURNED_ON, turnedOn);
    };
  }, []);

  useEffect(() => {
    if (!deviceId || list === undefined) {
      lastSent.current = undefined;
      return;
    }
    const timer = window.setTimeout(() => {
      window.clearTimeout(retry.current);
      // One request at a time, in order, so an older list never lands after a newer one.
      queue.current = queue.current
        .then(async () => {
          if (!mounted.current) return;
          const ok = await sync(deviceId, list, lastSent);
          if (!ok && mounted.current) retry.current = window.setTimeout(() => setWake((n) => n + 1), retryMs);
        })
        .catch(() => {});
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [deviceId, list, wake, delayMs, retryMs]);

  return null;
}
