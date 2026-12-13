import { db } from '../../db/db';
import { getPet } from '../../db/pets';
import { activeShareFor } from '../../db/shares';
import { clip, isShareableId } from '../../domain/shareRows';
import { createInvite, createShare, ShareApiError, type Invite } from '../../lib/shareApi';
import { exclusive, pushDeviceForShares, syncShare } from './syncEngine';

/** A share step that failed in a way the user can act on. `message` is shown as is. */
export class ShareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShareError';
  }
}

/** The server's limit for a member name. */
export const MAX_NAME = 30;

/** The text for an inline role="alert" message. */
export function shareErrorText(err: unknown): string {
  return err instanceof ShareError || err instanceof ShareApiError ? err.message : 'Something went wrong. Please try again.';
}

/** "Dad" → "Dad"; refuses a blank name or one the server wouldn't take. */
export function checkName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_NAME) throw new ShareError(`Enter your name (up to ${MAX_NAME} characters).`);
  return trimmed;
}

/** The name this phone used last time it shared or joined, to fill in the field. */
export async function defaultName(): Promise<string> {
  const shares = await db.shares.toArray();
  return shares.at(-1)?.myName ?? '';
}

/** The invite message for the phone's share sheet (spec §2.1). */
export const inviteText = (petName: string, code: string): string =>
  `Join ${petName} on RepTender. Open RepTender → Pets → Join a shared pet, and enter the code ${code}.`;

/**
 * A fresh invite code. The pet is sent to the server first, so the other phone always finds it there.
 * A new code replaces the older unused one.
 */
export async function newInvite(shareId: string): Promise<Invite> {
  const result = await syncShare(shareId);
  if (result === 'stopped' || result === 'gone' || result === 'left') throw new ShareError('This pet is no longer shared.');
  const share = await db.shares.get(shareId);
  if (result === 'failed' || !share) {
    throw new ShareError(share?.error ?? "Couldn't reach the RepTender server. Check the internet connection and try again.");
  }
  return createInvite(share.id, share.token);
}

/** Start sharing (spec §2.1): creates the share on the server, sends the pet, and makes the first invite code. */
export async function startSharing(petId: string, name: string): Promise<Invite> {
  const myName = checkName(name);
  const shareId = await exclusive(async () => {
    const existing = await activeShareFor(petId);
    if (existing) return existing.id; // already shared (a second tap)
    const pet = await getPet(petId);
    if (!pet) throw new ShareError('This pet is no longer on this phone.');
    if (!isShareableId(pet.id)) throw new ShareError("This pet can't be shared: it comes from a very old backup. Add it again as a new pet to share it.");
    const pushDeviceId = await pushDeviceForShares();
    const created = await createShare({
      name: myName, petName: clip(pet.name, 60).trim(), species: clip(pet.species, 60).trim(), ...(pushDeviceId ? { pushDeviceId } : {}),
    });
    await db.transaction('rw', db.shares, async () => {
      await db.shares.where('petId').equals(petId).delete(); // an old "stopped" note
      await db.shares.add({
        id: created.shareId, petId, memberId: created.memberId, token: created.token, role: 'owner', myName, lastSeq: 0,
        members: [{ id: created.memberId, name: myName, role: 'owner' }], names: { [created.memberId]: myName },
      });
    });
    return created.shareId;
  });
  return newInvite(shareId);
}
