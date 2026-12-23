import { db } from '../../db/db';
import { getSettings } from '../../db/settings';
import {
  applyRecords, listShares, localChanges, markStopped, readBases, readSharedRows, recordSyncError, removeShareLocal, shareTables,
} from '../../db/shares';
import { buildNotices, canonicalJson, byteLength, ENTRY_TABLES, rowKey, type Row } from '../../domain/shareRows';
import type { Share, ShareMember } from '../../domain/types';
import {
  isShareGone, leaveShare, ShareApiError, stopShare, syncShareApi, type OutgoingChange, type RemoteRecord, type SyncRequest,
} from '../../lib/shareApi';

/** The server takes at most 500 changes and 2 MB per request; batches stay under both (and small, so a slow uplink finishes inside the server's 15 s request timeout). */
export const MAX_BATCH_CHANGES = 500;
export const MAX_BATCH_BYTES = 512 * 1024;

export type RoundResult = 'synced' | 'stopped' | 'left' | 'gone' | 'failed';

let chain: Promise<unknown> = Promise.resolve();

/** Runs share work one piece at a time, in call order: sync rounds, Start sharing, Join, Leave (spec §2.4 "one round at a time"). */
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
}

/** Resolves once all share work queued so far has finished (tests wait for it before they end). */
export const shareWorkIdle = (): Promise<void> => exclusive(async () => {});

/** Splits the changes into requests the server accepts. Always at least one (possibly empty) batch. */
export function batches(changes: OutgoingChange[]): OutgoingChange[][] {
  const out: OutgoingChange[][] = [[]];
  let bytes = 0;
  for (const change of changes) {
    const size = byteLength(canonicalJson(change)) + 1;
    const current = out[out.length - 1]!;
    if (current.length > 0 && (current.length >= MAX_BATCH_CHANGES || bytes + size > MAX_BATCH_BYTES)) {
      out.push([change]);
      bytes = size;
    } else {
      current.push(change);
      bytes += size;
    }
  }
  return out;
}

/** This phone's push device for the server while notifications are on, else null (spec §2.5). */
export async function pushDeviceForShares(): Promise<string | null> {
  const s = await getSettings();
  return s.pushEnabled && s.pushDeviceId ? s.pushDeviceId : null;
}

export interface Pulled {
  records: RemoteRecord[];
  seq: number;
  members: ShareMember[];
}

/** One sync request, then the rest of the answer while the server says `more`. */
export async function pull(shareId: string, token: string, request: SyncRequest): Promise<Pulled> {
  let answer = await syncShareApi(shareId, token, request);
  const records = [...answer.changes];
  while (answer.more) {
    answer = await syncShareApi(shareId, token, { since: answer.seq, changes: [] });
    records.push(...answer.changes);
  }
  return { records, seq: answer.seq, members: answer.members };
}

/** Leaves the share on the server; for the owner that stops it for everyone. Already gone (the server's "share not found") counts as done. */
export async function leaveOnServer(share: Pick<Share, 'id' | 'token' | 'role'>): Promise<void> {
  try {
    if (share.role === 'owner') await stopShare(share.id, share.token);
    else await leaveShare(share.id, share.token);
  } catch (err) {
    if (isShareGone(err)) return;
    throw err;
  }
}

const errorText = (err: unknown) => (err instanceof ShareApiError ? err.message : 'Something went wrong. Please try again.');

/**
 * The one extra request of a round that kept genes the share doesn't have: sends the pet now, because a later round sends
 * before it reads and would put this copy over anything an older phone saved meanwhile. Only the pet is sent and applied,
 * and lastSeq stays, so new entries keep their notification and everything else is read next round.
 */
async function resendPet(shareId: string): Promise<void> {
  const share = await db.shares.get(shareId);
  if (!share || share.stoppedAt) return;
  const { local, bases, pushDeviceId } = await db.transaction('r', [...shareTables(), db.settings], async () => ({
    local: await readSharedRows(share.petId),
    bases: await readBases(share.id),
    pushDeviceId: await pushDeviceForShares(),
  }));
  const changes = localChanges(local, bases).filter((c) => c.table === 'pets' && c.row !== null);
  if (changes.length === 0) return;
  const pulled = await pull(share.id, share.token, { since: share.lastSeq, changes, pushDeviceId });
  const snapshot = new Map([...local].map(([key, r]) => [key, r.json]));
  await applyRecords(share.id, pulled.records.filter((r) => r.table === 'pets'), snapshot, { lastSeq: share.lastSeq, members: pulled.members });
}

