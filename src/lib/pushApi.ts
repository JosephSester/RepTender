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

/** A call that hangs this long on a weak connection is given up, so the Settings buttons never stay stuck. */
export const PUSH_CALL_TIMEOUT_MS = 15_000;

/** A P-256 public key: 65 bytes as unpadded base64url. */
const VAPID_KEY = /^[A-Za-z0-9_-]{87}$/;

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PUSH_CALL_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${PUSH_SERVER_URL}${path}`, { ...init, cache: 'no-store', signal: abort.signal });
  } catch {
    throw new PushApiError("Couldn't reach the reminder server. Check the internet connection and try again.");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new PushApiError(`The reminder server answered with an error (${res.status}). Please try again later.`, res.status);
  return res;
}

export async function fetchVapidKey(): Promise<string> {
  const res = await call('/api/vapid-public-key');
  const json: unknown = await res.json().catch(() => undefined);
  const key = (json as { publicKey?: unknown } | undefined)?.publicKey;
  if (typeof key !== 'string' || !VAPID_KEY.test(key)) throw new PushApiError('The reminder server sent no key. Please try again later.');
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
