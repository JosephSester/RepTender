import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ShedsScreen from './ShedsScreen';
import LogShedSheet from './LogShedSheet';
import { resetDb } from '../../db/db';
import { createPet, getPet } from '../../db/pets';
import { listSheds, logShed, markInBlue } from '../../db/sheds';
import { renderAt } from '../../test/render';

const now = new Date(2026, 10, 8, 9, 0);
let petId: string;

beforeEach(async () => {
  await resetDb();
  petId = (await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 })).id;
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function threeSheds() {
  await logShed({ petId, date: '2026-08-16', quality: 'partial', notes: 'Stuck on the tail tip, soaked 15 min' });
  await logShed({ petId, date: '2026-09-18', quality: 'complete' });
  await logShed({ petId, date: '2026-10-21', quality: 'complete', inBlueDate: '2026-10-14' });
}

function renderSheds() {
  return render(
    <MemoryRouter initialEntries={[`/pets/${petId}/sheds`]}>
      <Routes>
        <Route path="/pets/:id/sheds" element={<ShedsScreen now={now} />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ShedsScreen', () => {
  it('predicts the next shed and lists the history newest first', async () => {
    await threeSheds();
    renderSheds();
    expect(await screen.findByText('Around Nov 23')).toBeInTheDocument();
    expect(screen.getByText('Sheds every ~33 days')).toBeInTheDocument();
    expect(screen.getByText('In 15 days')).toHaveClass('pill-ok');
    const items = screen.getAllByRole('article');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Oct 21, 2026');
    expect(items[0]).toHaveTextContent('Complete · in blue Oct 14');
    expect(items[2]).toHaveTextContent('Aug 16, 2026');
    expect(within(items[2]!).getByText('Partial', { selector: '.pill' })).toHaveClass('pill-due');
    expect(items[2]).toHaveTextContent('Stuck on the tail tip, soaked 15 min');
  });

  it('shows no prediction before 2 sheds', async () => {
    await logShed({ petId, date: '2026-10-21', quality: 'complete' });
    renderSheds();
    expect(await screen.findByRole('article')).toBeInTheDocument();
    expect(screen.queryByText('Next shed expected')).toBeNull();
    expect(screen.queryByRole('button', { name: /in blue/ })).toBeNull();
  });

  it('marks "in blue", then the logged shed keeps that date and clears the mark', async () => {
    await threeSheds();
    renderSheds();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark "in blue" (eyes cloudy)' }));
    expect(await screen.findByText('In blue since Nov 8')).toBeInTheDocument();
    expect((await getPet(petId))!.inBlueSince).toBe('2026-11-08');

    await userEvent.click(screen.getByRole('button', { name: 'Log shed' }));
    const sheet = screen.getByRole('dialog', { name: 'Log shed' });
    expect(within(sheet).getByLabelText('Went into blue')).toHaveValue('2026-11-08');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save shed' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await listSheds(petId)).at(-1)).toMatchObject({ date: '2026-11-08', inBlueDate: '2026-11-08', quality: 'complete' });
    expect((await getPet(petId))!.inBlueSince).toBeUndefined();
  });

  it('can take the "in blue" mark back', async () => {
    await threeSheds();
    renderSheds();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark "in blue" (eyes cloudy)' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Not in blue' }));
    expect(await screen.findByRole('button', { name: 'Mark "in blue" (eyes cloudy)' })).toBeInTheDocument();
    expect((await getPet(petId))!.inBlueSince).toBeUndefined();
  });

  it('logs a stuck shed with notes and rejects an in-blue date after the shed', async () => {
    renderSheds();
    await userEvent.click(await screen.findByRole('button', { name: 'Log shed' }));
    const sheet = screen.getByRole('dialog', { name: 'Log shed' });
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Stuck' }));
    fireEvent.change(within(sheet).getByLabelText('Went into blue'), { target: { value: '2026-11-09' } });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save shed' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('on or before the shed date');

    fireEvent.change(within(sheet).getByLabelText('Went into blue'), { target: { value: '' } });
    await userEvent.type(within(sheet).getByLabelText('Notes'), 'Eye caps stuck');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save shed' }));
    await vi.waitFor(async () => expect(await listSheds(petId)).toHaveLength(1));
    expect((await listSheds(petId))[0]).toMatchObject({ quality: 'stuck', notes: 'Eye caps stuck', date: '2026-11-08' });
  });

  it('lets a backdated shed through by clearing the pre-filled in-blue date', async () => {
    await threeSheds();
    renderSheds();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark "in blue" (eyes cloudy)' }));
    expect(await screen.findByText('In blue since Nov 8')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Log shed' }));
    const sheet = screen.getByRole('dialog', { name: 'Log shed' });
    fireEvent.change(within(sheet).getByLabelText('Shed date'), { target: { value: '2026-11-01' } });
    expect(within(sheet).getByText(/blue date is after the shed date/)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save shed' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('on or before the shed date');

    await userEvent.click(within(sheet).getByRole('button', { name: 'Clear blue date' }));
    expect(within(sheet).getByLabelText('Went into blue')).toHaveValue('');
    expect(within(sheet).queryByText(/blue date is after the shed date/)).toBeNull();
    expect(within(sheet).queryByRole('button', { name: 'Clear blue date' })).toBeNull();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save shed' }));
    await vi.waitFor(async () => expect(await listSheds(petId)).toHaveLength(4));
    expect((await listSheds(petId)).find((x) => x.date === '2026-11-01')).toMatchObject({ inBlueDate: undefined });
    expect((await getPet(petId))!.inBlueSince).toBe('2026-11-08'); // the older shed leaves the mark alone
  });

  it('a cleared shed date blocks saving without crashing', async () => {
    renderSheds();
    await userEvent.click(await screen.findByRole('button', { name: 'Log shed' }));
    const sheet = screen.getByRole('dialog', { name: 'Log shed' });
    await userEvent.clear(within(sheet).getByLabelText('Shed date'));
    expect(within(sheet).getByRole('button', { name: 'Save shed' })).toBeDisabled();
  });

  it('deletes a shed at once, and Undo brings it back', async () => {
    await threeSheds();
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${petId}/sheds`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Shed deleted' });
    expect(await listSheds(petId)).toHaveLength(2);
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listSheds(petId)).toHaveLength(3));
  });

  it('edits a shed: the sheet opens filled in; an emptied blue day is removed', async () => {
    await threeSheds();
    renderSheds();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit shed' });
    expect(within(sheet).getByLabelText('Shed date')).toHaveValue('2026-10-21');
    expect(within(sheet).getByLabelText('Went into blue')).toHaveValue('2026-10-14');
    expect(within(sheet).getByRole('radio', { name: 'Complete' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Stuck' }));
    fireEvent.change(within(sheet).getByLabelText('Shed date'), { target: { value: '2026-10-22' } });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Clear blue date' }));
    await userEvent.type(within(sheet).getByLabelText('Notes'), 'Retained eye caps');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const sheds = await listSheds(petId);
    expect(sheds).toHaveLength(3);
    expect(sheds.at(-1)).toMatchObject({ date: '2026-10-22', quality: 'stuck', notes: 'Retained eye caps' });
    expect(sheds.at(-1)!.inBlueDate).toBeUndefined();
  });

  it('a blue day after the edited shed date shows the save error', async () => {
    await threeSheds();
    renderSheds();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit shed' });
    fireEvent.change(within(sheet).getByLabelText('Shed date'), { target: { value: '2026-10-10' } });
    expect(within(sheet).getByText(/The blue date is after the shed date/)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('“In blue” must be on or before the shed date');
    expect((await listSheds(petId)).at(-1)!.date).toBe('2026-10-21');
  });

  it('"Delete this entry" in the edit sheet deletes the shed, with Undo', async () => {
    await threeSheds();
    renderAt(`/pets/${petId}/sheds`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Edit shed' })).getByRole('button', { name: 'Delete this entry' }));
    const toast = await screen.findByRole('status', { name: 'Shed deleted' });
    expect(await listSheds(petId)).toHaveLength(2);
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listSheds(petId)).toHaveLength(3));
  });

  it('a starting date opens the log sheet on that day; a later blue mark is not pre-filled', async () => {
    await markInBlue(petId, '2026-11-04');
    const pet = (await getPet(petId))!;
    const onClose = vi.fn();
    render(<LogShedSheet pet={pet} open date="2026-10-30" now={now} onClose={onClose} />);
    const sheet = screen.getByRole('dialog', { name: 'Log shed' });
    expect(within(sheet).getByLabelText('Shed date')).toHaveValue('2026-10-30');
    expect(within(sheet).getByLabelText('Went into blue')).toHaveValue('');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save shed' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await listSheds(petId))[0]).toMatchObject({ date: '2026-10-30', quality: 'complete' });
    expect((await getPet(petId))!.inBlueSince).toBe('2026-11-04'); // a backfilled shed leaves the mark alone
  });

  it('is routed at /pets/:id/sheds', async () => {
    renderAt(`/pets/${petId}/sheds`);
    expect(await screen.findByRole('heading', { name: 'Sheds' })).toBeInTheDocument();
  });
});
