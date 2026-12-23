import { useRef, useState, type KeyboardEvent } from 'react';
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

const signature = (genes: readonly Gene[]) => JSON.stringify(genes.map((g) => [g.name, g.level, g.percent ?? 0]));

function Choices<T extends string>({ label, className, options, value, onChange }: {
  label: string;
  className: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className={className} role="radiogroup" aria-label={label}>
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
  const used = useLiveQuery(listUsedGenes, []) ?? [];

  const typed = cleanGeneName(name);
  const percent =
    choice !== 'percent' ? undefined : parsePercent(percentChoice === 'other' ? otherPercent : percentChoice);
  const badPercent = choice === 'percent' && percent === undefined;
  const pending: Gene = {
    name: canonicalName(species, typed, used),
    level: choice === 'percent' ? 'het' : choice,
    ...(percent !== undefined && { percent }),
  };
  /** The list as it would be with the typed gene added. */
  const withTyped = typed ? upsertGene(list, pending, editing) : list;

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

  function edit(gene: Gene) {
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

  function remove(gene: Gene) {
    setList(removeGene(list, gene.name));
    if (gene.name === editing) resetName();
  }

  function cancel() {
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
            <button type="button" onClick={cancel}>Cancel</button>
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
              <button key={s} type="button" className="chip" onClick={() => pick(s)}>{s}</button>
            ))}
            {offerTyped && (
              <button type="button" className="chip" onClick={() => pick(typed)}>{`Use "${typed}"`}</button>
            )}
          </div>
        )}

        <div className="label">Does it show the gene, or carry it?</div>
        <Choices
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
          {typed ? `${editing ? 'Change to' : 'Add'} ${geneLabel(pending)}` : 'Add gene'}
        </button>

        <div className="label">{`On ${owner} (${list.length})`}</div>
        <p className="gene-hint">Tap a gene to change it, ✕ to remove it. No limit on how many.</p>
        <ul className="gene-chips" aria-label={`Genes on ${owner}`}>
          {sortGenes(list).map((g) => (
            <li key={g.name} className={`gene gene-editable ${GENE_CLASS[g.level]}`}>
              <button type="button" aria-label={`Change ${geneLabel(g)}`} onClick={() => edit(g)}>
                {geneLabel(g)}
              </button>
              <button type="button" aria-label={`Remove ${g.name}`} onClick={() => remove(g)}>✕</button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}
