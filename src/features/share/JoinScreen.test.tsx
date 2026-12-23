import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Blob as NodeBlob } from 'node:buffer';
import { renderAt } from '../../test/render';
import { db, resetDb } from '../../db/db';
import { archivePet, createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { addNote } from '../../db/notes';
import { savePhoto } from '../../db/photos';
import { createVetVisit } from '../../db/vetVisits';
import { pendingSignature } from '../../db/shares';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { cancelJoin, completeJoin, findSharedPet, normalizeInviteCode } from './joinActions';
import { shareWorkIdle, syncShare } from './syncEngine';

const ts = '2026-12-12T18:00:00.000Z';
let server: ShareServer;

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob);
  await resetDb();
  server = mockShareServer();
});

afterEach(async () => {
  cleanup();
  await shareWorkIdle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Dad's phone shared Noodle (with one meal) and made a code. */
function dadSharedNoodle() {
  const created = server.createRemoteShare('Dad', 'Noodle');
  const petId = 'dads-noodle';
  const pet = { id: petId, name: 'Noodle', species: 'Corn Snake', sex: 'unknown', birthDateApprox: false, origin: 'unknown', feedingIntervalDays: 7, usualQuantity: 1, habitatTargets: {}, createdAt: ts, updatedAt: ts };
  const meal = { id: 'meal-1', petId, at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate', createdAt: ts, updatedAt: ts };
  server.remoteSync(created.shareId, created.memberId, [
    { table: 'pets', id: petId, row: pet },
    { table: 'feedings', id: meal.id, row: meal },
  ]);
  return { ...created, petId, code: server.makeCode(created.shareId) };
}

/** The labels of the radios in the "Is this one of your pets?" group. */
async function petChoices() {
  const radios = within(await screen.findByRole('radiogroup', { name: 'Is this one of your pets?' })).getAllByRole('radio');
  return { radios, labels: radios.map((r) => r.closest('label')!.textContent) };
}

async function findPet(code: string, name = 'Alex') {
  const user = userEvent.setup();
  renderAt('/join');
  await user.type(await screen.findByLabelText('Invite code'), code);
  await user.type(screen.getByLabelText('Your name'), name);
  await user.click(screen.getByRole('button', { name: 'Find pet' }));
  return user;
}

it('reads codes the way people type them', () => {
  expect(normalizeInviteCode('nbk4-h7pq')).toBe('NBK4H7PQ');
  expect(normalizeInviteCode(' NBK4 H7PQ ')).toBe('NBK4H7PQ');
  expect(normalizeInviteCode('NBK4-H7P')).toBeUndefined();
  expect(normalizeInviteCode('NBK4-H7P0')).toBeUndefined(); // 0 is never used
});

describe('joining as a new pet', () => {
  it('finds the pet, then writes it with its history and opens it', async () => {
    const dad = dadSharedNoodle();
    const user = await findPet(dad.code.toLowerCase());
    expect((await screen.findByText('Noodle')).parentElement).toHaveTextContent('Noodle · Corn Snake, shared by Dad');
    expect(await db.pets.count()).toBe(0); // nothing written before Join
    await user.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('heading', { name: 'Noodle' })).toBeInTheDocument();
    expect(await db.pets.get(dad.petId)).toMatchObject({ name: 'Noodle' });
    expect(await db.feedings.get('meal-1')).toMatchObject({ foodItem: 'Pinky mouse' });
    expect(await db.shares.get(dad.shareId)).toMatchObject({ role: 'member', myName: 'Alex', petId: dad.petId });
    expect(await db.syncBase.get(`${dad.shareId}|feedings|meal-1`)).toMatchObject({ createdBy: dad.memberId });
    expect(server.routeCalls('join')[0]!.body).toEqual({ code: dad.code.replace('-', ''), name: 'Alex' });
  });

  it('holds a sync base for every joined row, so the first round sends nothing back', async () => {
    const dad = dadSharedNoodle();
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    await screen.findByRole('heading', { name: 'Noodle' });
    await shareWorkIdle();
    expect((await db.syncBase.where('shareId').equals(dad.shareId).primaryKeys()).sort()).toEqual([
      `${dad.shareId}|feedings|meal-1`,
      `${dad.shareId}|pets|${dad.petId}`,
    ]);
    const before = server.routeCalls('sync').length;
    expect(await syncShare(dad.shareId)).toBe('synced');
    const rounds = server.routeCalls('sync').slice(before);
    expect(rounds.length).toBeGreaterThan(0);
    for (const call of rounds) expect((call.body as { changes: unknown[] }).changes).toEqual([]);
  });

  it('Cancel leaves the share again and writes nothing', async () => {
    const dad = dadSharedNoodle();
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: 'My Reptiles' })).toBeInTheDocument();
    expect(server.routeCalls('leave')).toHaveLength(1);
    expect(server.shares.get(dad.shareId)!.members.size).toBe(1);
    expect(await db.pets.count()).toBe(0);
    expect(await db.shares.count()).toBe(0);
  });
});

