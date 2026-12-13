import { useState, type FormEvent } from 'react';
import { format, parseISO } from 'date-fns';
import type { Pet, Poop, PoopKind } from '../../domain/types';
import { combineDateTime, dateKey } from '../../domain/dates';
import { POOP_KINDS } from '../../domain/poop';
import { deletePoop, logPoop, updatePoop } from '../../db/poops';
import { saveErrorText } from '../../db/ids';
import { Sheet } from '../../ui/Sheet';
import { Segmented } from '../../ui/Segmented';
import { DateTimeFields, Field } from '../../ui/Field';
import { SheetHeader } from '../../ui/SheetHeader';
import { deleteEntry } from '../undo/deleteEntry';

interface Props {
  pet: Pet;
  open: boolean;
  onClose: () => void;
  now?: Date;
  /** Edit this entry (spec Part 1 §1.1): the sheet opens filled in and can delete it. */
  poop?: Poop;
  /** A new entry starts on this day (yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons. */
  date?: string;
}

export default function LogPoopSheet(props: Props) {
  if (!props.open) return null;
  return <PoopForm {...props} />;
}

function PoopForm({ pet, onClose, now: fixedNow, poop, date: startDate }: Props) {
  const [start] = useState(() => (poop ? parseISO(poop.at) : (fixedNow ?? new Date())));
  const [date, setDate] = useState(poop ? dateKey(start) : (startDate ?? dateKey(start)));
  const [time, setTime] = useState(format(start, 'HH:mm'));
  const [kind, setKind] = useState<PoopKind>(poop?.kind ?? 'normal');
  const [notes, setNotes] = useState(poop?.notes ?? '');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const at = combineDateTime(date, time);
  const title = poop ? 'Edit poop' : 'Log poop';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!at || saving) return;
    setError(undefined);
    setSaving(true);
    try {
      if (poop) await updatePoop(poop.id, { at: at.toISOString(), kind, notes });
      else await logPoop({ petId: pet.id, at: at.toISOString(), kind, notes });
      onClose();
    } catch (err) {
      setError(saveErrorText(err));
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!poop || saving) return;
    setSaving(true);
    if (await deleteEntry('poop', () => deletePoop(poop.id))) onClose();
    else setSaving(false);
  }

  return (
    <Sheet open onClose={onClose} title={title}>
      <form onSubmit={onSubmit} noValidate>
        <SheetHeader photoId={pet.photoId} species={pet.species} title={poop ? title : 'Poop'} subtitle={pet.name} />
        {error && <div role="alert" className="form-error">{error}</div>}
        <div className="label">What did it look like?</div>
        <Segmented label="Kind" options={POOP_KINDS} value={kind} onChange={setKind} />
        <div className="label">When</div>
        <DateTimeFields date={date} time={time} onDate={setDate} onTime={setTime} />
        <Field label="Notes" stack>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <button type="submit" className="btn-primary" disabled={saving || !at}>
          {poop ? 'Save changes' : 'Save poop'}
        </button>
        {poop && (
          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 8 }} disabled={saving} onClick={onDelete}>
            Delete this entry
          </button>
        )}
      </form>
    </Sheet>
  );
}
