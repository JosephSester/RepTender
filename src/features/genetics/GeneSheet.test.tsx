import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import GeneSheet from './GeneSheet';
import { GeneChips, GeneLegend } from './GeneChips';
import { resetDb } from '../../db/db';
import { createPet } from '../../db/pets';
import { ValidationError } from '../../db/ids';
import type { Gene } from '../../domain/types';

beforeEach(async () => {
  await resetDb();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function setup(props: Partial<ComponentProps<typeof GeneSheet>> = {}) {
  const onSave = vi.fn<(genes: Gene[]) => void | Promise<void>>();
  const onClose = vi.fn();
  const user = userEvent.setup();
  const utils = render(
    <GeneSheet open title="Noodle's genetics" owner="Noodle" species="Corn Snake" onSave={onSave} onClose={onClose} {...props} />,
  );
  return { user, onSave, onClose, ...utils };
}

const nameField = () => screen.getByRole('textbox', { name: 'Gene name' });
const save = () => screen.getByRole('button', { name: 'Save' });
const cancel = () => screen.getByRole('button', { name: 'Cancel' });
const level = (name: string) => screen.getByRole('radio', { name });
const lavender: Gene = { name: 'Lavender', level: 'het', percent: 66 };

describe('GeneSheet', () => {
  it('renders nothing while closed and starts fresh when opened again', async () => {
    const props = { title: 'Genetics', owner: 'this pet', species: 'Corn Snake', onSave: vi.fn(), onClose: vi.fn() };
    const user = userEvent.setup();
    const { rerender } = render(<GeneSheet open {...props} />);
    await user.type(nameField(), 'Zorg');
    rerender(<GeneSheet open={false} {...props} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(<GeneSheet open {...props} />);
    expect(nameField()).toHaveValue('');
  });

  it('starts at Het with no name, and cannot add yet', () => {
    setup();
    expect(screen.getByRole('dialog', { name: "Noodle's genetics" })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Does it show the gene, or carry it?' })).toBeInTheDocument();
    expect(level('Het')).toBeChecked();
    expect(screen.queryByRole('radio', { name: '66%' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add gene' })).toBeDisabled();
    expect(screen.getByText('On Noodle (0)')).toBeInTheDocument();
    expect(screen.getByText('Tap a gene to change it, ✕ to remove it. No limit on how many.')).toBeInTheDocument();
    expect(nameField()).toHaveAttribute('maxlength', '40');
    expect(nameField()).toHaveAttribute('autocapitalize', 'words');
    expect(nameField()).toHaveAttribute('autocomplete', 'off');
  });

  it('adds a suggested gene at 66% het and saves it', async () => {
    const { user, onSave, onClose } = setup();
    await user.type(nameField(), 'Lav');
    await user.click(screen.getByRole('button', { name: 'Lavender' }));
    await user.click(level('% het'));
    expect(level('66%')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Add Lavender · 66% het' }));
    expect(screen.getByText('On Noodle (1)')).toBeInTheDocument();
    expect(nameField()).toHaveValue('');
    expect(nameField()).toHaveFocus();
    expect(level('% het')).toBeChecked();
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([lavender]);
    expect(onClose).toHaveBeenCalled();
  });

  it('takes a name that is not on any list', async () => {
    const { user, onSave } = setup();
    await user.type(nameField(), 'Zorg');
    await user.click(screen.getByRole('button', { name: 'Use "Zorg"' }));
    expect(screen.queryByRole('button', { name: 'Use "Zorg"' })).not.toBeInTheDocument();
    await user.click(level('Visual'));
    await user.click(screen.getByRole('button', { name: 'Add Zorg' }));
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'Zorg', level: 'visual' }]);
  });

  it('suggests genes already used on this phone', async () => {
    await createPet({
      name: 'Rex', species: 'Gecko', feedingIntervalDays: 5, genes: [{ name: 'Zorg', level: 'het' }],
    });
    const { user } = setup();
    await user.type(nameField(), 'zo');
    expect(await screen.findByRole('button', { name: 'Zorg' })).toBeInTheDocument();
  });

  it('takes another percent', async () => {
    const { user, onSave } = setup();
    await user.type(nameField(), 'Motley');
    await user.click(level('% het'));
    await user.click(level('Other %'));
    await user.type(screen.getByRole('textbox', { name: 'Other percent' }), '25');
    await user.click(screen.getByRole('button', { name: 'Add Motley · 25% het' }));
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'Motley', level: 'het', percent: 25 }]);
  });

  it('adds on Enter without submitting an outer form', async () => {
    const onSubmit = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    const onSave = vi.fn();
    const user = userEvent.setup();
    render(
      <form onSubmit={onSubmit}>
        <GeneSheet open title="Genetics" owner="this pet" species="Corn Snake" onSave={onSave} onClose={() => {}} />
        <button type="submit">Outer</button>
      </form>,
    );
    await user.type(nameField(), 'lavender{Enter}');
    expect(screen.getByText('On this pet (1)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change Lavender · het' })).toBeInTheDocument();
    await user.click(level('% het'));
    await user.click(level('Other %'));
    await user.type(screen.getByRole('textbox', { name: 'Other percent' }), '{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves a name that was typed but not added', async () => {
    const { user, onSave } = setup({ genes: [{ name: 'Hypo', level: 'visual' }] });
    await user.type(nameField(), 'lavender');
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'Hypo', level: 'visual' }, { name: 'Lavender', level: 'het' }]);
  });

  it('refuses a bad percent, when adding and when saving', async () => {
    const { user, onSave, onClose } = setup();
    await user.type(nameField(), 'Lavender');
    await user.click(level('% het'));
    await user.click(level('Other %'));
    await user.type(screen.getByRole('textbox', { name: 'Other percent' }), '100');
    await user.click(save());
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number from 1 to 99.');
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Add Lavender/ }));
    expect(screen.getByText('On Noodle (0)')).toBeInTheDocument();
    await user.click(level('66%'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('loads a tapped gene into the editor and changes it in place', async () => {
    const { user, onSave } = setup({ genes: [lavender, { name: 'Hypo', level: 'visual' }] });
    await user.click(screen.getByRole('button', { name: 'Change Lavender · 66% het' }));
    expect(nameField()).toHaveValue('Lavender');
    expect(level('% het')).toBeChecked();
    expect(level('66%')).toBeChecked();
    await user.click(level('Het'));
    await user.click(screen.getByRole('button', { name: 'Change to Lavender · het' }));
    expect(screen.getByText('On Noodle (2)')).toBeInTheDocument();
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'Lavender', level: 'het' }, { name: 'Hypo', level: 'visual' }]);
  });

  it('shows a tapped gene with an unusual percent under "Other %"', async () => {
    const { user } = setup({ genes: [{ name: 'Motley', level: 'het', percent: 25 }] });
    await user.click(screen.getByRole('button', { name: 'Change Motley · 25% het' }));
    expect(level('Other %')).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Other percent' })).toHaveValue('25');
  });

  it('forgets the tapped gene when the name is cleared, so the next name is a new gene', async () => {
    const { user } = setup({ genes: [lavender] });
    await user.click(screen.getByRole('button', { name: 'Change Lavender · 66% het' }));
    await user.clear(nameField());
    await user.type(nameField(), 'Stripe{Enter}');
    expect(screen.getByText('On Noodle (2)')).toBeInTheDocument();
  });

  it('lists visual genes first and removes with ✕', async () => {
    const { user, onSave } = setup({ genes: [lavender, { name: 'Hypo', level: 'visual' }] });
    const list = screen.getByRole('list', { name: 'Genes on Noodle' });
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Hypo');
    await user.click(screen.getByRole('button', { name: 'Remove Lavender' }));
    await user.click(screen.getByRole('button', { name: 'Remove Hypo' }));
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([]);
  });

  it('changes a gene that is added again', async () => {
    const { user, onSave } = setup({ genes: [lavender] });
    await user.type(nameField(), 'LAVENDER');
    await user.click(level('Visual'));
    await user.click(screen.getByRole('button', { name: /^Add / }));
    expect(screen.getByText('On Noodle (1)')).toBeInTheDocument();
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'Lavender', level: 'visual' }]);
  });

  it('asks before discarding changes, and stays when refused', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { user, onClose } = setup({ genes: [lavender] });
    await user.click(screen.getByRole('button', { name: 'Remove Lavender' }));
    await user.click(cancel());
    expect(confirm).toHaveBeenCalledWith('Discard your gene changes?');
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await user.click(cancel());
    expect(onClose).toHaveBeenCalled();
  });

  it('asks when a name was typed but not added', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { user, onClose } = setup();
    await user.type(nameField(), 'Zorg');
    await user.click(cancel());
    expect(confirm).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes without asking when nothing changed, even after tapping a gene', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { user, onClose } = setup({ genes: [lavender] });
    await user.click(screen.getByRole('button', { name: 'Change Lavender · 66% het' }));
    await user.click(cancel());
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('does not turn unknown genes into an empty list when Save changes nothing', async () => {
    const { user, onSave, onClose } = setup();
    await user.click(save());
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the error and stays open when saving fails', async () => {
    const onSave = vi.fn().mockRejectedValue(new ValidationError('Nope'));
    const { user, onClose } = setup({ onSave });
    await user.type(nameField(), 'Zorg');
    await user.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent('Nope');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(save()).toBeEnabled();
  });

  it('has no limit on the number of genes', async () => {
    const genes: Gene[] = Array.from({ length: 30 }, (_, i) => ({ name: `Gene ${i}`, level: 'het' }));
    const { user, onSave } = setup({ genes });
    await user.type(nameField(), 'One more{Enter}');
    expect(screen.getByText('On Noodle (31)')).toBeInTheDocument();
    await user.click(save());
    expect(onSave.mock.calls[0][0]).toHaveLength(31);
  });
});

describe('GeneChips and GeneLegend', () => {
  it('lists chips visual first, classed by level', () => {
    render(
      <GeneChips
        label="Noodle's genes"
        genes={[{ name: 'Motley', level: 'possible_het' }, lavender, { name: 'Hypo', level: 'visual' }]}
      />,
    );
    const items = within(screen.getByRole('list', { name: "Noodle's genes" })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Hypo', 'Lavender · 66% het', 'Motley · poss het']);
    expect(items.map((li) => li.className)).toEqual(['gene gene-visual', 'gene gene-het', 'gene gene-possible']);
  });

  it('explains the three colours', () => {
    render(<GeneLegend />);
    for (const text of ['Shows (visual)', 'Carries (het)', 'Might carry']) expect(screen.getByText(text)).toBeInTheDocument();
  });
});
