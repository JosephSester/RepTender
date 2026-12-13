import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpError, readJson } from './http.js';
import { ShareFullError, ShareNotFound } from './shares.js';
import {
  CODE_ALPHABET, formatCode, isShareId, normalizeCode, SHARE_LIMITS, validateCreate, validateJoin, validateSync,
} from './shareValidate.js';

const SHARE_PATH = /^\/api\/shares\/([^/]+)(\/invite|\/sync|\/members\/me)?$/;
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const newId = () => randomBytes(16).toString('hex');
const newToken = () => randomBytes(32).toString('base64url');
const newCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

const memberList = (share) => Object.entries(share.members).map(([id, m]) => ({ id, name: m.name, role: m.role }));
const ownerName = (share) => Object.values(share.members).find((m) => m.role === 'owner')?.name ?? '';

/** The shared pet's id, from its pets record (for the notification's url). */
function sharedPetId(share) {
  for (const [key, record] of Object.entries(share.records)) {
    if (key.startsWith('pets:') && record.row !== null) return key.slice('pets:'.length);
  }
  return undefined;
}

/** The member whose token this is, compared by hash in constant time; 404 when none (wrong token, or the member left). */
function authenticate(share, token) {
  const presented = Buffer.from(sha256(token), 'hex');
  let found;
  for (const [id, member] of Object.entries(share.members)) {
    const stored = Buffer.from(String(member.tokenHash), 'hex');
    if (stored.length === presented.length && timingSafeEqual(stored, presented)) found = id;
  }
  if (!found) throw new HttpError(404, 'share not found');
  return found;
}

/**
 * The shared-pet routes (spec Part 2 §2.3). `route(req, pathname)` answers { status, body?, headers? }, or undefined for
 * any other path. Nothing is logged: names, rows, codes and tokens never reach the journal.
 */
