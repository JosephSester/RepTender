import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import PetForm from './PetForm';
import { db, resetDb } from '../../db/db';
import { createPet, getPet, listActivePets } from '../../db/pets';
import { savePhoto } from '../../db/photos';
import { photoFromFile } from '../../lib/image';

// The URL names the photo, so a test can tell which one the form shows.
vi.mock('../../ui/usePhotoUrl', () => ({ usePhotoUrl: (id?: string) => id && `blob:${id}` }));
vi.mock('../../lib/image', () => ({
  photoFromFile: vi.fn(async () => ({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 4, height: 3 })),
}));

function ProfileStub() {
  const { id } = useParams();
  return <div>profile {id}</div>;
}

function renderForm(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<div>home</div>} />
        <Route path="/pets/new" element={<PetForm />} />
        <Route path="/pets/:id" element={<ProfileStub />} />
        <Route path="/pets/:id/edit" element={<PetForm />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await resetDb();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PetForm', () => {
  it('adds a pet and opens its profile', async () => {
    renderForm('/pets/new');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Name'), 'Noodle');
    await user.type(screen.getByLabelText('Species'), 'Corn Snake');
    await user.type(screen.getByLabelText('Morph / breed'), 'Amel');
    await user.selectOptions(screen.getByLabelText('Sex'), 'female');
    await user.clear(screen.getByLabelText('Feed every (days)'));
    await user.type(screen.getByLabelText('Feed every (days)'), '5');
    await screen.findByRole('option', { name: 'Pinky mouse' }); // food list loads from the DB
    await user.selectOptions(screen.getByLabelText('Usual food'), 'Pinky mouse');
    await user.type(screen.getByLabelText('Sire name'), 'Apollo');
    await user.type(screen.getByLabelText('Bought from'), 'Scales & Tails Reptiles');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const text = (await screen.findByText(/^profile /)).textContent!;
    const pet = (await getPet(text.replace('profile ', '')))!;
    expect(pet).toMatchObject({
      name: 'Noodle', species: 'Corn Snake', morph: 'Amel', sex: 'female', feedingIntervalDays: 5,
      usualFoodItem: 'Pinky mouse', usualQuantity: 1, usualFeedTime: '18:00',
      sire: { name: 'Apollo' }, acquiredFrom: 'Scales & Tails Reptiles',
    });
    expect(pet.dam).toBeUndefined();
  });

  it('shows validation errors and saves nothing', async () => {
    renderForm('/pets/new');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Species'), 'Corn Snake');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Name is required');
    expect(await db.pets.count()).toBe(0);
  });

  it('edits a pet and clears emptied fields', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', morph: 'Amel', feedingIntervalDays: 5 });
    renderForm(`/pets/${p.id}/edit`);
    const user = userEvent.setup();
    const morph = await screen.findByLabelText('Morph / breed');
    await screen.findByDisplayValue('Noodle');
    await user.clear(morph);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(`profile ${p.id}`);
    expect((await getPet(p.id))!.morph).toBeUndefined();
  });

  it('keeps a sire link to another pet when the pet is edited', async () => {
    const apollo = await createPet({ name: 'Apollo', species: 'Corn Snake', feedingIntervalDays: 7 });
    const p = await createPet({
      name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5, sire: { name: 'Apollo', petId: apollo.id },
    });
    renderForm(`/pets/${p.id}/edit`);
    await screen.findByDisplayValue('Noodle');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(`profile ${p.id}`);
    expect((await getPet(p.id))!.sire).toMatchObject({ name: 'Apollo', petId: apollo.id });
  });

  it('deletes a pet after confirmation', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderForm(`/pets/${p.id}/edit`);
    await screen.findByDisplayValue('Noodle');
    await userEvent.click(screen.getByRole('button', { name: 'Delete pet' }));
    expect(await screen.findByText('home')).toBeInTheDocument();
    expect(await getPet(p.id)).toBeUndefined();
  });

  it('archives a pet only after confirmation', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderForm(`/pets/${p.id}/edit`);
    await screen.findByDisplayValue('Noodle');
    await userEvent.click(screen.getByRole('button', { name: 'Archive pet' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/Archive Noodle\?.*hidden from My Reptiles/));
    expect((await listActivePets()).map((x) => x.id)).toEqual([p.id]);
    expect(screen.queryByText('home')).not.toBeInTheDocument();

    confirm.mockReturnValue(true);
    await userEvent.click(screen.getByRole('button', { name: 'Archive pet' }));
    expect(await screen.findByText('home')).toBeInTheDocument();
    expect(await listActivePets()).toEqual([]);
    expect(await getPet(p.id)).toBeDefined();
  });

  it('moves focus to the error alert when Save fails', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      renderForm('/pets/new');
      await userEvent.click(await screen.findByRole('button', { name: 'Save pet' }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveFocus();
      expect(scroll).toHaveBeenCalled();
    } finally {
      // @ts-expect-error jsdom has no scrollIntoView: remove the stub so later tests see the real jsdom
      delete Element.prototype.scrollIntoView;
    }
  });

  it('re-focuses the alert when the same error happens twice', async () => {
    renderForm('/pets/new');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Name'), 'Noodle');
    await user.type(screen.getByLabelText('Species'), 'Corn Snake');
    fireEvent.change(screen.getByLabelText('Price paid ($)'), { target: { value: '-5' } });
    await user.click(screen.getByRole('button', { name: 'Save pet' }));
    expect(await screen.findByRole('alert')).toHaveFocus();

    await user.click(screen.getByLabelText('Name'));
    expect(screen.getByLabelText('Name')).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Save pet' }));
    await vi.waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
    expect(screen.getByRole('alert')).toHaveTextContent('Price must be a number');
  });
});

