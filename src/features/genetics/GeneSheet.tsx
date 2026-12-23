import { useRef, useState, type KeyboardEvent, type MouseEvent, type Ref } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  canonicalName, cleanGeneName, geneLabel, MAX_GENE_NAME, parsePercent, removeGene, sortGenes, suggestGenes, upsertGene,
} from '../../domain/genetics';
import type { Gene } from '../../domain/types';
import { listUsedGenes } from '../../db/genes';
import { saveErrorText } from '../../db/ids';
import { Sheet } from '../../ui/Sheet';
import { GENE_CLASS } from './GeneChips';
import './genetics.css';

interface Props {
  open: boolean;
  title: string;
  /** Whose genes these are, as in "On Noodle (9)". */
  owner: string;
  genes?: readonly Gene[];
  species: string;
  onSave: (genes: Gene[]) => void | Promise<void>;
  onClose: () => void;
}

export default function GeneSheet(props: Props) {
  if (!props.open) return null;
  return <GeneForm {...props} />;
}

type Choice = 'visual' | 'het' | 'percent' | 'possible_het';
type PercentChoice = '50' | '66' | 'other';

const CHOICES: [Choice, string][] = [
  ['visual', 'Visual'],
  ['het', 'Het'],
  ['percent', '% het'],
  ['possible_het', 'Possible het'],
];
const PERCENTS: [PercentChoice, string][] = [
  ['50', '50%'],
  ['66', '66%'],
  ['other', 'Other %'],
];
const BAD_PERCENT = 'Enter a whole number from 1 to 99.';

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const signature = (genes: readonly Gene[]) => JSON.stringify(genes.map((g) => [g.name, g.level, g.percent ?? 0]));

