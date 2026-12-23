import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PetProfile from './PetProfile';
import { resetDb } from '../../db/db';
import { createPet, getPet } from '../../db/pets';
import { savePhoto } from '../../db/photos';
import { logFeeding } from '../../db/feedings';
import { logShed } from '../../db/sheds';
import { logPoop } from '../../db/poops';
import { logMeasurement } from '../../db/measurements';
import { logHabitatReading } from '../../db/habitat';
import { completeCareTask, createCareTask } from '../../db/care';
import { createVetVisit } from '../../db/vetVisits';
import { addNote } from '../../db/notes';
import { tempToC } from '../../domain/units';

const now = new Date(2026, 10, 8, 9, 0);
const at = (d: number) => new Date(2026, 10, d, 18, 0).toISOString();

function renderProfile(id: string) {
  return render(
    <MemoryRouter initialEntries={[`/pets/${id}`]}>
      <Routes>
        <Route path="/pets/:id" element={<PetProfile now={now} />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await resetDb();
  // jsdom cannot make URLs for blobs read back from fake-indexeddb.
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:photo');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PetProfile', () => {
  it('shows the pet, next feeding, calendar and details', async () => {
    const p = await createPet({
      name: 'Noodle', species: 'Corn Snake', morph: 'Amel', sex: 'female', origin: 'captive_bred',
      birthDate: '2026-03-03', feedingIntervalDays: 5, usualFoodItem: 'Pinky mouse',
      sire: { name: 'Apollo', morph: 'Amel' }, dam: { name: 'Juniper', morph: 'Anery' },
      acquiredFrom: 'Scales & Tails Reptiles', acquiredDate: '2026-04-12', pricePaid: 65,
      description: 'Calm, great eater.',
    });
    await logFeeding({ petId: p.id, at: at(2), foodItem: 'Pinky mouse', quantity: 1, outcome: 'refused' });
    await logFeeding({ petId: p.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
    renderProfile(p.id);

    expect(await screen.findByRole('heading', { name: 'Noodle' })).toBeInTheDocument();
    expect(screen.getByText('Corn Snake · Amel')).toBeInTheDocument();
    expect(screen.getByText('♀ Female')).toBeInTheDocument();
    expect(screen.getAllByText('8 mo')).toHaveLength(2); // age chip + Age stat
    expect(screen.getByText('Captive bred')).toBeInTheDocument();

    expect(screen.getByText('Today · 6:00 PM')).toBeInTheDocument();
    expect(screen.getByText('Every 5 days · 1 Pinky mouse')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'November 3: ate' })).toHaveClass('is-ate');
    expect(screen.getByRole('button', { name: 'November 2: refused' })).toHaveClass('is-refused');
    expect(screen.getByRole('button', { name: 'November 8: next feeding due, today' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'November 13: planned feeding' })).toHaveClass('is-planned');
    expect(screen.getByText('1 meal · 1 refusal this month')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See all ›' })).toHaveAttribute('href', `/pets/${p.id}/feedings`);
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', `/pets/${p.id}/edit`);

    expect(screen.getByText('Apollo · Amel')).toBeInTheDocument();
    expect(screen.getByText('Juniper · Anery')).toBeInTheDocument();
    expect(screen.getByText('Scales & Tails Reptiles')).toBeInTheDocument();
    expect(screen.getByText('Bought Apr 12, 2026 · $65')).toBeInTheDocument();
    expect(screen.getByText('Calm, great eater.')).toBeInTheDocument();
  });

  it('puts a dot under days with other entries (not feedings)', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
    await logFeeding({ petId: p.id, at: at(2), foodItem: 'Pinky mouse', quantity: 1, outcome: 'refused' });
    await logFeeding({ petId: p.id, at: at(3), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
    await addNote({ petId: p.id, at: at(3), text: 'Struck fast' });
    await logPoop({ petId: p.id, at: new Date(2026, 10, 6, 8, 0).toISOString(), kind: 'normal' });
    await logMeasurement({ petId: p.id, date: '2026-11-07', weightG: 42 });
    renderProfile(p.id);

    const poopDay = await screen.findByRole('button', { name: 'November 6: other entries' });
    expect(poopDay.querySelector('.cal-dot')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'November 7: other entries' })).toBeInTheDocument();
    const fedDay = screen.getByRole('button', { name: 'November 3: ate, other entries' });
    expect(fedDay).toHaveClass('is-ate');
    expect(fedDay.querySelector('.cal-dot')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'November 2: refused' }).querySelector('.cal-dot')).toBeNull();
    expect(screen.getByRole('button', { name: 'November 5' }).querySelector('.cal-dot')).toBeNull();
  });

  it('explains the dot in the legend', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
    renderProfile(p.id);
    expect(await screen.findByText('Other entries')).toBeInTheDocument();
  });

  it('moves between months', async () => {
    const p = await createPet({ name: 'Ziggy', species: 'Leopard Gecko', feedingIntervalDays: 3 });
    renderProfile(p.id);
    await screen.findByText('November 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByText('October 2026')).toBeInTheDocument();
  });

  it('says when a pet does not exist', async () => {
    renderProfile('missing');
    expect(await screen.findByText('Pet not found')).toBeInTheDocument();
  });

  it('the Quick log row opens the Fed, Regurg., Poop and Shed sheets', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
    renderProfile(p.id);
    const pairs: [string, string][] = [
      ['Fed', 'Feed Noodle'],
      ['Regurg.', 'Log regurgitation'],
      ['Poop', 'Log poop'],
      ['Shed', 'Log shed'],
    ];
    for (const [button, dialog] of pairs) {
      await userEvent.click(await screen.findByRole('button', { name: button }));
      expect(screen.getByRole('dialog', { name: dialog })).toBeInTheDocument();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });

  it('shows husbandry tiles with summaries, and the latest length and weight', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
    await logShed({ petId: p.id, date: '2026-10-21', quality: 'complete' });
    await logPoop({ petId: p.id, at: new Date(2026, 10, 6, 8, 0).toISOString(), kind: 'normal' });
    await logMeasurement({ petId: p.id, date: '2026-10-01', weightG: 39 });
    await logMeasurement({ petId: p.id, date: '2026-11-01', weightG: 42, lengthMm: 457.2 });
    await logHabitatReading({ petId: p.id, at: new Date(2026, 10, 8, 8, 15).toISOString(), warmC: tempToC(88, 'F'), humidityPct: 52 });
    const task = await createCareTask({ petId: p.id, name: 'Spot clean', intervalDays: 1 });
    await completeCareTask(task.id, new Date(2026, 10, 7, 9, 0).toISOString());
    await createVetVisit({ petId: p.id, date: '2026-06-14', reason: 'Wellness exam' });
    for (const d of [1, 2, 3]) await addNote({ petId: p.id, at: at(d), text: `Note ${d}` });
    renderProfile(p.id);

    const tiles: [RegExp, string, string][] = [
      [/^Sheds/, 'sheds', 'Last: Oct 21 · complete'],
      [/^Poop/, 'poop', 'Last: Nov 6 · normal'],
      [/^Weight/, 'weight', '42 g · ↑ 3 g'],
      [/^Habitat/, 'habitat', '88°F · 52% RH'],
      [/^Care tasks/, 'care', '1 due today'],
      [/^Vet visits/, 'vet', 'Jun 14 · Wellness exam'],
      [/^Notes/, 'notes', '3 notes'],
    ];
    for (const [name, path, summary] of tiles) {
      const link = await screen.findByRole('link', { name });
      expect(link).toHaveAttribute('href', `/pets/${p.id}/${path}`);
      expect(within(link).getByText(summary)).toBeInTheDocument();
    }
    expect(screen.getByText('18 in')).toBeInTheDocument();
    expect(screen.getByText('42 g')).toBeInTheDocument();
  });
});

