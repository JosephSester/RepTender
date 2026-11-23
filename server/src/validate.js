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

const HOSTNAME = /^[a-z0-9.-]+$/;
// The raw string must start with a plain host too: WHATWG URL decodes %2e and friends, which web-push's url.parse does not.
const PLAIN_ENDPOINT = /^https:\/\/[a-z0-9.-]+\//i;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);

// The URL parser accepts characters like * ! $ & in host names, which web-push's older parser reads differently: only plain names pass.
const isPushHost = (host) => HOSTNAME.test(host) && PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

const isKey = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max && BASE64URL.test(v);

/** PushSubscription.toJSON() from the browser. Only the endpoint and the two keys are kept (a 65-byte P-256 key and a 16-byte secret, base64url). */
export function validateSubscription(v) {
  if (!isObject(v)) throw new ValidationError('subscription is missing');
  const { endpoint, keys } = v;
  if (typeof endpoint !== 'string' || endpoint.length > LIMITS.maxEndpoint) {
    throw new ValidationError('subscription.endpoint is not valid');
  }
  if (!PLAIN_ENDPOINT.test(endpoint)) throw new ValidationError('subscription.endpoint is not a known push service');
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new ValidationError('subscription.endpoint is not valid');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !isPushHost(url.hostname)) {
    throw new ValidationError('subscription.endpoint is not a known push service');
  }
  if (!isObject(keys) || !isKey(keys.p256dh, 87, 88) || !isKey(keys.auth, 22, 24)) {
    throw new ValidationError('subscription.keys are not valid');
  }
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

function validateReminder(v, i) {
  const where = `reminders[${i}]`;
  if (!isObject(v)) throw new ValidationError(`${where} is not an object`);
  const { id, at, title, body = '', url = '#/' } = v;
  if (typeof id !== 'string' || id.length === 0 || id.length > LIMITS.maxReminderId || !REMINDER_ID.test(id) || RESERVED_IDS.has(id)) {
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
