/** How long the push service keeps a message for a phone that is offline. */
export const TTL_SECONDS = 6 * 60 * 60;

/**
 * Wraps the web-push library (passed in, so tests never need it) as `send(subscription, payload)`.
 * Resolves to 'ok', 'gone' (404/410: the subscription is dead), 'retry' (429, 5xx, network) or 'failed' (any other refusal).
 * Never rejects, and never logs: errors carry the endpoint, which is a secret.
 */
export function createSender(webpush, { publicKey, privateKey, subject }) {
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return async function send(subscription, payload) {
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), { TTL: TTL_SECONDS, urgency: 'high', timeout: 15_000 });
      return 'ok';
    } catch (err) {
      const status = err?.statusCode;
      if (status === 404 || status === 410) return 'gone';
      if (typeof status !== 'number' || status === 429 || status >= 500) return 'retry';
      return 'failed';
    }
  };
}