describe('joining in place of a pet already on this phone', () => {
  it('offers Combine with Dad’s first, and Join keeps both histories and this phone’s photo', async () => {
    const dad = dadSharedNoodle();
    const photoId = await savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 1, height: 1 });
    const mine = await createPet({ name: 'Noods', species: 'Corn Snake', feedingIntervalDays: 10, photoId });
    await logFeeding({ petId: mine.id, at: ts, foodItem: 'Rat', quantity: 1, outcome: 'ate' });
    await logFeeding({ petId: mine.id, at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' }); // same day as Dad's
    await addNote({ petId: mine.id, at: ts, text: 'mine' });
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('radio', { name: "Yes, it's my Noods" }));
    expect(screen.getByText("What about Noods's records on this phone?")).toBeInTheDocument();
    const group = screen.getByRole('radiogroup', { name: "What about Noods's records on this phone?" });
    expect(within(group).getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(["Combine with Dad's", "Use Dad's only"]);
    expect(screen.getByRole('radio', { name: "Combine with Dad's" })).toBeChecked();
    expect(screen.getByRole('note')).toHaveTextContent(
      "Your entries and Dad's are kept together. Dad's pet details are used (name, feeding schedule, habitat targets). Your photos of the pet and its parents stay. Entries you both logged on the same day are kept once. Genes are kept from yours where Dad has none.",
    );
    expect(screen.queryByRole('button', { name: 'Export backup' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('heading', { name: 'Noodle' })).toBeInTheDocument();
    expect(await db.pets.get(mine.id)).toBeUndefined();
    expect(await db.pets.get(dad.petId)).toMatchObject({ name: 'Noodle', feedingIntervalDays: 7, photoId });
    expect((await db.notes.toArray()).map((n) => [n.text, n.petId])).toEqual([['mine', dad.petId]]);
    expect((await db.feedings.toArray()).map((f) => f.foodItem).sort()).toEqual(['Pinky mouse', 'Rat']);
  });

  it('replaces that pet’s records with Dad’s, keeps its photo, and warns first', async () => {
    const dad = dadSharedNoodle();
    const photoId = await savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 1, height: 1 });
    const mine = await createPet({ name: 'Noods', species: 'Corn Snake', feedingIntervalDays: 7, photoId });
    await logFeeding({ petId: mine.id, at: ts, foodItem: 'Rat', quantity: 1, outcome: 'ate' });
    await addNote({ petId: mine.id, at: ts, text: 'mine' });
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('radio', { name: "Yes, it's my Noods" }));
    await user.click(screen.getByRole('radio', { name: "Use Dad's only" }));
    expect(screen.getByRole('note')).toHaveTextContent("Your Noods's records on this phone will be replaced by Dad's. Your photos of the pet and its parents stay.");
    expect(screen.getByRole('button', { name: 'Export backup' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('heading', { name: 'Noodle' })).toBeInTheDocument();
    expect(await db.pets.get(mine.id)).toBeUndefined();
    expect(await db.pets.get(dad.petId)).toMatchObject({ name: 'Noodle', photoId });
    expect(await db.photos.get(photoId)).toBeDefined();
    expect(await db.notes.count()).toBe(0);
    expect((await db.feedings.toArray()).map((f) => f.id)).toEqual(['meal-1']);
  });

  it('pre-selects a pet with the same name and leaves out archived pets', async () => {
    const dad = dadSharedNoodle();
    const mine = await createPet({ name: ' noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
    const old = await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    await archivePet(old.id);
    const user = await findPet(dad.code);
    const { radios, labels } = await petChoices();
    expect(labels).toEqual(['No, add it as a new pet', "Yes, it's my noodle"]);
    expect(radios[1]).toBeChecked();
    expect(screen.getByRole('radio', { name: "Combine with Dad's" })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: "Use Dad's only" }));
    expect(screen.getByRole('note')).toHaveTextContent('Make a backup first if you want to keep a copy.');
    expect(mine.id).not.toBe(dad.petId);
  });

  it('"No, add it as a new pet" shows neither option', async () => {
    const dad = dadSharedNoodle();
    await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
    const user = await findPet(dad.code);
    expect(await screen.findByRole('radio', { name: "Combine with Dad's" })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'No, add it as a new pet' }));
    expect(screen.queryByRole('radio', { name: "Combine with Dad's" })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: "Use Dad's only" })).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('joining the same pet again (after it was stopped) can only replace that pet', async () => {
    const dad = dadSharedNoodle();
    await db.pets.add({ ...(server.row(dad.shareId, 'pets', dad.petId) as object), id: dad.petId } as never);
    await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    await findPet(dad.code);
    const { radios, labels } = await petChoices();
    expect(labels).toEqual(["Yes, it's my Noodle"]);
    expect(radios[0]).toBeChecked();
    expect(screen.getByRole('radio', { name: "Combine with Dad's" })).toBeChecked(); // the choice is offered for a rejoin too
    expect(screen.getByRole('radio', { name: "Use Dad's only" })).not.toBeChecked();
  });
});

