import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt } from '../../test/render';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import type { Pet } from '../../domain/types';
import { mockShareServer, type ShareServer } from '../../test/shareServer';
import { shareWorkIdle } from './syncEngine';
import { inviteText } from './shareActions';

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
  delete (navigator as { share?: unknown }).share;
  delete (navigator as { clipboard?: unknown }).clipboard;
});

/** After userEvent.setup(), which puts its own clipboard on navigator. */
function stubClipboard() {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

async function startSharing(name = 'Dad') {
  const user = userEvent.setup();
  renderAt(`/pets/${noodle.id}/share`);
  await user.type(await screen.findByLabelText('Your name'), name);
  await user.click(screen.getByRole('button', { name: 'Start sharing' }));
  await screen.findByLabelText('Invite code');
  return user;
}

describe('Start sharing', () => {
  it('creates the share, sends the pet and shows a code and the members', async () => {
    await startSharing();
    const shareId = [...server.shares.keys()][0]!;
    expect(server.row(shareId, 'pets', noodle.id)).toMatchObject({ name: 'Noodle' });
    expect(screen.getByLabelText('Invite code').textContent).toMatch(/^.{4}-.{4}$/);
    expect(screen.getByText(/Works once, for one phone, until/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Members' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['You · started sharing']);
    expect(await db.shares.get(shareId)).toMatchObject({ petId: noodle.id, role: 'owner', myName: 'Dad' });
    expect(server.routeCalls('create')[0]!.body).toEqual({ name: 'Dad', petName: 'Noodle', species: 'Corn Snake' });
    expect(screen.getByRole('button', { name: 'Stop sharing' })).toBeInTheDocument();
  });

  it('needs a name, and says so when the server can’t be reached', async () => {
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/share`);
    await user.click(await screen.findByRole('button', { name: 'Start sharing' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter your name (up to 30 characters).');
    server.fail.create = 0;
    await user.type(screen.getByLabelText('Your name'), 'Dad');
    await user.click(screen.getByRole('button', { name: 'Start sharing' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the RepTender server");
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Start sharing' })).toBeEnabled());
    expect(await db.shares.count()).toBe(0);
  });

  it('fills in the name used before', async () => {
    const ziggy = await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    await db.shares.add({ id: 'a'.repeat(32), petId: ziggy.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'member', myName: 'Alex', lastSeq: 0, members: [], names: {} });
    renderAt(`/pets/${noodle.id}/share`);
    expect(await screen.findByLabelText('Your name')).toHaveValue('Alex');
  });
});

describe('invites', () => {
  it('sends the invite text through the share sheet and copies the code', async () => {
    const share = vi.fn(async () => {});
    Object.defineProperty(navigator, 'share', { value: share, configurable: true, writable: true });
    const user = await startSharing();
    const writeText = stubClipboard();
    const code = screen.getByLabelText('Invite code').textContent!;
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(share).toHaveBeenCalledWith({ text: inviteText('Noodle', code) });
    expect(inviteText('Noodle', 'NBK4-H7PQ')).toBe('Join Noodle on RepTender. Open RepTender → Pets → Join a shared pet, and enter the code NBK4-H7PQ.');
    await user.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(writeText).toHaveBeenCalledWith(code);
    expect(await screen.findByRole('status')).toHaveTextContent('Code copied.');
  });

  it('copies the whole invite where there is no share sheet', async () => {
    const user = await startSharing();
    const writeText = stubClipboard();
    const code = screen.getByLabelText('Invite code').textContent!;
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(writeText).toHaveBeenCalledWith(inviteText('Noodle', code));
    expect(await screen.findByRole('status')).toHaveTextContent('Invite copied. Paste it into a message.');
  });

  it('New code replaces the code', async () => {
    const user = await startSharing();
    const first = screen.getByLabelText('Invite code').textContent;
    await user.click(screen.getByRole('button', { name: 'New code' }));
    await vi.waitFor(() => expect(screen.getByLabelText('Invite code').textContent).not.toBe(first));
    expect(server.routeCalls('invite')).toHaveLength(2);
  });

  it('a shared pet opened later offers to make a code, and lists the other phones by name', async () => {
    const created = server.createRemoteShare('Dad', 'Noodle');
    const alex = server.addMember(created.shareId, 'Alex');
    await db.shares.add({
      id: created.shareId, petId: noodle.id, memberId: alex.memberId, token: alex.token, role: 'member', myName: 'Alex', lastSeq: 0,
      members: [], names: {},
    });
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}/share`);
    const list = await screen.findByRole('list', { name: 'Members' });
    await vi.waitFor(() => expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Dad · started sharing', 'You']));
    await user.click(screen.getByRole('button', { name: 'Make an invite code' }));
    expect(await screen.findByLabelText('Invite code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument();
  });
});

describe('stop and leave', () => {
  it('the owner stops sharing for everyone; the pet stays here', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = await startSharing();
    const shareId = [...server.shares.keys()][0]!;
    await user.click(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(window.confirm).toHaveBeenCalledWith('Stop sharing Noodle? The other phones keep their own copy as a normal pet.');
    expect(await screen.findByRole('heading', { name: 'Noodle' })).toBeInTheDocument(); // back on the profile
    expect(server.shares.has(shareId)).toBe(false);
    expect(await db.shares.count()).toBe(0);
    expect(await db.syncBase.count()).toBe(0);
    expect(await db.pets.get(noodle.id)).toBeDefined();
  });

  it('nothing happens when the question is cancelled, and an error shows when offline', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = await startSharing();
    await user.click(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(server.routeCalls('stop')).toHaveLength(0);
    confirm.mockReturnValue(true);
    server.fail.stop = 0;
    await user.click(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the RepTender server");
    expect(await db.shares.count()).toBe(1);
  });
});

describe('unknown pet', () => {
  it('says the pet was not found', async () => {
    renderAt('/pets/nope/share');
    expect(await screen.findByText('Pet not found')).toBeInTheDocument();
  });
});

describe('pet profile', () => {
  it('has a Share button and a Shared chip while shared', async () => {
    renderAt(`/pets/${noodle.id}`);
    expect(await screen.findByRole('link', { name: 'Share' })).toHaveAttribute('href', `/pets/${noodle.id}/share`);
    expect(screen.queryByText('Shared')).not.toBeInTheDocument();
    await db.shares.add({ id: 'a'.repeat(32), petId: noodle.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'owner', myName: 'Dad', lastSeq: 0, members: [], names: {} });
    expect(await screen.findByText('Shared')).toBeInTheDocument();
  });

  it('says once that another phone stopped sharing', async () => {
    await db.shares.add({
      id: 'a'.repeat(32), petId: noodle.id, memberId: 'm'.repeat(32), token: 't'.repeat(43), role: 'member', myName: 'Alex', lastSeq: 3,
      members: [], names: {}, stoppedAt: '2026-12-12T18:00:00.000Z', stoppedBy: 'Dad',
    });
    const user = userEvent.setup();
    renderAt(`/pets/${noodle.id}`);
    expect(await screen.findByRole('status')).toHaveTextContent('Dad stopped sharing Noodle. Your copy stays on this phone.');
    expect(screen.queryByText('Shared')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'OK' }));
    await vi.waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect(await db.shares.count()).toBe(0);
  });
});