const chips = (name: string) => within(screen.getByRole('list', { name })).getAllByRole('listitem').map((li) => li.textContent);
const base = { name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 };

describe('PetProfile genetics and parents', () => {
  it('shows both cards under the calendar', async () => {
    const photoId = await savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 4, height: 3 });
    const p = await createPet({
      ...base,
      genes: [
        { name: 'Motley', level: 'possible_het' },
        { name: 'Sunkissed', level: 'het' },
        { name: 'Hypo', level: 'visual' },
        { name: 'Lavender', level: 'het', percent: 66 },
      ],
      sire: { name: 'Apollo', morph: 'Amel', genes: [{ name: 'Amel', level: 'visual' }] },
      dam: { photoId },
    });
    renderProfile(p.id);

    const genetics = await screen.findByRole('region', { name: 'Genetics' });
    expect(chips('Genes')).toEqual(['Hypo', 'Sunkissed · het', 'Lavender · 66% het', 'Motley · poss het']);
    for (const text of ['Shows (visual)', 'Carries (het)', 'Might carry']) {
      expect(within(genetics).getByText(text)).toBeInTheDocument();
    }
    const parents = screen.getByRole('region', { name: 'Parents' });
    expect(within(parents).getByText('♂ Sire')).toBeInTheDocument();
    expect(within(parents).getByText('Apollo · Amel')).toBeInTheDocument();
    expect(within(parents).getByText('♀ Dam')).toBeInTheDocument();
    expect(chips('Sire genes')).toEqual(['Amel']);
    await vi.waitFor(() => expect(parents.querySelector('img')).not.toBeNull());
    expect(screen.queryByText('Lineage')).not.toBeInTheDocument();

    const calendar = screen.getByText('November 2026').closest('.card')!;
    expect(calendar.nextElementSibling).toBe(genetics);
    expect(genetics.nextElementSibling).toBe(parents);
  });

  it('hides both cards while they have nothing to show', async () => {
    for (const extra of [{}, { genes: [] }, { genes: [], sire: { genes: [] }, dam: { petId: 'gone' } }]) {
      const p = await createPet({ ...base, ...extra });
      const { unmount } = renderProfile(p.id);
      await screen.findByText('November 2026');
      expect(screen.queryByRole('region', { name: 'Genetics' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Parents' })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('shows only the parent that has something', async () => {
    const p = await createPet({ ...base, dam: { genes: [{ name: 'Anery', level: 'visual' }] } });
    renderProfile(p.id);
    const parents = await screen.findByRole('region', { name: 'Parents' });
    expect(within(parents).getByText('♀ Dam')).toBeInTheDocument();
    expect(within(parents).queryByText('♂ Sire')).not.toBeInTheDocument();
    expect(within(parents).getByText('🐍')).toBeInTheDocument();
  });

  it('edits genes from the Genetics card and saves only that field', async () => {
    const p = await createPet({ ...base, genes: [{ name: 'Hypo', level: 'visual' }], sire: { name: 'Apollo' } });
    renderProfile(p.id);
    const user = userEvent.setup();
    const genetics = await screen.findByRole('region', { name: 'Genetics' });
    await user.click(within(genetics).getByRole('button', { name: 'Edit' }));
    const sheet = within(screen.getByRole('dialog', { name: "Noodle's genetics" }));
    expect(sheet.getByText('On Noodle (1)')).toBeInTheDocument();
    await user.type(sheet.getByRole('textbox', { name: 'Gene name' }), 'Zorg');
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(chips('Genes')).toEqual(['Hypo', 'Zorg · het']));
    const saved = (await getPet(p.id))!;
    expect(saved).toEqual({ ...p, genes: [{ name: 'Hypo', level: 'visual' }, { name: 'Zorg', level: 'het' }], updatedAt: saved.updatedAt });
  });

  it('saves [] when every gene is removed, and the card goes', async () => {
    const p = await createPet({ ...base, genes: [{ name: 'Hypo', level: 'visual' }] });
    renderProfile(p.id);
    const user = userEvent.setup();
    await user.click(within(await screen.findByRole('region', { name: 'Genetics' })).getByRole('button', { name: 'Edit' }));
    const sheet = within(screen.getByRole('dialog'));
    await user.click(sheet.getByRole('button', { name: 'Remove Hypo' }));
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(screen.queryByRole('region', { name: 'Genetics' })).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect((await getPet(p.id))!.genes).toStrictEqual([]);
  });
});