describe('joining the same pet again keeps its own vet photos', () => {
  it('keeps the photo of a visit that comes back, drops the photo of a visit the sharer lacks, and sends nothing back', async () => {
    const dad = dadSharedNoodle();
    const photo = () => savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 1, height: 1 });
    await db.pets.add({ ...(server.row(dad.shareId, 'pets', dad.petId) as object), id: dad.petId } as never);
    const kept = await createVetVisit({ petId: dad.petId, date: '2026-12-01', clinic: 'Exotic Vets', photoIds: [await photo()] });
    const lost = await createVetVisit({ petId: dad.petId, date: '2026-12-02', clinic: 'Other Clinic', photoIds: [await photo()] });
    const { photoIds: keptPhotos, ...shared } = kept;
    server.remoteSync(dad.shareId, dad.memberId, [{ table: 'vetVisits', id: kept.id, row: shared as never }]);
    const user = await findPet(dad.code);
    await user.click(await screen.findByRole('radio', { name: "Use Dad's only" }));
    await user.click(screen.getByRole('button', { name: 'Join' }));
    await screen.findByRole('heading', { name: 'Noodle' });
    expect(await db.vetVisits.get(kept.id)).toMatchObject({ clinic: 'Exotic Vets', photoIds: keptPhotos });
    expect(await db.photos.get(keptPhotos[0]!)).toBeDefined();
    expect(await db.vetVisits.get(lost.id)).toBeUndefined();
    expect(await db.photos.get(lost.photoIds[0]!)).toBeUndefined();
    expect(await db.photos.count()).toBe(1);
    await shareWorkIdle();
    expect(await pendingSignature()).toBe(''); // the restored photoIds are local only: nothing looks changed
    expect(await syncShare(dad.shareId)).toBe('synced');
    for (const call of server.routeCalls('sync')) expect((call.body as { changes: unknown[] }).changes).toEqual([]);
  });
});

