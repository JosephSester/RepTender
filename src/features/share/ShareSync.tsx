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