function Choices<T extends string>({ ref, label, className, options, value, onChange }: {
  ref?: Ref<HTMLDivElement>;
  label: string;
  className: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div ref={ref} className={className} role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === value}
          className={v === value ? 'chip on' : 'chip'}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

// No <form> in here: the pet form opens this sheet, and Enter must never submit anything around it.
function GeneForm({ title, owner, genes, species, onSave, onClose }: Props) {
  const [initial] = useState<Gene[]>(() => [...(genes ?? [])]);
  const [list, setList] = useState(initial);
  const [name, setName] = useState('');
  const [choice, setChoice] = useState<Choice>('het');
  const [percentChoice, setPercentChoice] = useState<PercentChoice>('66');
  const [otherPercent, setOtherPercent] = useState('');
  /** The gene tapped to change. */
  const [editing, setEditing] = useState<string>();
  /** A name taken from a suggestion or a chip: no more suggestions for it. */
  const [picked, setPicked] = useState<string>();
  const [percentError, setPercentError] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const percentInput = useRef<HTMLInputElement>(null);
  const levels = useRef<HTMLDivElement>(null);
  const used = useLiveQuery(listUsedGenes, []) ?? [];

  const typed = cleanGeneName(name);
  const percent =
    choice !== 'percent' ? undefined : parsePercent(percentChoice === 'other' ? otherPercent : percentChoice);
  const badPercent = choice === 'percent' && percent === undefined;
  const edited = list.find((g) => g.name === editing);
  const renaming = editing !== undefined && typed !== '' && !sameName(typed, editing);
  const pending: Gene = {
    // The edited gene's own name is spelled as typed: recapitalising it is the user's choice.
    name: editing !== undefined && !renaming ? typed : canonicalName(species, typed, used),
    level: choice === 'percent' ? 'het' : choice,
    ...(percent !== undefined && { percent }),
  };
  /** A tapped gene that is still as it was: there is nothing to commit, so it is left exactly as stored. */
  const untouched =
    edited !== undefined && !badPercent && name === edited.name && pending.level === edited.level &&
    (edited.level !== 'het' || pending.percent === edited.percent);
  /** The list as it would be with the editor's gene committed. */
  const withTyped = typed && !untouched ? upsertGene(list, pending, editing) : list;
  const label = geneLabel(pending);
  // With a missing percent the label would claim a plain "het".
  const promised = badPercent ? pending.name : label;
  const addText = !typed
    ? 'Add gene'
    : renaming ? `Replace ${editing} with ${promised}` : `${editing ? 'Change to' : 'Add'} ${promised}`;

  const suggestions =
    name === picked ? [] : suggestGenes({ species, query: name, used, taken: list.map((g) => g.name) });
  const offerTyped =
    typed !== '' && name !== picked && !suggestions.some((s) => s.toLowerCase() === typed.toLowerCase());

  function refusePercent() {
    setPercentError(true);
    percentInput.current?.focus();
  }

  function changeName(value: string) {
    setName(value);
    // An emptied field lets go of the tapped gene, so the next name typed is a new one.
    if (!value.trim()) setEditing(undefined);
  }

  function resetName() {
    setName('');
    setEditing(undefined);
    setPicked(undefined);
    setPercentError(false);
  }

  function pick(value: string) {
    setName(value);
    setPicked(value);
  }

  /** The tapped suggestion goes away: keep focus in the editor, without opening the keyboard again. */
  function pickSuggestion(value: string) {
    pick(value);
    levels.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }

  function add() {
    if (!typed) return;
    if (badPercent) return refusePercent();
    setList(withTyped);
    resetName();
    nameInput.current?.focus();
  }

  function addOnEnter(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    add();
  }

  /** Tapping a gene commits what is in the editor first, so nothing typed or changed is dropped. */
  function tap(gene: Gene) {
    nameInput.current?.scrollIntoView?.({ block: 'center' });
    if (gene.name === editing && typed) return;
    if (typed && badPercent) return refusePercent();
    setList(withTyped);
    // The commit may have changed the tapped gene itself.
    load(withTyped.find((g) => sameName(g.name, gene.name)) ?? gene);
  }

  function load(gene: Gene) {
    pick(gene.name);
    setEditing(gene.name);
    setPercentError(false);
    if (gene.level !== 'het' || gene.percent === undefined) {
      setChoice(gene.level);
      return;
    }
    const preset = gene.percent === 50 ? '50' : gene.percent === 66 ? '66' : 'other';
    setChoice('percent');
    setPercentChoice(preset);
    setOtherPercent(preset === 'other' ? String(gene.percent) : '');
  }

  function remove(gene: Gene, e: MouseEvent<HTMLButtonElement>) {
    // The pressed button is about to go: move to a neighbouring gene, else the name field.
    const chip = e.currentTarget.closest('li');
    const next = chip?.nextElementSibling ?? chip?.previousElementSibling;
    (next?.querySelector('button') ?? nameInput.current)?.focus();
    setList(removeGene(list, gene.name));
    if (gene.name === editing) resetName();
  }

  function cancel() {
    if (saving) return;
    const changed = (typed !== '' && badPercent) || signature(withTyped) !== signature(initial);
    if (!changed || window.confirm('Discard your gene changes?')) onClose();
  }

  async function save() {
    if (saving) return;
    if (typed && badPercent) return refusePercent();
    setSaveError(undefined);
    // Nothing changed: don't save, so genes never set stay unknown instead of becoming an empty list.
    if (signature(withTyped) === signature(initial)) return onClose();
    setSaving(true);
    try {
      await onSave(withTyped);
      onClose();
    } catch (err) {
      setSaveError(saveErrorText(err));
      setSaving(false);
    }
  }

  return (
    <Sheet open onClose={cancel} title={title}>
      <div className="gene-sheet">
        <div className="gene-head">
          <div className="topbar">
            <button type="button" onClick={cancel} disabled={saving}>Cancel</button>
            <b>{title}</b>
            <button type="button" onClick={save} disabled={saving}>Save</button>
          </div>
          {saveError && <div role="alert" className="form-error">{saveError}</div>}
        </div>

        <div className="label">Add a gene</div>
        <input
          ref={nameInput}
          className="gene-name"
          type="text"
          aria-label="Gene name"
          placeholder="Gene name"
          maxLength={MAX_GENE_NAME}
          autoCapitalize="words"
          autoComplete="off"
          enterKeyHint="done"
          value={name}
          onChange={(e) => changeName(e.target.value)}
          onKeyDown={addOnEnter}
        />
        {(suggestions.length > 0 || offerTyped) && (
          <div className="chips gene-suggestions">
            {suggestions.map((s) => (
              <button key={s} type="button" className="chip" onClick={() => pickSuggestion(s)}>{s}</button>
            ))}
            {offerTyped && (
              <button type="button" className="chip" onClick={() => pickSuggestion(typed)}>{`Use "${typed}"`}</button>
            )}
          </div>
        )}

        <div className="label">Does it show the gene, or carry it?</div>
        <Choices
          ref={levels}
          label="Does it show the gene, or carry it?"
          className="gene-levels"
          options={CHOICES}
          value={choice}
          onChange={(v) => {
            setChoice(v);
            setPercentError(false);
          }}
        />
        {choice === 'percent' && (
          <>
            <Choices
              label="Percent het"
              className="gene-percents"
              options={PERCENTS}
              value={percentChoice}
              onChange={(v) => {
                setPercentChoice(v);
                setPercentError(false);
              }}
            />
            {percentChoice === 'other' && (
              <input
                ref={percentInput}
                className="gene-name"
                type="text"
                inputMode="numeric"
                aria-label="Other percent"
                placeholder="1 to 99"
                autoComplete="off"
                value={otherPercent}
                onChange={(e) => {
                  setOtherPercent(e.target.value);
                  setPercentError(false);
                }}
                onKeyDown={addOnEnter}
              />
            )}
            {percentError && <div role="alert" className="form-error">{BAD_PERCENT}</div>}
          </>
        )}

        <button type="button" className="btn btn-primary gene-add" disabled={!typed} onClick={add}>
          {addText}
        </button>

        <div className="label" aria-live="polite">{`On ${owner} (${list.length})`}</div>
        <p className="gene-hint">Tap a gene to change it, ✕ to remove it. No limit on how many.</p>
        <ul className="gene-chips" aria-label={`Genes on ${owner}`}>
          {sortGenes(list).map((g) => (
            <li
              key={g.name}
              className={`gene gene-editable ${GENE_CLASS[g.level]}${g.name === editing ? ' gene-editing' : ''}`}
            >
              <button
                type="button"
                aria-label={`Change ${geneLabel(g)}`}
                aria-current={g.name === editing ? 'true' : undefined}
                onClick={() => tap(g)}
              >
                {geneLabel(g)}
              </button>
              <button type="button" aria-label={`Remove ${g.name}`} onClick={(e) => remove(g, e)}>✕</button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}
