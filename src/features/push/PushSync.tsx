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
