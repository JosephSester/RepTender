/** Input checks for the share API (shared pets). Each validator returns a clean copy of the input or throws ValidationError. */
import { isDeviceId, ValidationError } from './validate.js';

export const SHARE_LIMITS = Object.freeze({
  /** Share routes only; the device routes keep LIMITS.maxBodyBytes. */
  maxBodyBytes: 2 * 1024 * 1024,
  maxShares: 50,
  /** Share requests handled at the same time; more get 503 (the unit has MemoryMax=256M and also sends push reminders). */
  maxInFlight: 4,
  maxMembers: 8,
  maxRecords: 20_000,
  maxRowBytes: 16 * 1024,
  /** One share file, so a stranger can't fill the disk or the memory of a request (8 MB is years of logs). */
  maxShareBytes: 8 * 1024 * 1024,
  maxChanges: 500,
  maxName: 30,
  maxPetName: 60,
  maxSpecies: 60,
  maxNotices: 3,
  maxNoticeTitle: 80,
  maxNoticeBody: 160,
  /** Records in one sync answer; the rest follow with `more: true`. */
  pageSize: 2000,
  inviteMs: 24 * 60 * 60 * 1000,
  maxJoinFailures: 20,
  joinWindowMs: 10 * 60 * 1000,
});

/** The Dexie tables a shared pet's rows come from (spec Part 2 §2.2). */
export const SHARE_TABLES = Object.freeze([
  'pets', 'feedings', 'regurgitations', 'sheds', 'poops', 'measurements', 'habitatReadings', 'notes', 'vetVisits',
  'careTasks', 'careCompletions',
]);

/** Invite code symbols: no 0/O, 1/I/L. 31 symbols, 8 of them ≈ 40 bits. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

const RECORD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const CODE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Share and member ids look like device ids: 128 random bits as 32 lowercase hex digits. */
export const isShareId = isDeviceId;

/** A member token: 32 random bytes as base64url (43 characters). */
export const isToken = (v) => typeof v === 'string' && TOKEN.test(v);

/** "nbk4 h7pq", "NBK4-H7PQ" → "NBK4H7PQ"; undefined when it can't be a code. */
export function normalizeCode(v) {
  if (typeof v !== 'string' || v.length > 32) return undefined;
  const code = v.replace(/[\s-]/g, '').toUpperCase();
  return CODE.test(code) ? code : undefined;
}

/** "NBK4H7PQ" → "NBK4-H7PQ" */
export const formatCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

function text(v, field, min, max) {
  if (typeof v !== 'string') throw new ValidationError(`${field} is not valid`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw new ValidationError(`${field} must be ${min} to ${max} characters`);
  return t;
}

/** undefined (no change), null (remove the link) or a device id. */
function pushDevice(v) {
  if (v === undefined || v === null) return v;
  if (!isDeviceId(v)) throw new ValidationError('pushDeviceId is not valid');
  return v;
}

/** POST /api/shares body: { name, petName, species, pushDeviceId? }. */
export function validateCreate(v) {
  if (!isObject(v)) throw new ValidationError('body must be a JSON object');
  return {
    name: text(v.name, 'name', 1, SHARE_LIMITS.maxName),
    petName: text(v.petName, 'petName', 1, SHARE_LIMITS.maxPetName),
    species: text(v.species ?? '', 'species', 0, SHARE_LIMITS.maxSpecies),
    pushDeviceId: pushDevice(v.pushDeviceId) ?? undefined,
  };
}

/** POST /api/join body: { code, name, pushDeviceId? }. The code is checked against the invites by the route. */
export function validateJoin(v) {
  if (!isObject(v)) throw new ValidationError('body must be a JSON object');
  if (typeof v.code !== 'string' || v.code.length > 32) throw new ValidationError('code is not valid');
  return { code: v.code, name: text(v.name, 'name', 1, SHARE_LIMITS.maxName), pushDeviceId: pushDevice(v.pushDeviceId) ?? undefined };
}

function validateChange(v, i) {
  const where = `changes[${i}]`;
  if (!isObject(v)) throw new ValidationError(`${where} is not an object`);
  const { table, id, row } = v;
  if (!SHARE_TABLES.includes(table)) throw new ValidationError(`${where}.table is not valid`);
  if (typeof id !== 'string' || !RECORD_ID.test(id)) throw new ValidationError(`${where}.id is not valid`);
  if (row !== null) {
    if (!isObject(row) || row.id !== id) throw new ValidationError(`${where}.row is not valid`);
    if (Buffer.byteLength(JSON.stringify(row)) > SHARE_LIMITS.maxRowBytes) throw new ValidationError(`${where}.row is too large`);
  }
  return { table, id, row };
}

function validateNotice(v, i) {
  const where = `notices[${i}]`;
  if (!isObject(v)) throw new ValidationError(`${where} is not an object`);
  const { title, body = '' } = v;
  if (typeof title !== 'string' || title.trim() === '' || title.length > SHARE_LIMITS.maxNoticeTitle) {
    throw new ValidationError(`${where}.title is not valid`);
  }
  if (typeof body !== 'string' || body.length > SHARE_LIMITS.maxNoticeBody) throw new ValidationError(`${where}.body is not valid`);
  return { title, body };
}

/** POST /api/shares/:id/sync body: { since, changes, notices?, pushDeviceId? }. */
export function validateSync(v) {
  if (!isObject(v)) throw new ValidationError('body must be a JSON object');
  if (!Number.isSafeInteger(v.since) || v.since < 0) throw new ValidationError('since is not valid');
  if (!Array.isArray(v.changes)) throw new ValidationError('changes must be a list');
  if (v.changes.length > SHARE_LIMITS.maxChanges) throw new ValidationError(`at most ${SHARE_LIMITS.maxChanges} changes`);
  const notices = v.notices ?? [];
  if (!Array.isArray(notices)) throw new ValidationError('notices must be a list');
  if (notices.length > SHARE_LIMITS.maxNotices) throw new ValidationError(`at most ${SHARE_LIMITS.maxNotices} notices`);
  return {
    since: v.since,
    changes: v.changes.map(validateChange),
    notices: notices.map(validateNotice),
    pushDeviceId: pushDevice(v.pushDeviceId),
  };
}
