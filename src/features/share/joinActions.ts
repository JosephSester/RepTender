import { db } from '../../db/db';
import { deletePet } from '../../db/pets';
import { activeShareFor, applyRecords, shareTables } from '../../db/shares';
import { combineIntoShare } from '../../db/combine';
import { validRow } from '../../db/backupSchema';
import { isShareableId, keepLocalGenes, withLocalFields, type Row } from '../../domain/shareRows';
import type { Pet, Share } from '../../domain/types';
import { joinShare, leaveShare, ShareApiError, type Joined } from '../../lib/shareApi';
import { checkName, ShareError } from './shareActions';
import { exclusive, pull, pushDeviceForShares, type Pulled } from './syncEngine';

/** A pet found with a code: this phone is already a member on the server, nothing is written here yet. */
export interface PendingJoin extends Joined {
  myName: string;
  /** The shared pet's id (the owner's). */
  petId: string;
  pulled: Pulled;
}

const CODE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;

/** "nbk4 h7pq" → "NBK4H7PQ", or undefined when it can't be a code (same rules as the server). */
export function normalizeInviteCode(input: string): string | undefined {
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  return CODE.test(code) ? code : undefined;
}

function joinError(err: unknown): unknown {
  if (!(err instanceof ShareApiError)) return err;
  if (err.status === 404) return new ShareError("That code didn't work. Check it, or ask for a new code (each code works once, for 24 hours).");
  if (err.status === 429) return new ShareError('Too many wrong codes. Wait 10 minutes, then try again.');
  if (err.status === 409) return new ShareError('This pet is already shared with 8 phones.');
  return err;
}

/** Find pet (spec §2.1): joins with the code and downloads the pet and its history, without writing anything yet. */
export async function findSharedPet(codeInput: string, name: string): Promise<PendingJoin> {
  const myName = checkName(name);
  const code = normalizeInviteCode(codeInput);
  if (!code) throw new ShareError('Enter the 8-character code, like NBK4-H7PQ.');
  const pushDeviceId = await pushDeviceForShares();
  let joined: Joined;
  try {
    joined = await joinShare({ code, name: myName, ...(pushDeviceId ? { pushDeviceId } : {}) });
  } catch (err) {
    throw joinError(err);
  }
  try {
    const pulled = await pull(joined.shareId, joined.token, { since: 0, changes: [], pushDeviceId });
    const pet = pulled.records.find((r) => r.table === 'pets' && r.row !== null && isShareableId(r.id) && validRow('pets', withLocalFields('pets', r.row, undefined)));
    if (!pet) {
      throw new ShareError(`${joined.ownerName}'s phone hasn't sent ${joined.petName} yet. Ask ${joined.ownerName} to open RepTender, then use a new code.`);
    }
    // This phone already shares this pet (e.g. the owner enters their own code): joining again would replace that share's token.
    // Throwing here leaves the membership just made on the server again (below), and the share stays as it is.
    const shared = (await db.shares.get(joined.shareId)) ?? (await activeShareFor(pet.id));
    if (shared && !shared.stoppedAt) {
      throw new ShareError(`This phone already shares ${typeof pet.row?.name === 'string' ? pet.row.name : joined.petName}.`);
    }
    return { ...joined, myName, petId: pet.id, pulled };
  } catch (err) {
    await leaveShare(joined.shareId, joined.token).catch(() => {});
    throw err;
  }
}

/** Cancel after Find pet: this phone leaves the share again (best effort). */
export const cancelJoin = (pending: PendingJoin): Promise<void> =>
  exclusive(async () => {
    // Leaving the screen while "Joining…" is shown queues this behind the join: once the join has written the share, keep it.
    if ((await db.shares.get(pending.shareId))?.token === pending.token) return;
    await leaveShare(pending.shareId, pending.token).catch(() => {});
  });

/** What happens to the records of the pet a join goes in place of (Plan 7): kept next to the sharer's, or replaced. */
export type JoinMode = 'combine' | 'replace';

/** What stays from this phone's own pet after joining in its place: its photo, its parents' photos and, when combining, genes the share doesn't have. */
async function keepFromMine(petId: string, mine: Pet | undefined, mode: JoinMode): Promise<void> {
  const pet = await db.pets.get(petId);
  if (!pet || !mine) return;
  const next = (mode === 'combine' ? keepLocalGenes(pet as unknown as Row, mine as unknown as Row) : { ...pet }) as unknown as Pet;
  if (mine.photoId) next.photoId = mine.photoId;
  for (const parent of ['sire', 'dam'] as const) {
    const photoId = mine[parent]?.photoId;
    if (photoId) next[parent] = { ...next[parent], photoId };
  }
  await db.pets.put(next);
}

/**
 * Join (spec §2.4): writes the shared pet with the owner's ids and its history. With `replacePetId`, that local pet's
 * photos (its own and its parents') go to the shared pet, and its records are either deleted first (`replace`: the owner's data wins)
 * or kept next to the owner's (`combine`, Plan 7: duplicates skipped, the owner's pet details win). Returns the pet id.
 */
export function completeJoin(pending: PendingJoin, replacePetId?: string, mode: JoinMode = 'replace'): Promise<string> {
  return exclusive(async () => {
    const share: Share = {
      id: pending.shareId, petId: pending.petId, memberId: pending.memberId, token: pending.token, role: 'member', myName: pending.myName,
      lastSeq: 0, members: pending.pulled.members, names: {},
    };
    await db.transaction('rw', shareTables(), async () => {
      if (replacePetId !== pending.petId && (await db.pets.get(pending.petId))) {
        throw new ShareError(`This phone already has a copy of ${pending.petName}. Choose it under "Is this one of your pets?".`);
      }
      const mine = replacePetId ? await db.pets.get(replacePetId) : undefined;
      if (replacePetId && mode === 'combine') {
        await db.shares.where('petId').anyOf([replacePetId, pending.petId]).delete(); // old "stopped" notes
        await db.shares.add(share);
        await combineIntoShare(share, pending.pulled, replacePetId);
        await keepFromMine(pending.petId, mine, mode);
        return;
      }
      const visitPhotos = new Map<string, string[]>(); // vet visit id -> this phone's photos of it
      if (replacePetId) {
        // Photos are never shared, so each phone keeps its own: those of a visit that comes back from the sharer stay.
        const returning = new Set(pending.pulled.records.filter((r) => r.table === 'vetVisits' && r.row !== null).map((r) => r.id));
        for (const v of await db.vetVisits.where('petId').equals(replacePetId).toArray()) {
          if (returning.has(v.id) && v.photoIds.length > 0) visitPhotos.set(v.id, v.photoIds);
        }
        await deletePet(replacePetId, { keepPhoto: true, keepVisitPhotos: new Set(visitPhotos.keys()) });
        await db.shares.where('petId').equals(replacePetId).delete();
      }
      await db.shares.where('petId').equals(pending.petId).delete(); // an old "stopped" note
      await db.shares.add(share);
      await applyRecords(share.id, pending.pulled.records, null, { lastSeq: pending.pulled.seq, members: pending.pulled.members });
      await keepFromMine(pending.petId, mine, mode);
      // photoIds are local-only (not part of a row's shared form), so putting them back doesn't make the row look changed.
      for (const [visitId, photoIds] of visitPhotos) {
        const visit = await db.vetVisits.get(visitId);
        if (visit?.petId === pending.petId) await db.vetVisits.update(visitId, { photoIds });
        else await db.photos.bulkDelete(photoIds); // the visit didn't make it in: its photos would be orphans
      }
    });
    return pending.petId;
  });
}