/** One sync round for a share (spec §2.4). Never rejects. */
async function round(shareId: string): Promise<RoundResult> {
  try {
    const share = await db.shares.get(shareId);
    if (!share || share.stoppedAt) return 'gone';
    // Step 1: one consistent read of the pet's rows and the base.
    const snap = await db.transaction('r', [...shareTables(), db.settings], async () => ({
      pet: await db.pets.get(share.petId),
      local: await readSharedRows(share.petId),
      bases: await readBases(share.id),
      settings: await getSettings(),
    }));
    // Step 3: the pet was deleted here without leaving first. Never send that: leave instead.
    if (!snap.pet) {
      try {
        await leaveOnServer(share);
      } catch (err) {
        await recordSyncError(share.id, errorText(err));
        return 'failed';
      }
      await removeShareLocal(share.id);
      return 'left';
    }
    // Step 2: what changed here, and notifications for new log entries.
    const changes = localChanges(snap.local, snap.bases);
    const tasks = new Map([...snap.local.values()].filter((r) => r.table === 'careTasks').map((r) => [r.id, String(r.row.name)]));
    const fresh = changes.filter((c) => c.row !== null && !snap.bases.has(rowKey(c.table, c.id)) && ENTRY_TABLES.includes(c.table));
    const { settings } = snap;
    const notices = buildNotices(fresh.map((c) => ({ table: c.table, row: c.row as Row })), {
      who: share.myName,
      petName: snap.pet.name,
      units: { temp: settings.tempUnit, weight: settings.weightUnit, length: settings.lengthUnit },
      taskName: (id) => tasks.get(id),
    });
    const pushDeviceId = settings.pushEnabled && settings.pushDeviceId ? settings.pushDeviceId : null;
    // Step 4: send every batch; only the last answer (all records since lastSeq, ours included) is applied.
    const parts = batches(changes);
    for (const [i, batch] of parts.slice(0, -1).entries()) {
      await syncShareApi(share.id, share.token, { since: share.lastSeq, changes: batch, ...(i === 0 && notices.length > 0 ? { notices } : {}), pushDeviceId });
    }
    const pulled = await pull(share.id, share.token, {
      since: share.lastSeq,
      changes: parts[parts.length - 1]!,
      ...(parts.length === 1 && notices.length > 0 ? { notices } : {}),
      pushDeviceId,
    });
    // Step 5: apply, skipping rows that changed here meanwhile.
    const snapshot = new Map([...snap.local].map(([key, r]) => [key, r.json]));
    const applied = await applyRecords(share.id, pulled.records, snapshot, { lastSeq: pulled.seq, members: pulled.members });
    if (!applied) return 'gone';
    if (applied.keptGenes) {
      try {
        await resendPet(share.id);
      } catch (err) {
        // The round itself is applied; a failed resend leaves the pet pending (and shows why).
        const result = await syncFailed(share.id, err);
        if (result !== 'failed') return result;
      }
    }
    return 'synced';
  } catch (err) {
    return syncFailed(shareId, err);
  }
}

/** Notes why a sync request failed: the share was stopped, or the error to show. */
async function syncFailed(shareId: string, err: unknown): Promise<RoundResult> {
  if (isShareGone(err)) {
    const share = await db.shares.get(shareId);
    if (!share) return 'gone';
    const owner = share.members.find((m) => m.role === 'owner');
    await markStopped(shareId, owner && owner.id !== share.memberId ? owner.name : undefined);
    return 'stopped';
  }
  await recordSyncError(shareId, errorText(err)).catch(() => {});
  return 'failed';
}

/** One round for one share, after any share work already running. */
export const syncShare = (shareId: string): Promise<RoundResult> => exclusive(() => round(shareId));

let waiting: Promise<void> | null = null;

/** One round for every share. Calls made while a run is waiting to start join that run. */
export function syncAllShares(): Promise<void> {
  if (waiting) return waiting;
  const run = exclusive(async () => {
    waiting = null;
    for (const share of await listShares()) await round(share.id);
  });
  waiting = run;
  return run;
}

/**
 * After a backup restore (which cleared the share tables): leave each share this phone had, best effort. A share
 * this phone started stops for everyone; the other phones keep their copies.
 */
export const leaveSharesQuietly = (shares: readonly Pick<Share, 'id' | 'token' | 'role'>[]): Promise<void> =>
  exclusive(async () => {
    await Promise.all(shares.map((share) => leaveOnServer(share).catch(() => {})));
  });

/** Stop sharing (owner) or leave (member), then forget the share here; the pet stays as a normal pet. */
export const stopOrLeave = (share: Pick<Share, 'id' | 'token' | 'role'>): Promise<void> =>
  exclusive(async () => {
    await leaveOnServer(share);
    await removeShareLocal(share.id);
  });
