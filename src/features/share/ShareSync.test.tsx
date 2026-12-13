import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import ShareSync from './ShareSync';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { logPoop } from '../../db/poops';
import type { Pet } from '../../domain/types';
import { createShare } from '../../lib/shareApi';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { shareWorkIdle } from './syncEngine';

const ts = '2026-12-12T18:00:00.000Z';
const pause = (ms = 50) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

let server: ShareServer;
let noodle: Pet;

beforeEach(async () => {
  await resetDb();
  server = mockShareServer();
  noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
});

afterEach(async () => {
  cleanup();
  await shareWorkIdle(); // a round started by the component finishes before the next test resets the database
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function shareAsOwner() {
  const created = await createShare({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
  await db.shares.add({
    id: created.shareId, petId: noodle.id, memberId: created.memberId, token: created.token, role: 'owner', myName: 'Dad', lastSeq: 0,
    members: [{ id: created.memberId, name: 'Dad', role: 'owner' }], names: {},
  });
  return created.shareId;
}

const syncs = () => server.routeCalls('sync');

it('does nothing while no pet is shared', async () => {
  render(<ShareSync delayMs={0} intervalMs={20} />);
  await pause(100);
  expect(server.calls).toEqual([]);
});

it('syncs when the app opens, then sends a burst of changes once, after the delay', async () => {
  const shareId = await shareAsOwner();
  render(<ShareSync delayMs={80} />);
  await vi.waitFor(() => expect(server.row(shareId, 'pets', noodle.id)).toBeDefined());
  await pause(200); // the round after the upload (nothing left to send) is done too
  await shareWorkIdle();
  const before = syncs().length;
  await logFeeding({ petId: noodle.id, at: ts, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await logPoop({ petId: noodle.id, at: ts, kind: 'normal' });
  await pause(30);
  expect(syncs()).toHaveLength(before);
  await vi.waitFor(() => expect(syncs().length).toBeGreaterThan(before));
  // One request carries both entries (logging a meal also updates the pet row).
  const sent = (syncs()[before]!.body as { changes: { table: string }[] }).changes.map((c) => c.table).sort();
  expect(sent).toEqual(['feedings', 'pets', 'poops']);
  await vi.waitFor(async () => expect(await db.syncBase.count()).toBe(3));
});

it('fetches other phones’ changes when the app comes back to the foreground or goes online', async () => {
  const shareId = await shareAsOwner();
  const alex = server.addMember(shareId, 'Alex');
  render(<ShareSync delayMs={0} />);
  await vi.waitFor(() => expect(server.row(shareId, 'pets', noodle.id)).toBeDefined());
  await shareWorkIdle();
  const note = (id: string) => ({ table: 'notes', id, row: { id, petId: noodle.id, at: ts, text: id, createdAt: ts, updatedAt: ts } });
  server.remoteSync(shareId, alex.memberId, [note('n1')]);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await vi.waitFor(async () => expect(await db.notes.get('n1')).toBeDefined());
  server.remoteSync(shareId, alex.memberId, [note('n2')]);
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await vi.waitFor(async () => expect(await db.notes.get('n2')).toBeDefined());
});

it('checks every interval while the app is visible', async () => {
  const shareId = await shareAsOwner();
  const alex = server.addMember(shareId, 'Alex');
  render(<ShareSync delayMs={0} intervalMs={60} />);
  await vi.waitFor(() => expect(server.row(shareId, 'pets', noodle.id)).toBeDefined());
  server.remoteSync(shareId, alex.memberId, [{ table: 'poops', id: 'p1', row: { id: 'p1', petId: noodle.id, at: ts, kind: 'normal', createdAt: ts, updatedAt: ts } }]);
  await vi.waitFor(async () => expect(await db.poops.get('p1')).toBeDefined(), { timeout: 2000 });
});

it('stops syncing once another phone stopped sharing', async () => {
  const shareId = await shareAsOwner();
  render(<ShareSync delayMs={0} intervalMs={40} />);
  await vi.waitFor(() => expect(syncs().length).toBeGreaterThanOrEqual(1));
  server.shares.delete(shareId);
  await vi.waitFor(async () => expect((await db.shares.get(shareId))?.stoppedAt).toBeDefined(), { timeout: 2000 });
  await shareWorkIdle();
  const count = syncs().length;
  await pause(200);
  expect(syncs()).toHaveLength(count);
});
