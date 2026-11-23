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
  const mounted = useRef(true);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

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
      .then(() => mounted.current && setNote(done))
      .catch((err: unknown) => mounted.current && setError(pushErrorText(err)))
      .finally(() => {
        busy.current = false;
        if (!mounted.current) return;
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
