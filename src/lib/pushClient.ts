/** Browser side of push: support checks, the service worker registration, the push subscription. No React, no DB. */

export type PushSupport = 'supported' | 'needs-home-screen' | 'unsupported';

type IosNavigator = Navigator & { standalone?: boolean };

export function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Opened from the Home Screen icon (iOS) or as an installed app (Android). */
export function isStandalone(): boolean {
  return (navigator as IosNavigator).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

/** iOS only offers web push to a web app opened from the Home Screen (iOS 16.4+). */
export function pushSupport(): PushSupport {
  if (isIos() && !isStandalone()) return 'needs-home-screen';
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  return supported ? 'supported' : 'unsupported';
}

/** Notification.permission, or 'default' where there is no Notification API. */
export function notificationPermission(): NotificationPermission {
  return 'Notification' in window ? Notification.permission : 'default';
}

/**
 * The app's service worker registration once it is active, or undefined when there is none
 * (the dev server, or the very first load still installing) within `waitMs`.
 */
export async function pushRegistration(waitMs = 10_000): Promise<ServiceWorkerRegistration | undefined> {
  if (!('serviceWorker' in navigator)) return undefined;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg || reg.active) return reg ?? undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), waitMs);
  });
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** This phone's current push subscription, if any. */
export async function currentPushSubscription(): Promise<PushSubscription | undefined> {
  if (!('serviceWorker' in navigator)) return undefined;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager?.getSubscription()) ?? undefined;
}

/** A base64url VAPID key as bytes, for pushManager.subscribe(). */
export function urlBase64ToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameBytes(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false;
  const view = new Uint8Array(a);
  return view.every((x, i) => x === b[i]);
}

/**
 * Subscribes with the server's key, reusing a subscription made with the same key (a new server key replaces it).
 * The browser's push service can leave subscribe() unanswered (seen with desktop Chrome): it fails after `waitMs`.
 */
export async function subscribePush(reg: ServiceWorkerRegistration, vapidKey: string, waitMs = 60_000): Promise<PushSubscription> {
  const key = urlBase64ToBytes(vapidKey);
  const existing = await reg.pushManager.getSubscription();
  if (existing && sameBytes(existing.options.applicationServerKey, key)) return existing;
  if (existing) await existing.unsubscribe();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('push subscribe timed out')), waitMs);
  });
  try {
    return await Promise.race([reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** 128 random bits as 32 hex digits: this phone's id (and secret) on the push server. */
export function newDeviceId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
