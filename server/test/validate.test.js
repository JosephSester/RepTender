import { describe, expect, it } from 'vitest';
import { isDeviceId, LIMITS, validateDevicePut, validateReminders, validateSubscription } from '../src/validate.js';

const P256DH = 'B'.repeat(87);
const AUTH = 'A'.repeat(22);
const sub = (endpoint = 'https://fcm.googleapis.com/fcm/send/abc123') => ({ endpoint, expirationTime: null, keys: { p256dh: P256DH, auth: AUTH } });
const reminder = (over = {}) => ({ id: 'feed:pet-1:2026-11-23T00:00:00.000Z', at: '2026-11-23T00:00:00.000Z', title: 'Feed Noodle · 1 Pinky mouse', body: 'Tap to log the feeding.', url: '#/pets/pet-1', ...over });

describe('device ids', () => {
  it('are 32 lowercase hex digits', () => {
    expect(isDeviceId('0123456789abcdef0123456789abcdef')).toBe(true);
    expect(isDeviceId('0123456789ABCDEF0123456789ABCDEF')).toBe(false);
    expect(isDeviceId('0123456789abcdef')).toBe(false);
    expect(isDeviceId('../../etc/passwd')).toBe(false);
    expect(isDeviceId('__proto__')).toBe(false);
    expect(isDeviceId(undefined)).toBe(false);
  });
});

describe('subscriptions', () => {
  it('keeps only the endpoint and keys of a known push service', () => {
    expect(validateSubscription(sub())).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: P256DH, auth: AUTH } });
    expect(validateSubscription(sub('https://web.push.apple.com/QAbc')).endpoint).toBe('https://web.push.apple.com/QAbc');
    expect(validateSubscription(sub('https://updates.push.services.mozilla.com/wpush/v2/x')).endpoint).toContain('mozilla');
    expect(validateSubscription(sub('https://wns2-par02p.notify.windows.com/w/?token=x')).endpoint).toContain('windows');
  });

  it('refuses any other host, http, ports and credentials', () => {
    for (const endpoint of [
      'http://fcm.googleapis.com/fcm/send/x',
      'https://evil.example/fcm.googleapis.com',
      'https://fcm.googleapis.com.evil.example/x',
      'https://notfcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://127.0.0.1/x',
      'https://127.0.0.1*.fcm.googleapis.com/x',
      'https://169.254.169.254$.notify.windows.com/x',
      'https://evil.example&.push.apple.com/x',
      'https://127.0.0.1%2e.fcm.googleapis.com/x',
      'https://169.254.169.254%2e.notify.windows.com/x',
      'https:\\\\fcm.googleapis.com/x',
      'https://fcm.googleapis.com\\@127.0.0.1/x',
      'not a url',
      `https://fcm.googleapis.com/${'x'.repeat(LIMITS.maxEndpoint)}`,
    ]) {
      expect(() => validateSubscription(sub(endpoint)), endpoint).toThrow('subscription.endpoint');
    }
  });

  it('checks the keys', () => {
    expect(() => validateSubscription({ endpoint: 'https://fcm.googleapis.com/x' })).toThrow('subscription.keys');
    expect(() => validateSubscription({ ...sub(), keys: { p256dh: 'short', auth: AUTH } })).toThrow('subscription.keys');
    expect(() => validateSubscription({ ...sub(), keys: { p256dh: P256DH, auth: 'no spaces allowed!!' } })).toThrow('subscription.keys');
    expect(() => validateSubscription({ ...sub(), keys: { p256dh: 'B'.repeat(86), auth: AUTH } })).toThrow('subscription.keys');
    expect(() => validateSubscription({ ...sub(), keys: { p256dh: P256DH, auth: 'A'.repeat(16) } })).toThrow('subscription.keys');
    expect(validateSubscription({ ...sub(), keys: { p256dh: `${'B'.repeat(87)}=`, auth: `${AUTH}==` } }).keys.auth).toBe(`${AUTH}==`);
    expect(() => validateSubscription(null)).toThrow('subscription is missing');
  });
});

describe('reminders', () => {
  it('normalizes times, fills defaults and sorts by time', () => {
    const list = validateReminders([
      reminder({ id: 'b', at: '2026-11-24T09:00:00+01:00' }),
      { id: 'a', at: '2026-11-23T08:00:00.000Z', title: 'Mist · All pets' },
    ]);
    expect(list).toEqual([
      { id: 'a', at: '2026-11-23T08:00:00.000Z', title: 'Mist · All pets', body: '', url: '#/' },
      { ...reminder({ id: 'b' }), at: '2026-11-24T08:00:00.000Z' },
    ]);
  });

  it('rejects bad fields, duplicates and too many', () => {
    expect(() => validateReminders('x')).toThrow('reminders must be a list');
    expect(() => validateReminders([reminder({ id: 'has space' })])).toThrow('reminders[0].id');
    expect(() => validateReminders([reminder({ id: 'x'.repeat(LIMITS.maxReminderId + 1) })])).toThrow('reminders[0].id');
    expect(() => validateReminders([reminder({ at: 'tomorrow' })])).toThrow('reminders[0].at');
    expect(() => validateReminders([reminder({ title: '  ' })])).toThrow('reminders[0].title');
    expect(() => validateReminders([reminder({ title: 'x'.repeat(LIMITS.maxTitle + 1) })])).toThrow('reminders[0].title');
    expect(() => validateReminders([reminder({ body: 'x'.repeat(LIMITS.maxBody + 1) })])).toThrow('reminders[0].body');
    expect(() => validateReminders([reminder({ url: 'https://evil.example/' })])).toThrow('reminders[0].url');
    expect(() => validateReminders([reminder({ url: '#/pets/<script>' })])).toThrow('reminders[0].url');
    for (const id of ['__proto__', 'constructor', 'prototype']) expect(() => validateReminders([reminder({ id })]), id).toThrow('reminders[0].id');
    expect(() => validateReminders([reminder(), reminder()])).toThrow('unique');
    const many = Array.from({ length: LIMITS.maxReminders + 1 }, (_, i) => reminder({ id: `r${i}` }));
    expect(() => validateReminders(many)).toThrow(`at most ${LIMITS.maxReminders}`);
    expect(validateReminders(many.slice(1))).toHaveLength(LIMITS.maxReminders);
  });
});

describe('PUT body', () => {
  it('accepts a subscription, reminders and a time zone', () => {
    const put = validateDevicePut({ subscription: sub(), reminders: [reminder()], tz: 'America/New_York', extra: 'ignored' });
    expect(put).toEqual({ subscription: validateSubscription(sub()), reminders: [reminder()], tz: 'America/New_York' });
    expect(validateDevicePut({ subscription: sub(), reminders: [] }).tz).toBeUndefined();
  });

  it('rejects anything else', () => {
    expect(() => validateDevicePut([])).toThrow('body must be a JSON object');
    expect(() => validateDevicePut({ subscription: sub() })).toThrow('reminders must be a list');
    expect(() => validateDevicePut({ subscription: sub(), reminders: [], tz: 5 })).toThrow('tz');
  });
});
