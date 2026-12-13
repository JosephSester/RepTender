import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DaySheet from './DaySheet';
import PetProfile from '../pets/PetProfile';
import UndoToast from '../undo/UndoToast';
import { db, resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { listPoops, logPoop } from '../../db/poops';
import { logShed } from '../../db/sheds';
import { listMeasurements, logMeasurement } from '../../db/measurements';
import { logHabitatReading } from '../../db/habitat';
import { addNote } from '../../db/notes';
import { createVetVisit } from '../../db/vetVisits';
import { tempToC } from '../../domain/units';
import type { Pet } from '../../domain/types';

const now = new Date(2026, 10, 8, 9, 0);
const t = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
let pet: Pet;

beforeEach(async () => {
  await resetDb();
  pet = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5, usualFoodItem: 'Pinky mouse' });
  const petId = pet.id;
  await logFeeding({
    petId, at: t(6, 18), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate',
    regurgitated: { foundAt: t(7, 7), pushBackDays: null },
  });
  await logPoop({ petId, at: t(6, 8), kind: 'runny', notes: 'Mucus' });
  await logHabitatReading({ petId, at: t(6, 20, 15), warmC: tempToC(88, 'F'), humidityPct: 52 });
  await addNote({ petId, at: t(6, 12), text: 'Hid all day' });
  await logShed({ petId, date: '2026-11-06', quality: 'complete' });
  await logMeasurement({ petId, date: '2026-11-06', weightG: 42 });
  await createVetVisit({ petId, date: '2026-11-06', reason: 'Wellness exam', clinic: 'Exotic Animal Clinic' });
});

function renderProfile() {
  return render(
    <MemoryRouter initialEntries={[`/pets/${pet.id}`]}>
      <Routes>
        <Route path="/pets/:id" element={<PetProfile now={now} />} />
      </Routes>
      <UndoToast />
    </MemoryRouter>,
  );
}

async function openDay(day: RegExp, title: string) {
  await userEvent.click(await screen.findByRole('button', { name: day }));
  return screen.findByRole('dialog', { name: title });
}

