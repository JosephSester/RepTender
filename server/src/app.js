import { isDeviceId, LIMITS, validateDevicePut, ValidationError } from './validate.js';
import { upsertDevice } from './scheduler.js';

/** A handful of phones use this service; the cap only stops a stranger from filling the disk. */
export const MAX_DEVICES = 50;

export const TEST_NOTIFICATION = Object.freeze({
  title: 'RepTender',
  body: 'Test notification: reminders will arrive like this.',
  url: '#/settings',
  tag: 'reptender-test',
});

class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

/** The request body as text, refusing more than LIMITS.maxBodyBytes. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (declared > LIMITS.maxBodyBytes) {
      reject(new HttpError(413, 'body too large'));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > LIMITS.maxBodyBytes) {
        req.removeAllListeners('data');
        req.resume();
        reject(new HttpError(413, 'body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new HttpError(415, 'send application/json');
  }
  const text = await readBody(req);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'body is not valid JSON');
  }
}

const DEVICE_PATH = /^\/api\/devices\/([^/]+)(\/test)?$/;

/**
 * The HTTP API (node:http request handler). Browsers may only call it from `allowedOrigins`;
 * requests without an Origin header (curl on the server) are allowed.
 */
export function createApp({ store, send, publicKey, allowedOrigins, now = Date.now, log = () => {} }) {
  return async function handle(req, res) {
    const origin = req.headers.origin;
    const allowed = typeof origin === 'string' && allowedOrigins.includes(origin);
    const reply = (status, body, extra = {}) => {
      const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra };
      if (allowed) Object.assign(headers, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' });
      if (body === undefined) {
        res.writeHead(status, headers).end();
      } else {
        res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
      }
    };

    try {
      if (origin !== undefined && !allowed) throw new HttpError(403, 'origin not allowed');
      let pathname;
      try {
        ({ pathname } = new URL(req.url ?? '/', 'http://localhost'));
      } catch {
        throw new HttpError(400, 'bad request target');
      }

      if (req.method === 'OPTIONS') {
        reply(204, undefined, {
          'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        });
        return;
      }
      if (pathname === '/api/health' && req.method === 'GET') {
        reply(200, { ok: true });
        return;
      }
      if (pathname === '/api/vapid-public-key' && req.method === 'GET') {
        reply(200, { publicKey });
        return;
      }

      const match = DEVICE_PATH.exec(pathname);
      if (!match) throw new HttpError(404, 'not found');
      const [, id, test] = match;
      if (!isDeviceId(id)) throw new HttpError(400, 'device id is not valid');

      if (test) {
        if (req.method !== 'POST') throw new HttpError(405, 'use POST', { Allow: 'POST' });
        const device = store.get(id);
        if (!device) throw new HttpError(404, 'unknown device');
        const result = await send(device.subscription, TEST_NOTIFICATION);
        if (result === 'gone') {
          // A re-PUT during the send may have replaced the subscription: only forget the one that failed.
          if (store.get(id)?.subscription.endpoint === device.subscription.endpoint) {
            store.remove(id);
            await store.save();
          }
          throw new HttpError(410, 'this phone is no longer subscribed');
        }
        if (result !== 'ok') throw new HttpError(502, 'the push service did not take the message');
        reply(200, { ok: true });
        return;
      }

      if (req.method === 'PUT') {
        const input = validateDevicePut(await readJson(req));
        if (!store.get(id) && store.size() >= MAX_DEVICES) throw new HttpError(503, 'too many devices');
        upsertDevice(store, id, input, now());
        await store.save();
        reply(200, { ok: true, reminders: input.reminders.length });
        return;
      }
      if (req.method === 'DELETE') {
        if (store.remove(id)) await store.save();
        reply(204);
        return;
      }
      throw new HttpError(405, 'use PUT or DELETE', { Allow: 'PUT, DELETE' });
    } catch (err) {
      if (err instanceof ValidationError) {
        reply(400, { error: err.message });
      } else if (err instanceof HttpError) {
        reply(err.status, { error: err.message }, { ...err.headers, ...(err.status === 413 ? { Connection: 'close' } : {}) });
      } else {
        log(`request failed: ${err?.message ?? err}`);
        reply(500, { error: 'server error' });
      }
    }
  };
}
