import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UndoToast from './UndoToast';
import RemindToast from '../reminders/RemindToast';
import { deleteEntry } from './deleteEntry';
import { showRemindToast, showUndoToast } from '../reminders/toastStore';
import { resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { deletePoop, listPoops, logPoop } from '../../db/poops';
import { renderAt } from '../../test/render';
import type { Pet } from '../../domain/types';

let pet: Pet;

beforeEach(async () => {
  await resetDb();
  pet = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
  await logPoop({ petId: pet.id, at: new Date(2026, 10, 6, 8, 0).toISOString(), kind: 'normal' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Undo toast (spec Part 1 §1.2)', () => {
  it('a delete happens at once, without asking, and Undo puts the entry back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${pet.id}/poop`);
    const [row] = await screen.findAllByRole('article');
    await userEvent.click(within(row!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Poop deleted' });
    expect(confirm).not.toHaveBeenCalled();
    expect(await listPoops(pet.id)).toEqual([]);
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(await screen.findAllByRole('article')).toHaveLength(1);
    expect(await listPoops(pet.id)).toHaveLength(1);
    await vi.waitFor(() => expect(screen.queryByRole('status', { name: 'Poop deleted' })).toBeNull());
  });

  it('hides by itself after 10 seconds, and the delete stays done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const restore = vi.fn(async () => {});
      render(<UndoToast />);
      act(() => showUndoToast('Poop deleted', restore));
      expect(screen.getByRole('status', { name: 'Poop deleted' })).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(9_000);
      });
      expect(screen.getByRole('status', { name: 'Poop deleted' })).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(1_000);
      });
      expect(screen.queryByRole('status', { name: 'Poop deleted' })).toBeNull();
      expect(restore).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Dismiss hides it without undoing', async () => {
    const restore = vi.fn(async () => {});
    render(<UndoToast />);
    act(() => showUndoToast('Note deleted', restore));
    await userEvent.click(within(screen.getByRole('status', { name: 'Note deleted' })).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status', { name: 'Note deleted' })).toBeNull();
    expect(restore).not.toHaveBeenCalled();
  });

  it('shows one toast at a time: a new delete replaces the old one, and Undo restores only the newest', async () => {
    const first = vi.fn(async () => {});
    const second = vi.fn(async () => {});
    render(<UndoToast />);
    act(() => showUndoToast('Poop deleted', first));
    act(() => showUndoToast('Note deleted', second));
    expect(screen.queryByRole('status', { name: 'Poop deleted' })).toBeNull();
    await userEvent.click(within(screen.getByRole('status', { name: 'Note deleted' })).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(() => expect(screen.queryByRole('status', { name: 'Note deleted' })).toBeNull());
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('a double-tapped Delete keeps the first Undo', async () => {
    render(<UndoToast />);
    const [poop] = await listPoops(pet.id);
    await act(async () => {
      await deleteEntry('poop', () => deletePoop(poop!.id));
    });
    await act(async () => {
      await deleteEntry('poop', () => deletePoop(poop!.id)); // already gone: no new toast
    });
    await userEvent.click(within(screen.getByRole('status', { name: 'Poop deleted' })).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listPoops(pet.id)).toHaveLength(1));
  });

  it('a failed delete shows an alert and no toast', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    render(<UndoToast />);
    let deleted: boolean | undefined;
    await act(async () => {
      deleted = await deleteEntry('note', () => Promise.reject(new Error('disk full')));
    });
    expect(deleted).toBe(false);
    expect(alert).toHaveBeenCalledWith('Could not delete. Please try again.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('a failed Undo says so and keeps the toast', async () => {
    render(<UndoToast />);
    act(() => showUndoToast('Shed deleted', () => Promise.reject(new Error('disk full'))));
    await userEvent.click(within(screen.getByRole('status', { name: 'Shed deleted' })).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t undo. Please try again.');
    expect(screen.getByRole('status', { name: 'Shed deleted' })).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled());
  });

  it('the feeding toast and the Undo toast replace each other', async () => {
    render(
      <>
        <RemindToast now={new Date(2026, 10, 8, 9, 0)} />
        <UndoToast />
      </>,
    );
    act(() => showRemindToast(pet.id));
    expect(await screen.findByRole('status', { name: 'Feeding saved' })).toBeInTheDocument();
    act(() => showUndoToast('Poop deleted', async () => {}));
    expect(screen.queryByRole('status', { name: 'Feeding saved' })).toBeNull();
    expect(screen.getByRole('status', { name: 'Poop deleted' })).toBeInTheDocument();
    act(() => showRemindToast(pet.id));
    expect(screen.queryByRole('status', { name: 'Poop deleted' })).toBeNull();
    expect(await screen.findByRole('status', { name: 'Feeding saved' })).toBeInTheDocument();
  });
});
