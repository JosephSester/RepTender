import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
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

describe('GeneSheet: nothing typed or changed is lost', () => {
  const hypo: Gene = { name: 'Hypo', level: 'visual' };
  const chip = (label: string) => screen.getByRole('button', { name: `Change ${label}` });
  const removeChip = (name: string) => screen.getByRole('button', { name: `Remove ${name}` });

  it('adds a typed name before loading a tapped gene', async () => {
    const { user, onSave } = setup({ genes: [hypo] });
    await user.type(nameField(), 'Zorg');
    await user.click(chip('Hypo'));
    expect(screen.getByText('On Noodle (2)')).toBeInTheDocument();
    expect(nameField()).toHaveValue('Hypo');
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([hypo, { name: 'Zorg', level: 'het' }]);
  });

  it('keeps a change to one gene when another is tapped', async () => {
    const { user, onSave } = setup({ genes: [lavender, hypo] });
    await user.click(chip('Lavender · 66% het'));
    await user.click(level('Visual'));
    await user.click(chip('Hypo'));
    expect(chip('Lavender')).toBeInTheDocument();
    expect(nameField()).toHaveValue('Hypo');
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'Lavender', level: 'visual' }, hypo]);
  });

  it('stays put on a tapped gene while the percent is bad', async () => {
    const { user } = setup({ genes: [hypo] });
    await user.type(nameField(), 'Zorg');
    await user.click(level('% het'));
    await user.click(level('Other %'));
    await user.click(chip('Hypo'));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number from 1 to 99.');
    expect(nameField()).toHaveValue('Zorg');
    expect(screen.getByText('On Noodle (1)')).toBeInTheDocument();
  });

  it('empties the editor when the gene being edited is removed, for good', async () => {
    const { user, onSave } = setup({ genes: [lavender, hypo] });
    await user.click(chip('Lavender · 66% het'));
    await user.click(level('Visual'));
    await user.click(removeChip('Lavender'));
    expect(nameField()).toHaveValue('');
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([hypo]);
  });

  it('leaves the editor alone when another gene is removed', async () => {
    const { user, onSave } = setup({ genes: [lavender, hypo] });
    await user.click(chip('Lavender · 66% het'));
    await user.click(level('Visual'));
    await user.click(removeChip('Hypo'));
    expect(nameField()).toHaveValue('Lavender');
    expect(level('Visual')).toBeChecked();
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'Lavender', level: 'visual' }]);
  });

  it('says "Replace" for a rename, and renames in place', async () => {
    const { user, onSave } = setup({ genes: [lavender, hypo] });
    await user.click(chip('Lavender · 66% het'));
    await user.type(nameField(), '{Control>}a{/Control}Zorg');
    await user.click(level('Het'));
    await user.click(screen.getByRole('button', { name: 'Replace Lavender with Zorg · het' }));
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'Zorg', level: 'het' }, hypo]);
  });

  it('leaves one entry when renaming onto a name already on the list', async () => {
    const { user, onSave } = setup({ genes: [lavender, hypo] });
    await user.click(chip('Lavender · 66% het'));
    await user.type(nameField(), '{Control>}a{/Control}hypo');
    await user.click(screen.getByRole('button', { name: 'Replace Lavender with Hypo · 66% het' }));
    expect(screen.getByText('On Noodle (1)')).toBeInTheDocument();
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'Hypo', level: 'het', percent: 66 }]);
  });

  it("keeps the user's own capitals on the gene being edited", async () => {
    const { user, onSave } = setup({ genes: [hypo] });
    await user.click(chip('Hypo'));
    await user.type(nameField(), '{Control>}a{/Control}HYPO');
    await user.click(screen.getByRole('button', { name: 'Change to HYPO' }));
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([{ name: 'HYPO', level: 'visual' }]);
  });

  it('never recases or changes a gene just because it was tapped', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { user, onSave, onClose } = setup({
      genes: [{ name: 'lavender', level: 'het' }, { name: 'hypo', level: 'visual' }],
    });
    await user.click(chip('lavender · het'));
    expect(screen.getByRole('button', { name: 'Change to lavender · het' })).toBeInTheDocument();
    await user.click(chip('hypo'));
    await user.click(cancel());
    expect(confirm).not.toHaveBeenCalled();
    await user.click(save());
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not promise "het" while the percent is missing or wrong', async () => {
    const { user } = setup();
    await user.type(nameField(), 'Lavender');
    await user.click(level('% het'));
    await user.click(level('Other %'));
    await user.click(screen.getByRole('button', { name: 'Add Lavender' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number from 1 to 99.');
    await user.type(screen.getByRole('textbox', { name: 'Other percent' }), '0');
    expect(screen.getByRole('button', { name: 'Add Lavender' })).toBeEnabled();
    expect(screen.getByText('On Noodle (0)')).toBeInTheDocument();
  });

  it('keeps focus in the editor after a suggestion and after "Use"', async () => {
    const { user } = setup();
    await user.type(nameField(), 'Lav');
    await user.click(screen.getByRole('button', { name: 'Lavender' }));
    expect(level('Het')).toHaveFocus();
    await user.clear(nameField());
    await user.type(nameField(), 'Zorg');
    await user.click(screen.getByRole('button', { name: 'Use "Zorg"' }));
    expect(level('Het')).toHaveFocus();
  });

  it('moves focus to a neighbouring gene after ✕, or to the name field', async () => {
    const { user } = setup({ genes: [hypo, lavender] });
    await user.click(removeChip('Hypo'));
    expect(chip('Lavender · 66% het')).toHaveFocus();
    await user.click(removeChip('Lavender'));
    expect(nameField()).toHaveFocus();
  });

  it('announces the count', () => {
    setup();
    expect(screen.getByText('On Noodle (0)')).toHaveAttribute('aria-live', 'polite');
  });

  it('marks the gene being edited and scrolls to the editor', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      const { user } = setup({ genes: [lavender, hypo] });
      await user.click(chip('Hypo'));
      expect(chip('Hypo')).toHaveAttribute('aria-current', 'true');
      expect(chip('Lavender · 66% het')).not.toHaveAttribute('aria-current');
      expect(scroll).toHaveBeenCalled();
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('cannot be closed while saving', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    let finish!: () => void;
    const onSave = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { user, onClose, container } = setup({ onSave });
    await user.type(nameField(), 'Zorg');
    await user.click(save());
    await user.click(cancel());
    await user.keyboard('{Escape}');
    await user.click(container.querySelector('.sheet-backdrop')!);
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(onClose).toHaveBeenCalledTimes(1);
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
