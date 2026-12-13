import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { renderAt } from '../../test/render';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { logPoop } from '../../db/poops';
import { logShed } from '../../db/sheds';
import { logMeasurement } from '../../db/measurements';
import { addNote } from '../../db/notes';
import { logHabitatReading } from '../../db/habitat';
import { createVetVisit } from '../../db/vetVisits';
import { createBackup } from '../../db/backup';
import type { Pet } from '../../domain/types';
import { createShare } from '../../lib/shareApi';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { ImportBackup } from '../backup/ImportBackup';
import DaySheet from '../day/DaySheet';
import { shareWorkIdle, syncShare } from './syncEngine';

const at = new Date(2026, 11, 10, 18, 0).toISOString();
let server: ShareServer;
let noodle: Pet;

beforeEach(async () => {
  await resetDb();
  server = mockShareServer();
  noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7 });
});

afterEach(async () => {
  cleanup();
  await shareWorkIdle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** This phone shares Noodle as Dad (owner or member) and has synced once. */
async function share(role: 'owner' | 'member' = 'owner') {
  const created = await createShare({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
  await db.shares.add({
    id: created.shareId, petId: noodle.id, memberId: created.memberId, token: created.token, role, myName: 'Dad', lastSeq: 0,
    members: [{ id: created.memberId, name: 'Dad', role }], names: { [created.memberId]: 'Dad' },
  });
  await syncShare(created.shareId);
  return created;
}

describe('author chips', () => {
  it('show who logged each entry from another phone, on every history list and in the Day sheet', async () => {
    const mine = await logPoop({ petId: noodle.id, at, kind: 'normal' });
    const entries = {
      feedings: (await logFeeding({ petId: noodle.id, at, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' })).id,
      poops: (await logPoop({ petId: noodle.id, at, kind: 'runny' })).id,
      sheds: (await logShed({ petId: noodle.id, date: '2026-12-09', quality: 'complete' })).id,
      measurements: (await logMeasurement({ petId: noodle.id, date: '2026-12-09', weightG: 410 })).id,
      notes: (await addNote({ petId: noodle.id, at, text: 'Ate well' })).id,
      habitatReadings: (await logHabitatReading({ petId: noodle.id, at, warmC: 31, humidityPct: 55 })).id,
      vetVisits: (await createVetVisit({ petId: noodle.id, date: '2026-12-01', reason: 'Checkup' })).id,
    };
    const { shareId } = await share();
    // As if Alex's phone had logged these: the sync base remembers the first writer.
    const alex = server.addMember(shareId, 'Alex');
    await syncShare(shareId); // learns Alex's name
    for (const [table, id] of Object.entries(entries)) {
      await db.syncBase.update(`${shareId}|${table}|${id}`, { createdBy: alex.memberId });
    }

    for (const path of ['feedings', 'poop', 'sheds', 'weight', 'notes', 'habitat', 'vet']) {
      renderAt(`/pets/${noodle.id}/${path}`);
      await screen.findAllByRole('article');
      await vi.waitFor(() => {
        const chips = screen.getAllByRole('article').map((a) => a.querySelector('.author-chip')?.textContent ?? null).filter(Boolean);
        expect(chips, path).toEqual(['Alex']);
      });
      cleanup();
    }
    expect(await db.syncBase.get(`${shareId}|poops|${mine.id}`)).toBeDefined(); // own entry: synced, but no chip

    // The Day sheet of Dec 10: Alex's feeding, poop, note and reading have a chip; Dad's own poop has none.
    render(
      <MemoryRouter>
        <DaySheet pet={noodle} dayKey="2026-12-10" now={new Date(2026, 11, 12, 9, 0)} onClose={() => {}} />
      </MemoryRouter>,
    );
    await screen.findAllByRole('article');
    await vi.waitFor(() => {
      const rows = screen.getAllByRole('article');
      expect(rows).toHaveLength(5);
      expect(rows.map((a) => a.querySelector('.author-chip')?.textContent ?? '').sort()).toEqual(['', 'Alex', 'Alex', 'Alex', 'Alex']);
    });
  });

  it('show nothing for a pet that isn’t shared', async () => {
    await addNote({ petId: noodle.id, at, text: 'Ate well' });
    renderAt(`/pets/${noodle.id}/notes`);
    expect(await screen.findByRole('article')).toBeInTheDocument();
    expect(document.querySelector('.author-chip')).toBeNull();
  });

  it('keep the name of a member who left', async () => {
    const note = await addNote({ petId: noodle.id, at, text: 'Ate well' });
    const { shareId } = await share();
    const alex = server.addMember(shareId, 'Alex');
    await syncShare(shareId);
    await db.syncBase.update(`${shareId}|notes|${note.id}`, { createdBy: alex.memberId });
    server.shares.get(shareId)!.members.delete(alex.memberId);
    await syncShare(shareId);
    renderAt(`/pets/${noodle.id}/notes`);
    expect(await within(await screen.findByRole('article')).findByText('Alex')).toBeInTheDocument();
  });
});

describe('deleting a shared pet', () => {
  it('the owner stops sharing first, then the pet is deleted here only', async () => {
    await logPoop({ petId: noodle.id, at, kind: 'normal' });
    const { shareId } = await share('owner');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/edit`);
    await user.click(await screen.findByRole('button', { name: 'Delete pet' }));
    expect(window.confirm).toHaveBeenCalledWith(
      "Delete Noodle and all of its records from this phone? This also stops sharing Noodle; the other phones keep their copies. This can't be undone.",
    );
    expect(await screen.findByRole('heading', { name: 'My Reptiles' })).toBeInTheDocument();
    expect(server.shares.has(shareId)).toBe(false);
    expect(server.routeCalls('sync').every((c) => (c.body as { changes: { row: unknown }[] }).changes.every((ch) => ch.row !== null))).toBe(true);
    expect(await db.pets.count()).toBe(0);
    expect(await db.shares.count()).toBe(0);
  });

  it('a member leaves; offline, nothing is deleted', async () => {
    const created = server.createRemoteShare('Mum', 'Noodle');
    const dad = server.addMember(created.shareId, 'Dad');
    await db.shares.add({
      id: created.shareId, petId: noodle.id, memberId: dad.memberId, token: dad.token, role: 'member', myName: 'Dad', lastSeq: 0, members: [], names: {},
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    server.fail.leave = 0;
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/edit`);
    await user.click(await screen.findByRole('button', { name: 'Delete pet' }));
    expect(window.confirm).toHaveBeenCalledWith(
      "Delete Noodle and all of its records from this phone? You leave the shared pet; the other phones keep Noodle. This can't be undone.",
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Connect to the internet to delete a shared pet.');
    expect(await db.pets.count()).toBe(1);
    server.fail.leave = undefined;
    await user.click(screen.getByRole('button', { name: 'Delete pet' }));
    expect(await screen.findByRole('heading', { name: 'My Reptiles' })).toBeInTheDocument();
    expect(server.shares.get(created.shareId)!.members.has(dad.memberId)).toBe(false);
    expect(await db.pets.count()).toBe(0);
  });

  it('a pet whose sharing was stopped elsewhere deletes without asking the server', async () => {
    await db.shares.add({
      id: 'a'.repeat(32), petId: noodle.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'member', myName: 'Dad', lastSeq: 1,
      members: [], names: {}, stoppedAt: at, stoppedBy: 'Mum',
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/edit`);
    await user.click(await screen.findByRole('button', { name: 'Delete pet' }));
    expect(window.confirm).toHaveBeenCalledWith("Delete Noodle and all of its records? This can't be undone.");
    expect(await screen.findByRole('heading', { name: 'My Reptiles' })).toBeInTheDocument();
    expect(server.calls).toEqual([]);
    expect(await db.shares.count()).toBe(0);
  });
});

describe('restoring a backup', () => {
  it('warns, then leaves every share on the server; the restored data has no shares', async () => {
    const text = JSON.stringify(await createBackup());
    const { shareId } = await share('owner');
    render(<ImportBackup />);
    fireEvent.change(screen.getByLabelText('Import backup'), {
      target: { files: [new File([text], 'reptender-backup.json', { type: 'application/json' })] },
    });
    const sheet = await screen.findByRole('dialog', { name: 'Import backup' });
    await vi.waitFor(() => expect(sheet).toHaveTextContent('This iPhone also stops sharing pets. The other phones keep their copies.'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Replace all data' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Backup imported');
    await shareWorkIdle();
    expect(server.shares.has(shareId)).toBe(false);
    expect(await db.shares.count()).toBe(0);
    expect(await db.syncBase.count()).toBe(0);
    expect(await db.pets.count()).toBe(1);
  });
});
