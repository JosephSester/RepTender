// RepTender push service: `node src/main.js`. Settings come from the environment (systemd: /etc/reptender-push.env).
import http from 'node:http';
import path from 'node:path';
import webpush from 'web-push';
import { openStore } from './store.js';
import { openShares } from './shares.js';
import { createScheduler, TICK_MS } from './scheduler.js';
import { createSender } from './push.js';
import { createApp } from './app.js';

const env = process.env;
const log = (line) => console.log(line);

function required(name) {
  const value = env[name];
  if (!value) {
    console.error(`${name} is not set (see /etc/reptender-push.env)`);
    process.exit(1);
  }
  return value;
}

const publicKey = required('VAPID_PUBLIC_KEY');
const privateKey = required('VAPID_PRIVATE_KEY');
const subject = env.VAPID_SUBJECT || 'https://josephsester.github.io/RepTender/';
const host = env.HOST || '127.0.0.1';
const port = Number(env.PORT || 8787);
const dataDir = env.DATA_DIR || path.resolve('data');
const allowedOrigins = (env.ALLOWED_ORIGINS || 'https://josephsester.github.io,http://localhost:5173,http://localhost:4173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const store = await openStore(path.join(dataDir, 'state.json'), log);
const shares = await openShares(path.join(dataDir, 'shares'), { log });
const send = createSender(webpush, { publicKey, privateKey, subject });
const scheduler = createScheduler({ store, send, log });
const handler = createApp({ store, send, publicKey, allowedOrigins, log, shares });
const server = http.createServer((req, res) => {
  handler(req, res).catch((err) => {
    log(`request failed: ${err?.message ?? err}`);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end('{"error":"server error"}');
  });
});
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
// Longer than Caddy's idle upstream connections, so Caddy never reuses one Node has just closed (a 502 for PUT/POST/DELETE).
server.keepAliveTimeout = 125_000;

const tick = () => scheduler.tick().catch((err) => log(`tick failed: ${err?.message ?? err}`));
const timer = setInterval(tick, TICK_MS);
server.listen(port, host, () => {
  log(`reptender-push listening on http://${host}:${port} (${store.size()} devices, ${shares.count()} shares)`);
  void tick();
});

function stop() {
  clearInterval(timer);
  server.close();
  store.save().finally(() => process.exit(0));
}
// A stray rejection is logged, never fatal: the service keeps sending reminders.
process.on('unhandledRejection', (err) => log(`unhandled rejection: ${err?.message ?? err}`));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
