import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PoopScreen from './PoopScreen';
import LogPoopSheet from './LogPoopSheet';
import { resetDb } from '../../db/db';
import { createPet, getPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { listPoops, logPoop } from '../../db/poops';
import { renderAt } from '../../test/render';

const now = new Date(2026, 10, 8, 9, 0);
const t = (m: number, d: number, h = 18) => new Date(2026, m, d, h, 0).toISOString();
let petId: string;

beforeEach(async () => {
  await resetDb();
  petId = (await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 })).id;
  await logFeeding({ petId, at: t(9, 22), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await logFeeding({ petId, at: t(10, 3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await logPoop({ petId, at: t(9, 26, 9), kind: 'normal' });
  await logPoop({ petId, at: t(10, 6, 8), kind: 'normal', notes: 'Big one' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderPoop() {
  return render(
    <MemoryRouter initialEntries={[`/pets/${petId}/poop`]}>
      <Routes>
        <Route path="/pets/:id/poop" element={<PoopScreen now={now} />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PoopScreen', () => {
  it('shows the last poop, the typical gap and a labelled history', async () => {
    renderPoop();
    expect(await screen.findByRole('heading', { name: 'Poop log' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '‹ Noodle' })).toHaveAttribute('href', `/pets/${petId}`);
    expect(screen.getByText('Fri, Nov 6 · 2 days ago')).toBeInTheDocument();
    expect(screen.getByText('Usually 3–4 days after a meal')).toBeInTheDocument();
    const items = await screen.findAllByRole('article');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Nov 6 · 3 days after Nov 3 meal');
    expect(items[0]).toHaveTextContent('Big one');
    expect(items[1]).toHaveTextContent('Oct 26 · 4 days after Oct 22 meal');
  });

  it('a double tap on Log poop now logs only one poop', async () => {
    renderPoop();
    const button = await screen.findByRole('button', { name: 'Log poop now' });
    fireEvent.click(button);
    fireEvent.click(button);
    await vi.waitFor(async () => expect(await listPoops(petId)).toHaveLength(3));
    await vi.waitFor(() => expect(button).toBeEnabled());
    expect(await listPoops(petId)).toHaveLength(3);
  });

  it('logs a poop in one tap with the chosen kind', async () => {
    renderPoop();
    await userEvent.click(await screen.findByRole('radio', { name: 'Runny' }));
    await userEvent.click(screen.getByRole('button', { name: 'Log poop now' }));
    await vi.waitFor(async () => expect(await listPoops(petId)).toHaveLength(3));
    expect((await listPoops(petId)).at(-1)).toMatchObject({ kind: 'runny', at: now.toISOString() });
  });

  it('logs an earlier poop from the sheet', async () => {
    renderPoop();
    await userEvent.click(await screen.findByRole('button', { name: 'Log poop' }));
    const sheet = screen.getByRole('dialog', { name: 'Log poop' });
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Abnormal' }));
    fireEvent.change(within(sheet).getByLabelText('Date'), { target: { value: '2026-11-07' } });
    await userEvent.type(within(sheet).getByLabelText('Notes'), 'Mucus');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save poop' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await listPoops(petId)).at(-1)).toMatchObject({
      kind: 'abnormal', notes: 'Mucus', at: new Date(2026, 10, 7, 9, 0).toISOString(),
    });
  });

  it('a cleared date in the sheet blocks saving without crashing', async () => {
    renderPoop();
    await userEvent.click(await screen.findByRole('button', { name: 'Log poop' }));
    const sheet = screen.getByRole('dialog', { name: 'Log poop' });
    await userEvent.clear(within(sheet).getByLabelText('Date'));
    expect(within(sheet).getByRole('button', { name: 'Save poop' })).toBeDisabled();
  });

  it('deletes an entry at once, and Undo brings it back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${petId}/poop`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Poop deleted' });
    expect(await listPoops(petId)).toHaveLength(1);
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listPoops(petId)).toHaveLength(2));
  });

  it('edits an entry: the sheet opens filled in, and the date and kind can change', async () => {
    renderPoop();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit poop' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-11-06');
    expect(within(sheet).getByLabelText('Time')).toHaveValue('08:00');
    expect(within(sheet).getByRole('radio', { name: 'Normal' })).toHaveAttribute('aria-checked', 'true');
    expect(within(sheet).getByLabelText('Notes')).toHaveValue('Big one');
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Runny' }));
    fireEvent.change(within(sheet).getByLabelText('Date'), { target: { value: '2026-11-05' } });
    await userEvent.clear(within(sheet).getByLabelText('Notes'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const poops = await listPoops(petId);
    expect(poops).toHaveLength(2);
    expect(poops.at(-1)).toMatchObject({ kind: 'runny', at: new Date(2026, 10, 5, 8, 0).toISOString() });
    expect(poops.at(-1)!.notes).toBeUndefined();
  });

  it('"Delete this entry" in the edit sheet deletes it, with Undo', async () => {
    renderAt(`/pets/${petId}/poop`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Edit poop' })).getByRole('button', { name: 'Delete this entry' }));
    const toast = await screen.findByRole('status', { name: 'Poop deleted' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await listPoops(petId)).toHaveLength(1);
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listPoops(petId)).toHaveLength(2));
  });

  it('a starting date opens the log sheet on that day', async () => {
    const pet = (await getPet(petId))!;
    const onClose = vi.fn();
    render(<LogPoopSheet pet={pet} open date="2026-10-30" now={now} onClose={onClose} />);
    const sheet = screen.getByRole('dialog', { name: 'Log poop' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-10-30');
    expect(within(sheet).getByLabelText('Time')).toHaveValue('09:00');
    expect(within(sheet).queryByRole('button', { name: 'Delete this entry' })).toBeNull();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save poop' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await listPoops(petId)).toContainEqual(
      expect.objectContaining({ at: new Date(2026, 9, 30, 9, 0).toISOString(), kind: 'normal' }),
    );
  });

  it('is routed at /pets/:id/poop', async () => {
    renderAt(`/pets/${petId}/poop`);
    expect(await screen.findByRole('heading', { name: 'Poop log' })).toBeInTheDocument();
  });

  it('says when the pet does not exist', async () => {
    renderAt('/pets/missing/poop');
    expect(await screen.findByText('Pet not found')).toBeInTheDocument();
  });
});
