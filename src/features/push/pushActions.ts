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

/** Window event fired once "Turn on" has registered this phone. */
export const PUSH_TURNED_ON = 'reptender-push-on';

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
  let deviceId = (await getSettings()).pushDeviceId;
  if (!deviceId) {
    // Kept before the server call: a PUT that timed out may still have registered this id, and a retry must reuse it.
    deviceId = newDeviceId();
    await updateSettings({ pushDeviceId: deviceId });
  }
  await putDevice(deviceId, { subscription: subscription.toJSON(), reminders: [], tz: timeZone() });
  await updateSettings({ pushEnabled: true });
  // PushSync sends the full list now, also when the setting was already on (the phone settings had dropped the subscription).
  window.dispatchEvent(new Event(PUSH_TURNED_ON));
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
