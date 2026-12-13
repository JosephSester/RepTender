import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import WeightScreen from './WeightScreen';
import LogMeasurementSheet from './LogMeasurementSheet';
import { resetDb } from '../../db/db';
import { createPet, getPet } from '../../db/pets';
import { updateSettings } from '../../db/settings';
import { listMeasurements, logMeasurement } from '../../db/measurements';
import { lengthToMm } from '../../domain/units';
import { renderAt } from '../../test/render';

const now = new Date(2026, 10, 8, 9, 0);
let petId: string;

beforeEach(async () => {
  await resetDb();
  petId = (await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 })).id;
  await logMeasurement({ petId, date: '2026-09-01', weightG: 36 });
  await logMeasurement({ petId, date: '2026-10-01', weightG: 39, lengthMm: 431.8 });
  await logMeasurement({ petId, date: '2026-11-01', weightG: 42, lengthMm: 457.2 });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderWeight() {
  return render(
    <MemoryRouter initialEntries={[`/pets/${petId}/weight`]}>
      <Routes>
        <Route path="/pets/:id/weight" element={<WeightScreen now={now} />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('WeightScreen', () => {
  it('shows the current weight, the 30-day change, the length, the chart and the entries', async () => {
    renderWeight();
    expect(await screen.findByRole('heading', { name: 'Weight & length' })).toBeInTheDocument();
    expect(screen.getByText('42 g')).toBeInTheDocument();
    expect(screen.getByText('Nov 1 · ↑ 3 g in 30 days')).toBeInTheDocument();
    expect(screen.getByText('18 in')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Weight chart, 3 entries' })).toBeInTheDocument();
    const items = screen.getAllByRole('article');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Nov 1, 2026');
    expect(items[0]).toHaveTextContent('42 g · 18 in');
    expect(items[2]).toHaveTextContent('36 g');
  });

  it('switches the chart range', async () => {
    await logMeasurement({ petId, date: '2025-01-15', weightG: 10 });
    renderWeight();
    expect(await screen.findByRole('img', { name: 'Weight chart, 3 entries' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'All' }));
    expect(screen.getByRole('img', { name: 'Weight chart, 4 entries' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(screen.getByRole('img', { name: 'Weight chart, 3 entries' })).toBeInTheDocument();
  });

  it('shows and accepts the units from Settings', async () => {
    await updateSettings({ weightUnit: 'oz' });
    renderWeight();
    expect(await screen.findByText('1.5 oz')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Log weight or length' }));
    const sheet = screen.getByRole('dialog', { name: 'Log weight & length' });
    await userEvent.type(within(sheet).getByLabelText('Weight (oz)'), '1.6');
    await userEvent.type(within(sheet).getByLabelText('Length (in)'), '18.5');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save entry' }));
    await vi.waitFor(async () => expect(await listMeasurements(petId)).toHaveLength(4));
    const latest = (await listMeasurements(petId)).at(-1)!;
    expect(latest.date).toBe('2026-11-08');
    expect(latest.weightG).toBeCloseTo(45.359, 3);
    expect(latest.lengthMm).toBeCloseTo(469.9, 3);
  });

  it('asks for a weight or a length', async () => {
    renderWeight();
    await userEvent.click(await screen.findByRole('button', { name: 'Log weight or length' }));
    const sheet = screen.getByRole('dialog', { name: 'Log weight & length' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save entry' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Enter a weight or a length');
  });

  it('a cleared date blocks saving without crashing', async () => {
    renderWeight();
    await userEvent.click(await screen.findByRole('button', { name: 'Log weight or length' }));
    const sheet = screen.getByRole('dialog', { name: 'Log weight & length' });
    await userEvent.clear(within(sheet).getByLabelText('Date'));
    expect(within(sheet).getByRole('button', { name: 'Save entry' })).toBeDisabled();
  });

  it('deletes an entry at once, and Undo brings it back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderAt(`/pets/${petId}/weight`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete' }));
    const toast = await screen.findByRole('status', { name: 'Weight & length entry deleted' });
    expect(await listMeasurements(petId)).toHaveLength(2);
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listMeasurements(petId)).toHaveLength(3));
  });

  it('edits an entry in oz and in: untouched values keep their exact stored numbers', async () => {
    await updateSettings({ weightUnit: 'oz' });
    renderWeight();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit weight & length' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-11-01');
    expect(within(sheet).getByLabelText('Weight (oz)')).toHaveValue(1.5);
    expect(within(sheet).getByLabelText('Length (in)')).toHaveValue(18);
    fireEvent.change(within(sheet).getByLabelText('Date'), { target: { value: '2026-11-02' } });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const ms = await listMeasurements(petId);
    expect(ms).toHaveLength(3);
    expect(ms.at(-1)).toMatchObject({ date: '2026-11-02', weightG: 42, lengthMm: 457.2 });
  });

  it('a length that does not survive the display round trip is kept exactly when untouched', async () => {
    // 450 mm shows as 17.7 in, and 17.7 in is 449.58 mm: re-converting the shown text would change the stored number.
    await logMeasurement({ petId, date: '2026-11-05', weightG: 40, lengthMm: 450 });
    expect(lengthToMm(17.7, 'in')).not.toBe(450);
    renderWeight();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit weight & length' });
    expect(within(sheet).getByLabelText('Length (in)')).toHaveValue(17.7);
    fireEvent.change(within(sheet).getByLabelText('Date'), { target: { value: '2026-11-06' } });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await listMeasurements(petId)).at(-1)).toMatchObject({ date: '2026-11-06', weightG: 40, lengthMm: 450 });
  });

  it('a changed value is converted from what was typed; an emptied one is removed', async () => {
    await updateSettings({ weightUnit: 'oz' });
    renderWeight();
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit weight & length' });
    await userEvent.clear(within(sheet).getByLabelText('Weight (oz)'));
    await userEvent.type(within(sheet).getByLabelText('Weight (oz)'), '1.6');
    await userEvent.clear(within(sheet).getByLabelText('Length (in)'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const edited = (await listMeasurements(petId)).at(-1)!;
    expect(edited.weightG).toBeCloseTo(45.359, 3);
    expect(edited.lengthMm).toBeUndefined();
  });

  it('keeps at least one value when editing', async () => {
    renderWeight();
    const [, , oldest] = await screen.findAllByRole('article'); // 36 g, no length
    await userEvent.click(within(oldest!).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit weight & length' });
    await userEvent.clear(within(sheet).getByLabelText('Weight (g)'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Enter a weight or a length');
    expect((await listMeasurements(petId))[0]!.weightG).toBe(36);
  });

  it('"Delete this entry" in the edit sheet deletes it, with Undo', async () => {
    renderAt(`/pets/${petId}/weight`);
    const [first] = await screen.findAllByRole('article');
    await userEvent.click(within(first!).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit weight & length' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete this entry' }));
    const toast = await screen.findByRole('status', { name: 'Weight & length entry deleted' });
    expect(await listMeasurements(petId)).toHaveLength(2);
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await vi.waitFor(async () => expect(await listMeasurements(petId)).toHaveLength(3));
  });

  it('a starting date opens the log sheet on that day', async () => {
    const pet = (await getPet(petId))!;
    const onClose = vi.fn();
    render(<LogMeasurementSheet pet={pet} open date="2026-10-15" now={now} onClose={onClose} />);
    const sheet = await screen.findByRole('dialog', { name: 'Log weight & length' });
    expect(within(sheet).getByLabelText('Date')).toHaveValue('2026-10-15');
    await userEvent.type(within(sheet).getByLabelText('Weight (g)'), '40');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save entry' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await listMeasurements(petId)).toContainEqual(expect.objectContaining({ date: '2026-10-15', weightG: 40 }));
  });

  it('is routed at /pets/:id/weight', async () => {
    renderAt(`/pets/${petId}/weight`);
    expect(await screen.findByRole('heading', { name: 'Weight & length' })).toBeInTheDocument();
  });
});