describe('a share this phone already has', () => {
  /** This phone is Dad: it owns the share and holds the pet. */
  async function ownShare() {
    const dad = dadSharedNoodle();
    await db.pets.add({ ...(server.row(dad.shareId, 'pets', dad.petId) as object), id: dad.petId } as never);
    await db.shares.add({
      id: dad.shareId, petId: dad.petId, memberId: dad.memberId, token: dad.token, role: 'owner', myName: 'Dad', lastSeq: 0,
      members: [{ id: dad.memberId, name: 'Dad', role: 'owner' }], names: {},
    });
    return dad;
  }

  it('says so inline when the owner enters their own code, and keeps the share', async () => {
    const dad = await ownShare();
    await findPet(dad.code);
    expect(await screen.findByRole('alert')).toHaveTextContent('This phone already shares Noodle.');
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument();
    expect(await db.shares.get(dad.shareId)).toMatchObject({ role: 'owner', token: dad.token, myName: 'Dad' });
    expect(await db.shares.count()).toBe(1);
    expect(await db.syncBase.count()).toBe(0);
    expect(server.routeCalls('leave')).toHaveLength(1); // the extra membership is left again, with its own token
    expect(server.routeCalls('leave')[0]!.token).not.toBe(dad.token);
    expect(server.routeCalls('stop')).toHaveLength(0);
    expect(server.shares.get(dad.shareId)!.members.size).toBe(1);
  });

  it('says so too when another share of the same pet is on this phone', async () => {
    const dad = dadSharedNoodle();
    await db.pets.add({ ...(server.row(dad.shareId, 'pets', dad.petId) as object), id: dad.petId } as never);
    await db.shares.add({ id: 'c'.repeat(32), petId: dad.petId, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'owner', myName: 'Me', lastSeq: 0, members: [], names: {} });
    await findPet(dad.code);
    expect(await screen.findByRole('alert')).toHaveTextContent('This phone already shares Noodle.');
    expect(await db.shares.count()).toBe(1);
    expect(server.shares.get(dad.shareId)!.members.size).toBe(1);
  });

  it('does not offer a pet that is already shared as the one to replace', async () => {
    const dad = dadSharedNoodle();
    const shared = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
    await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    await db.shares.add({ id: 'c'.repeat(32), petId: shared.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'owner', myName: 'Me', lastSeq: 0, members: [], names: {} });
    await findPet(dad.code);
    const { labels } = await petChoices();
    expect(labels).toEqual(['No, add it as a new pet', "Yes, it's my Ziggy"]);
  });
});

describe('cancelJoin', () => {
  it('does nothing once the join has completed (leaving the screen while "Joining..." is shown)', async () => {
    const dad = dadSharedNoodle();
    const pending = await findSharedPet(dad.code, 'Alex');
    await completeJoin(pending);
    await cancelJoin(pending);
    expect(server.routeCalls('leave')).toHaveLength(0);
    expect(server.shares.get(dad.shareId)!.members.size).toBe(2);
    expect(await db.shares.get(dad.shareId)).toMatchObject({ role: 'member', token: pending.token });
  });

  it('leaves the share when the join never happened', async () => {
    const dad = dadSharedNoodle();
    const pending = await findSharedPet(dad.code, 'Alex');
    await cancelJoin(pending);
    expect(server.routeCalls('leave')).toHaveLength(1);
    expect(server.shares.get(dad.shareId)!.members.size).toBe(1);
  });
});

describe('errors', () => {
  it('explains a wrong code, too many tries, a full share and no internet', async () => {
    const dad = dadSharedNoodle();
    const user = await findPet('NBK4-H7PQ');
    expect(await screen.findByRole('alert')).toHaveTextContent("That code didn't work. Check it, or ask for a new code (each code works once, for 24 hours).");
    const field = screen.getByLabelText('Invite code');
    const retry = async (status: number) => {
      server.fail.join = status;
      await user.clear(field);
      await user.type(field, dad.code);
      await user.click(screen.getByRole('button', { name: 'Find pet' }));
    };
    await retry(429);
    expect(await screen.findByText('Too many wrong codes. Wait 10 minutes, then try again.')).toBeInTheDocument();
    await retry(409);
    expect(await screen.findByText('This pet is already shared with 8 phones.')).toBeInTheDocument();
    await retry(0);
    expect(await screen.findByText(/Couldn't reach the RepTender server/)).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, 'abc');
    server.fail.join = undefined;
    await user.click(screen.getByRole('button', { name: 'Find pet' }));
    expect(await screen.findByText('Enter the 8-character code, like NBK4-H7PQ.')).toBeInTheDocument();
    expect(await db.pets.count()).toBe(0);
  });
});

describe('pets home', () => {
  it('links to Join a shared pet and marks shared pets', async () => {
    const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
    renderAt('/');
    expect(await screen.findByRole('link', { name: 'Join a shared pet' })).toHaveAttribute('href', '/join');
    expect(screen.queryByText('Shared')).not.toBeInTheDocument();
    await db.shares.add({ id: 'a'.repeat(32), petId: noodle.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'owner', myName: 'Dad', lastSeq: 0, members: [], names: {} });
    expect(await screen.findByText('Shared')).toBeInTheDocument();
  });
});