const stored = () => savePhoto({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 4, height: 3 });
const photoIds = async () => (await db.photos.toCollection().primaryKeys()).sort();
const file = () => new File(['x'], 'parent.jpg', { type: 'image/jpeg' });
const sire = () => within(screen.getByRole('group', { name: '♂ Sire (dad)' }));
const dam = () => within(screen.getByRole('group', { name: '♀ Dam (mom)' }));
const sheet = (name: string) => within(screen.getByRole('dialog', { name }));

async function addGene(user: ReturnType<typeof userEvent.setup>, title: string, gene: string) {
  const dialog = sheet(title);
  await user.type(dialog.getByRole('textbox', { name: 'Gene name' }), gene);
  await user.click(dialog.getByRole('button', { name: 'Save' }));
}

/** Opens the edit form with a history entry behind it, so Cancel has somewhere to go. */
function renderEdit(id: string) {
  return render(
    <MemoryRouter initialEntries={['/', `/pets/${id}/edit`]} initialIndex={1}>
      <Routes>
        <Route path="/" element={<div>home</div>} />
        <Route path="/pets/:id" element={<ProfileStub />} />
        <Route path="/pets/:id/edit" element={<PetForm />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function petWithParentPhotos() {
  const [sirePhoto, damPhoto] = [await stored(), await stored()];
  const p = await createPet({
    name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5,
    genes: [{ name: 'Amel', level: 'visual' }],
    sire: { name: 'Apollo', photoId: sirePhoto, genes: [{ name: 'Anery', level: 'het' }] },
    dam: { photoId: damPhoto },
  });
  return { p, sirePhoto, damPhoto };
}

/** Picks a photo, waits until the form shows it, and returns its id. */
async function pick(user: ReturnType<typeof userEvent.setup>, label: string, count: number) {
  const before = new Set(await photoIds());
  const input = screen.getByLabelText(label);
  await user.upload(input, file());
  await vi.waitFor(async () => expect(await db.photos.count()).toBe(count));
  const id = (await photoIds()).find((x) => !before.has(x))!;
  const shownIn = input.closest('[role="group"]') ?? input.closest('label')!;
  await vi.waitFor(() => expect(shownIn.querySelector('img')).toHaveAttribute('src', `blob:${id}`));
  return id;
}

describe('PetForm genetics and parents', () => {
  it('adds a pet with a gene', async () => {
    renderForm('/pets/new');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Name'), 'Noodle');
    await user.type(screen.getByLabelText('Species'), 'Corn Snake');
    const row = within(screen.getByRole('group', { name: 'Genetics' }));
    await user.click(row.getByRole('button', { name: '+ Add gene' }));
    expect(sheet("Noodle's genetics").getByText('On Noodle (0)')).toBeInTheDocument();
    await addGene(user, "Noodle's genetics", 'Zorg');
    expect(row.getByText('Zorg · het')).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Edit genes' })).toBeInTheDocument();
    expect(await db.pets.count()).toBe(0); // the sheet's Save doesn't submit the form

    await user.click(screen.getByRole('button', { name: 'Save pet' }));
    await screen.findByText(/^profile /);
    const [pet] = await listActivePets();
    expect(pet!.genes).toStrictEqual([{ name: 'Zorg', level: 'het' }]);
    expect(pet!.sire).toBeUndefined();
    expect(pet!.dam).toBeUndefined();
  });

  it('names the sheets for a pet without a name and for each parent', async () => {
    renderForm('/pets/new');
    const user = userEvent.setup();
    await screen.findByLabelText('Name');
    const cases: [() => ReturnType<typeof sire>, string, string][] = [
      [() => within(screen.getByRole('group', { name: 'Genetics' })), 'Genetics', 'On this pet (0)'],
      [sire, "Sire's genetics", 'On the sire (0)'],
      [dam, "Dam's genetics", 'On the dam (0)'],
    ];
    for (const [scope, title, owner] of cases) {
      await user.click(scope().getByRole('button', { name: '+ Add gene' }));
      expect(sheet(title).getByText(owner)).toBeInTheDocument();
      expect(screen.getByRole('dialog').closest('form')).toBeNull();
      await user.click(sheet(title).getByRole('button', { name: 'Cancel' }));
    }
  });

  it('edits a sire\'s genes and photo', async () => {
    const { p, sirePhoto, damPhoto } = await petWithParentPhotos();
    renderForm(`/pets/${p.id}/edit`);
    const user = userEvent.setup();
    await screen.findByDisplayValue('Apollo');
    await user.click(sire().getByRole('button', { name: 'Edit genes' }));
    await addGene(user, "Sire's genetics", 'Zorg');
    await pick(user, 'Choose sire photo', 3);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(`profile ${p.id}`);

    const saved = (await getPet(p.id))!;
    expect(saved.sire!.genes).toStrictEqual([{ name: 'Anery', level: 'het' }, { name: 'Zorg', level: 'het' }]);
    expect(saved.sire!.photoId).not.toBe(sirePhoto);
    await vi.waitFor(async () => expect(await photoIds()).toEqual([saved.sire!.photoId!, damPhoto].sort()));
  });

  it('removes a dam photo and its row on Save', async () => {
    const { p, sirePhoto } = await petWithParentPhotos();
    renderForm(`/pets/${p.id}/edit`);
    const user = userEvent.setup();
    await screen.findByDisplayValue('Apollo');
    expect(dam().getByText('Change photo')).toBeInTheDocument();
    await user.click(dam().getByRole('button', { name: 'Remove photo' }));
    expect(dam().getByText('Add photo')).toBeInTheDocument();
    expect(dam().queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument();
    expect(await db.photos.count()).toBe(2); // not before Save
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(`profile ${p.id}`);

    expect((await getPet(p.id))!.dam).toBeUndefined();
    await vi.waitFor(async () => expect(await photoIds()).toEqual([sirePhoto]));
  });

  it('keeps no extra row for a photo picked and then replaced', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
    renderForm(`/pets/${p.id}/edit`);
    const user = userEvent.setup();
    await screen.findByDisplayValue('Noodle');
    await pick(user, 'Choose dam photo', 1);
    await pick(user, 'Choose dam photo', 2);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(`profile ${p.id}`);
    const id = (await getPet(p.id))!.dam!.photoId!;
    await vi.waitFor(async () => expect(await photoIds()).toEqual([id]));
  });

  it('deletes picked photos on Cancel and keeps the saved ones', async () => {
    const { p, sirePhoto, damPhoto } = await petWithParentPhotos();
    renderEdit(p.id);
    const user = userEvent.setup();
    await screen.findByDisplayValue('Apollo');
    await pick(user, 'Choose sire photo', 3);
    await pick(user, 'Choose dam photo', 4);
    await pick(user, 'Choose photo', 5);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByText('home');
    await vi.waitFor(async () => expect(await photoIds()).toEqual([sirePhoto, damPhoto].sort()));
    expect((await getPet(p.id))!.sire!.photoId).toBe(sirePhoto);
  });

  it('keeps no row for a photo that is read only after Cancel', async () => {
    let finish!: () => void;
    vi.mocked(photoFromFile).mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ blob: new Blob(['full']), thumbBlob: new Blob(['thumb']), width: 4, height: 3 });
    }));
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5 });
    renderEdit(p.id);
    const user = userEvent.setup();
    await screen.findByDisplayValue('Noodle');
    await user.upload(screen.getByLabelText('Choose sire photo'), file());
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByText('home');
    const add = vi.spyOn(db.photos, 'add');
    finish();
    await vi.waitFor(() => expect(add).toHaveBeenCalled());
    await vi.waitFor(async () => expect(await db.photos.count()).toBe(0));
  });

  it('keeps the picked parent photo when a save fails and is retried', async () => {
    const { p, damPhoto } = await petWithParentPhotos();
    renderForm(`/pets/${p.id}/edit`);
    const user = userEvent.setup();
    await screen.findByDisplayValue('Apollo');
    const picked = await pick(user, 'Choose sire photo', 3);
    vi.spyOn(db.pets, 'update').mockRejectedValueOnce(new Error('disk full'));
    await user.click(screen.getByRole('button', { name: 'Save pet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
    expect(await db.photos.count()).toBe(3);
    await user.click(screen.getByRole('button', { name: 'Save pet' }));
    await screen.findByText(`profile ${p.id}`);
    expect((await getPet(p.id))!.sire!.photoId).toBe(picked);
    await vi.waitFor(async () => expect(await photoIds()).toEqual([picked, damPhoto].sort()));
  });

  it('removes only the picked photo on Archive', async () => {
    const { p, sirePhoto, damPhoto } = await petWithParentPhotos();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderForm(`/pets/${p.id}/edit`);
    const user = userEvent.setup();
    await screen.findByDisplayValue('Apollo');
    await pick(user, 'Choose sire photo', 3);
    await user.click(screen.getByRole('button', { name: 'Archive pet' }));
    await screen.findByText('home');
    await vi.waitFor(async () => expect(await photoIds()).toEqual([sirePhoto, damPhoto].sort()));
    expect((await getPet(p.id))!.sire!.photoId).toBe(sirePhoto);
  });

  it('keeps genes and photos through an edit that touches nothing', async () => {
    const { p, sirePhoto, damPhoto } = await petWithParentPhotos();
    renderForm(`/pets/${p.id}/edit`);
    await screen.findByDisplayValue('Apollo');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(`profile ${p.id}`);
    const saved = (await getPet(p.id))!;
    expect(saved.genes).toStrictEqual(p.genes);
    expect(saved.sire).toStrictEqual(p.sire);
    expect(saved.dam).toStrictEqual(p.dam);
    expect(await photoIds()).toEqual([sirePhoto, damPhoto].sort());
  });

  it('adds no genes key to a pet that never had one', async () => {
    const p = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5, sire: { name: 'Apollo' } });
    renderForm(`/pets/${p.id}/edit`);
    await screen.findByDisplayValue('Apollo');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(`profile ${p.id}`);
    const saved = (await getPet(p.id))!;
    expect('genes' in saved).toBe(false);
    expect('genes' in saved.sire!).toBe(false);
  });
});