describe('Day sheet (spec Part 1 §1.3)', () => {
  it('tapping a day lists everything logged that day, newest first', async () => {
    renderProfile();
    const sheet = await openDay(/^November 6: regurgitated, other entries$/, 'Fri, Nov 6');
    const rows = await within(sheet).findAllByRole('article');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Habitat reading', '1 Pinky mouse', 'Note', 'Poop', 'Shed', 'Weight & length', 'Vet visit',
    ]);
    expect(rows[0]).toHaveTextContent('8:15 PM · Warm 88°F · 52% RH');
    expect(rows[1]).toHaveTextContent('6:00 PM · Regurgitated');
    expect(rows[2]).toHaveTextContent('12:00 PM · Hid all day');
    expect(rows[3]).toHaveTextContent('8:00 AM · Runny · Mucus');
    expect(rows[5]).toHaveTextContent('42 g');
    expect(rows[6]).toHaveTextContent('Wellness exam · Exotic Animal Clinic');
    for (const row of rows) {
      expect(within(row).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
      expect(within(row).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    }
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('an empty day says so and offers the Add buttons', async () => {
    renderProfile();
    const sheet = await openDay(/^November 5$/, 'Thu, Nov 5');
    expect(within(sheet).getByText('Nothing logged on this day.')).toBeInTheDocument();
    expect(within(sheet).getByText('Add to this day')).toBeInTheDocument();
    for (const name of ['Feeding', 'Poop', 'Shed', 'Weight']) {
      expect(within(sheet).getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('hides "Add to this day" for a day after today, and shows it for today', async () => {
    const { rerender } = render(<DaySheet pet={pet} dayKey="2026-11-09" now={now} onClose={() => {}} />);
    expect(await screen.findByRole('dialog', { name: 'Mon, Nov 9' })).toBeInTheDocument();
    expect(screen.getByText('Nothing logged on this day.')).toBeInTheDocument();
    expect(screen.queryByText('Add to this day')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Feeding' })).not.toBeInTheDocument();

    rerender(<DaySheet pet={pet} dayKey="2026-11-08" now={now} onClose={() => {}} />);
    expect(await screen.findByRole('dialog', { name: 'Sun, Nov 8' })).toBeInTheDocument();
    expect(screen.getByText('Add to this day')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Feeding' })).toBeInTheDocument();
  });

  it('Edit opens the matching sheet, and saving returns to the day', async () => {
    renderProfile();
    let sheet = await openDay(/^November 6/, 'Fri, Nov 6');
    await userEvent.click(within(within(sheet).getByRole('article', { name: 'Poop' })).getByRole('button', { name: 'Edit' }));
    const edit = screen.getByRole('dialog', { name: 'Edit poop' });
    await userEvent.click(within(edit).getByRole('radio', { name: 'Normal' }));
    await userEvent.click(within(edit).getByRole('button', { name: 'Save changes' }));
    sheet = await screen.findByRole('dialog', { name: 'Fri, Nov 6' });
    await vi.waitFor(() => expect(within(sheet).getByRole('article', { name: 'Poop' })).toHaveTextContent('8:00 AM · Normal · Mucus'));
    expect((await listPoops(pet.id))[0]!.kind).toBe('normal');

    await userEvent.click(within(within(sheet).getByRole('article', { name: '1 Pinky mouse' })).getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit feeding' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('dialog', { name: 'Fri, Nov 6' })).toBeInTheDocument();

    await userEvent.click(within(await screen.findByRole('article', { name: 'Weight & length' })).getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('dialog', { name: 'Edit weight & length' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('article', { name: 'Vet visit' })).getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit vet visit' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('article', { name: 'Note' })).getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('article', { name: 'Habitat reading' })).getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('dialog', { name: 'Edit habitat reading' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('article', { name: 'Shed' })).getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit shed' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('dialog', { name: 'Fri, Nov 6' })).toBeInTheDocument();
  });

  it('Delete removes a feeding at once; Undo brings back the meal and its regurgitation', async () => {
    renderProfile();
    const sheet = await openDay(/^November 6/, 'Fri, Nov 6');
    await userEvent.click(within(within(sheet).getByRole('article', { name: '1 Pinky mouse' })).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Feeding deleted' });
    await vi.waitFor(() => expect(within(sheet).queryByRole('article', { name: '1 Pinky mouse' })).toBeNull());
    expect(await db.regurgitations.count()).toBe(0);
    expect(screen.getByRole('dialog', { name: 'Fri, Nov 6' })).toBeInTheDocument(); // the sheet stays open
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(await within(sheet).findByRole('article', { name: '1 Pinky mouse' })).toHaveTextContent('Regurgitated');
    expect(await db.regurgitations.count()).toBe(1);
  });

  it('"Add to this day" opens each log sheet on that day', async () => {
    renderProfile();
    let sheet = await openDay(/^November 5$/, 'Thu, Nov 5');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Poop' }));
    const poop = screen.getByRole('dialog', { name: 'Log poop' });
    expect(within(poop).getByLabelText('Date')).toHaveValue('2026-11-05');
    await userEvent.click(within(poop).getByRole('button', { name: 'Save poop' }));
    sheet = await screen.findByRole('dialog', { name: 'Thu, Nov 5' });
    expect(await within(sheet).findByRole('article', { name: 'Poop' })).toHaveTextContent('9:00 AM · Normal');

    await userEvent.click(within(sheet).getByRole('button', { name: 'Feeding' }));
    const feed = screen.getByRole('dialog', { name: 'Feed Noodle' });
    expect(within(feed).getByLabelText('Date')).toHaveValue('2026-11-05');
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Thu, Nov 5' })).getByRole('button', { name: 'Shed' }));
    expect(within(screen.getByRole('dialog', { name: 'Log shed' })).getByLabelText('Shed date')).toHaveValue('2026-11-05');
    await userEvent.keyboard('{Escape}');

    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Thu, Nov 5' })).getByRole('button', { name: 'Weight' }));
    const weight = await screen.findByRole('dialog', { name: 'Log weight & length' });
    expect(within(weight).getByLabelText('Date')).toHaveValue('2026-11-05');
    fireEvent.change(within(weight).getByLabelText('Weight (g)'), { target: { value: '41' } });
    await userEvent.click(within(weight).getByRole('button', { name: 'Save entry' }));
    expect(await screen.findByRole('article', { name: 'Weight & length' })).toHaveTextContent('41 g');
    expect(await listMeasurements(pet.id)).toContainEqual(expect.objectContaining({ date: '2026-11-05', weightG: 41 }));
  });
});
