import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SHARE_LIMITS } from './shareValidate.js';

/** No share with that id (never created, or stopped). */
export class ShareNotFound extends Error {
  constructor() {
    super('share not found');
    this.name = 'ShareNotFound';
  }
}

/** Saving would make the share's file larger than the limit. Nothing was saved. */
export class ShareFullError extends Error {
  constructor() {
    super('share is full');
    this.name = 'ShareFullError';
  }
}

const FILE = /^([0-9a-f]{32})\.json$/;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isShare = (v) =>
  isObject(v) && typeof v.id === 'string' && Number.isSafeInteger(v.seq) && isObject(v.members) && isObject(v.invites) && isObject(v.records);

/**
 * One JSON file per shared pet: DATA_DIR/shares/<shareId>.json, holding
 * { version: 1, id, petName, species, createdAt, seq, members: { [memberId]: Member }, invites: { [codeHash]: { expiresAt } },
 *   records: { ["<table>:<id>"]: { seq, row | null, by, createdBy } } }.
 * Only the share ids and the invite index stay in memory: every call reads the share's file, so memory stays small however
 * much a share holds. Calls for one share run one at a time, in call order. A save writes a temp file and renames it over
 * the old one, so a crash never leaves half a file. An unreadable file is moved aside at start.
 */
export async function openShares(dir, { log = () => {}, maxBytes = SHARE_LIMITS.maxShareBytes } = {}) {
  await mkdir(dir, { recursive: true });
  const ids = new Set();
  /** codeHash → { shareId, expiresAt } */
  const invites = new Map();
  const file = (id) => path.join(dir, `${id}.json`);

  function index(share) {
    for (const [hash, entry] of invites) if (entry.shareId === share.id) invites.delete(hash);
    for (const [hash, invite] of Object.entries(share.invites)) invites.set(hash, { shareId: share.id, expiresAt: invite.expiresAt });
  }

  function forget(id) {
    ids.delete(id);
    for (const [hash, entry] of invites) if (entry.shareId === id) invites.delete(hash);
  }

  for (const name of await readdir(dir)) {
    const match = FILE.exec(name);
    if (!match) continue; // temp files from a crash, files moved aside
    try {
      const share = JSON.parse(await readFile(path.join(dir, name), 'utf8'));
      if (!isShare(share) || share.id !== match[1]) throw new Error('not a share');
      ids.add(share.id);
      index(share);
    } catch {
      await rename(path.join(dir, name), path.join(dir, `${name}.corrupt-${Date.now()}`));
      log(`share ${match[1].slice(0, 6)}… unreadable, moved aside`);
    }
  }

  const queues = new Map();
  /** Runs fn after every earlier call for the same share has finished. */
  function exclusive(id, fn) {
    const run = (queues.get(id) ?? Promise.resolve()).then(fn);
    const tail = run.catch(() => {});
    queues.set(id, tail);
    void tail.then(() => {
      if (queues.get(id) === tail) queues.delete(id);
    });
    return run;
  }

  async function write(share) {
    const data = JSON.stringify(share);
    if (Buffer.byteLength(data) > maxBytes) throw new ShareFullError();
    const tmp = `${file(share.id)}.tmp`;
    await writeFile(tmp, data, { mode: 0o600 });
    await rename(tmp, file(share.id));
  }

  return {
    count: () => ids.size,
    has: (id) => ids.has(id),

    /** The id of the share an unexpired invite belongs to (by the code's hash), or undefined. */
    findInvite(codeHash, nowMs) {
      const entry = invites.get(codeHash);
      return entry && entry.expiresAt > nowMs ? entry.shareId : undefined;
    },

    /** Saves a new share. */
    create(share) {
      return exclusive(share.id, async () => {
        await write(share);
        ids.add(share.id);
        index(share);
      });
    },

    /**
     * Reads the share and calls fn(share). fn may change it and returns { value, save?, remove? }: save writes the
     * changed share, remove deletes its file. Resolves to value. Throws ShareNotFound, or ShareFullError (nothing saved).
     */
    update(id, fn) {
      return exclusive(id, async () => {
        if (!ids.has(id)) throw new ShareNotFound();
        let share;
        try {
          share = JSON.parse(await readFile(file(id), 'utf8'));
        } catch {
          throw new Error('share file unreadable'); // the real message can quote the file (names) or its path
        }
        const { value, save = false, remove = false } = await fn(share);
        if (remove) {
          await rm(file(id), { force: true });
          forget(id);
        } else if (save) {
          await write(share);
          index(share);
        }
        return value;
      });
    },
  };
}