export function createShareRoutes({ shares, store, send, now = Date.now, limits = SHARE_LIMITS }) {
  /** Times of failed join attempts in the last joinWindowMs, across the whole service. */
  let failures = [];

  const body = (req) => readJson(req, limits.maxBodyBytes);

  async function update(id, fn) {
    try {
      return await shares.update(id, fn);
    } catch (err) {
      if (err instanceof ShareNotFound) throw new HttpError(404, 'share not found');
      if (err instanceof ShareFullError) throw new HttpError(413, 'this shared pet holds too much data');
      throw err;
    }
  }

  /** Sends the notices to every other member whose device link points at a known device. Never rejects. */
  async function notify(deviceIds, notices, url, tag) {
    for (const deviceId of deviceIds) {
      const device = store.get(deviceId);
      if (!device) continue;
      for (const [i, n] of notices.entries()) {
        const result = await send(device.subscription, { title: n.title, body: n.body, url, tag: `${tag}-${i}` });
        if (result !== 'gone') continue;
        // A re-PUT during the send may have replaced the subscription: only forget the one that failed.
        if (store.get(deviceId)?.subscription.endpoint === device.subscription.endpoint) {
          store.remove(deviceId);
          await store.save().catch(() => {});
        }
        break;
      }
    }
  }

  async function create(req) {
    const input = validateCreate(await body(req));
    if (shares.count() >= limits.maxShares) throw new HttpError(503, 'too many shares');
    const t = new Date(now()).toISOString();
    const shareId = newId();
    const memberId = newId();
    const token = newToken();
    await shares.create({
      version: 1, id: shareId, petName: input.petName, species: input.species, createdAt: t, seq: 0,
      members: {
        [memberId]: { name: input.name, tokenHash: sha256(token), role: 'owner', ...(input.pushDeviceId ? { pushDeviceId: input.pushDeviceId } : {}), joinedAt: t },
      },
      invites: {},
      records: {},
    });
    return { status: 200, body: { shareId, memberId, token } };
  }

  async function join(req) {
    const input = validateJoin(await body(req));
    const t = now();
    failures = failures.filter((at) => t - at < limits.joinWindowMs);
    if (failures.length >= limits.maxJoinFailures) {
      throw new HttpError(429, 'too many tries, wait a few minutes', { 'Retry-After': String(Math.ceil(limits.joinWindowMs / 1000)) });
    }
    const fail = () => {
      failures.push(t);
      return new HttpError(404, 'code not found or expired');
    };
    const code = normalizeCode(input.code);
    const hash = code && sha256(code);
    const shareId = hash && shares.findInvite(hash, t);
    if (!shareId) throw fail();
    const answer = await update(shareId, (share) => {
      const invite = Object.hasOwn(share.invites, hash) ? share.invites[hash] : undefined;
      if (!invite || invite.expiresAt <= t) return { value: undefined };
      if (Object.keys(share.members).length >= limits.maxMembers) throw new HttpError(409, 'this pet is shared with too many phones');
      delete share.invites[hash]; // single use
      const memberId = newId();
      const token = newToken();
      share.members[memberId] = {
        name: input.name, tokenHash: sha256(token), role: 'member', ...(input.pushDeviceId ? { pushDeviceId: input.pushDeviceId } : {}),
        joinedAt: new Date(t).toISOString(),
      };
      return {
        value: { shareId, memberId, token, petName: share.petName, species: share.species, ownerName: ownerName(share) },
        save: true,
      };
    }).catch((err) => {
      if (err instanceof HttpError && err.status === 404) return undefined; // stopped meanwhile
      throw err;
    });
    if (!answer) throw fail();
    return { status: 200, body: answer };
  }

  async function invite(id, token) {
    const answer = await update(id, (share) => {
      authenticate(share, token);
      const code = newCode();
      const expiresAt = now() + limits.inviteMs;
      share.invites = { [sha256(code)]: { expiresAt } }; // a new code replaces older unused ones
      return { value: { code: formatCode(code), expiresAt: new Date(expiresAt).toISOString() }, save: true };
    });
    return { status: 200, body: answer };
  }

  async function info(id, token) {
    const answer = await update(id, (share) => {
      authenticate(share, token);
      return { value: { shareId: id, petName: share.petName, species: share.species, seq: share.seq, members: memberList(share) } };
    });
    return { status: 200, body: answer };
  }

  async function sync(req, id, token) {
    const input = validateSync(await body(req));
    const { answer, targets, petId, last } = await update(id, (share) => {
      const memberId = authenticate(share, token);
      const member = share.members[memberId];
      let save = false;
      if (input.pushDeviceId === null && member.pushDeviceId) {
        delete member.pushDeviceId;
        save = true;
      } else if (typeof input.pushDeviceId === 'string' && member.pushDeviceId !== input.pushDeviceId) {
        member.pushDeviceId = input.pushDeviceId;
        save = true;
      }
      let count = Object.keys(share.records).length;
      for (const change of input.changes) {
        const key = `${change.table}:${change.id}`;
        const old = Object.hasOwn(share.records, key) ? share.records[key] : undefined;
        if (!old && change.row === null) continue; // deleting something the others never had
        if (!old) {
          if (count >= limits.maxRecords) throw new HttpError(413, 'this shared pet has too many records');
          count += 1;
        }
        share.seq += 1;
        share.records[key] = { seq: share.seq, row: change.row, by: memberId, createdBy: old?.createdBy ?? memberId };
        save = true;
      }
      // A since beyond the share's seq means the server's copy went back in time: send everything again.
      const since = input.since > share.seq ? 0 : input.since;
      const newer = Object.entries(share.records)
        .filter(([, r]) => r.seq > since)
        .sort((a, b) => a[1].seq - b[1].seq);
      const page = newer.slice(0, limits.pageSize);
      const more = newer.length > page.length;
      const changes = page.map(([key, r]) => {
        const at = key.indexOf(':');
        return { table: key.slice(0, at), id: key.slice(at + 1), row: r.row, by: r.by, createdBy: r.createdBy, seq: r.seq };
      });
      const seq = more ? page[page.length - 1][1].seq : share.seq;
      const targets = input.notices.length === 0
        ? []
        : Object.entries(share.members).filter(([mid, m]) => mid !== memberId && m.pushDeviceId).map(([, m]) => m.pushDeviceId);
      return {
        value: { answer: { seq, changes, more, members: memberList(share) }, targets, petId: sharedPetId(share), last: share.seq },
        save,
      };
    });
    if (targets.length > 0) {
      // Each notice gets its own tag, so a second one doesn't silently replace the first on the phone.
      const url = petId ? `#/pets/${petId}` : '#/';
      void notify(targets, input.notices, url, `share-${id.slice(0, 8)}-${last}`);
    }
    return { status: 200, body: answer };
  }

  async function leave(id, token) {
    await update(id, (share) => {
      const memberId = authenticate(share, token);
      if (share.members[memberId].role === 'owner') return { value: undefined, remove: true }; // owner leaving = stop sharing
      delete share.members[memberId];
      return { value: undefined, save: true };
    });
    return { status: 204 };
  }

  async function stop(id, token) {
    await update(id, (share) => {
      const memberId = authenticate(share, token);
      if (share.members[memberId].role !== 'owner') throw new HttpError(403, 'only the phone that started sharing can stop it');
      return { value: undefined, remove: true };
    });
    return { status: 204 };
  }

  /** Share requests being handled now: each can hold a share's file (up to 8 MB) and a 2 MB body in memory. */
  let inFlight = 0;

  async function dispatch(req, pathname) {
    if (pathname === '/api/shares') {
      if (req.method !== 'POST') throw new HttpError(405, 'use POST', { Allow: 'POST' });
      return create(req);
    }
    if (pathname === '/api/join') {
      if (req.method !== 'POST') throw new HttpError(405, 'use POST', { Allow: 'POST' });
      return join(req);
    }
    const match = SHARE_PATH.exec(pathname);
    if (!match) return undefined;
    const [, id, sub = ''] = match;
    const allow = { '': 'GET, DELETE', '/invite': 'POST', '/sync': 'POST', '/members/me': 'DELETE' }[sub];
    if (!allow.split(', ').includes(req.method)) throw new HttpError(405, `use ${allow}`, { Allow: allow });
    if (!isShareId(id)) throw new HttpError(400, 'share id is not valid');
    const token = BEARER.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new HttpError(401, 'send the share token');
    if (sub === '/invite') return invite(id, token);
    if (sub === '/sync') return sync(req, id, token);
    if (sub === '/members/me') return leave(id, token);
    return req.method === 'GET' ? info(id, token) : stop(id, token);
  }

  return async function route(req, pathname) {
    if (pathname !== '/api/shares' && pathname !== '/api/join' && !SHARE_PATH.test(pathname)) return undefined;
    // Beyond the cap the answer comes before the body or the share file is read, so a burst can't exhaust memory.
    if (inFlight >= limits.maxInFlight) throw new HttpError(503, 'busy, try again');
    inFlight += 1;
    try {
      return await dispatch(req, pathname);
    } finally {
      inFlight -= 1;
    }
  };
}
