import { useState, type FormEvent } from 'react';
import type { Pet, Shed, ShedQuality } from '../../domain/types';
import { dateKey, isDateKey } from '../../domain/dates';
import { SHED_QUALITIES } from '../../domain/sheds';
import { deleteShed, logShed, updateShed } from '../../db/sheds';
import { saveErrorText } from '../../db/ids';
import { Sheet } from '../../ui/Sheet';
import { Segmented } from '../../ui/Segmented';
import { ClearButton, Field } from '../../ui/Field';
import { SheetHeader } from '../../ui/SheetHeader';
import { deleteEntry } from '../undo/deleteEntry';

interface Props {
  pet: Pet;
  open: boolean;
  onClose: () => void;
  now?: Date;
  /** Edit this shed (spec Part 1 §1.1): the sheet opens filled in and can delete it. */
  shed?: Shed;
  /** A new shed starts on this day (yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons. */
  date?: string;
}

export default function LogShedSheet(props: Props) {
  if (!props.open) return null;
  return <ShedForm {...props} />;
}

/** A new shed starts with the pet's "in blue" day, unless that day is after the shed's starting day. */
function startingBlue(pet: Pet, startDate: string | undefined): string {
  const blue = pet.inBlueSince ?? '';
  return startDate !== undefined && blue > startDate ? '' : blue;
}

function ShedForm({ pet, onClose, now: fixedNow, shed, date: startDate }: Props) {
  const [now] = useState(() => fixedNow ?? new Date());
  const [date, setDate] = useState(shed?.date ?? startDate ?? dateKey(now));
  const [quality, setQuality] = useState<ShedQuality>(shed?.quality ?? 'complete');
  const [inBlue, setInBlue] = useState(shed ? (shed.inBlueDate ?? '') : startingBlue(pet, startDate));
  const [notes, setNotes] = useState(shed?.notes ?? '');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const valid = isDateKey(date) && (inBlue === '' || isDateKey(inBlue));
  const blueAfterShed = isDateKey(date) && isDateKey(inBlue) && inBlue > date;
  const title = shed ? 'Edit shed' : 'Log shed';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!valid || saving) return;
    setError(undefined);
    setSaving(true);
    try {
      if (shed) await updateShed(shed.id, { date, quality, inBlueDate: inBlue, notes });
      else await logShed({ petId: pet.id, date, quality, inBlueDate: inBlue || undefined, notes });
      onClose();
    } catch (err) {
      setError(saveErrorText(err));
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!shed || saving) return;
    setSaving(true);
    if (await deleteEntry('shed', () => deleteShed(shed.id))) onClose();
    else setSaving(false);
  }

  return (
    <Sheet open onClose={onClose} title={title}>
      <form onSubmit={onSubmit} noValidate>
        <SheetHeader photoId={pet.photoId} species={pet.species} title={shed ? title : 'Shed'} subtitle={pet.name} />
        {error && <div role="alert" className="form-error">{error}</div>}
        <Field label="Shed date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="label">How did it go?</div>
        <Segmented label="Quality" options={SHED_QUALITIES} value={quality} onChange={setQuality} />
        <Field label="Went into blue">
          <input type="date" value={inBlue} onChange={(e) => setInBlue(e.target.value)} />
        </Field>
        {inBlue !== '' && <ClearButton label="Clear blue date" onClick={() => setInBlue('')} />}
        <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>Optional: the day its eyes turned cloudy.</div>
        {blueAfterShed && (
          <div className="form-error">The blue date is after the shed date. Pick an earlier day, or tap Clear blue date.</div>
        )}
        <Field label="Notes" stack>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <button type="submit" className="btn-primary" disabled={saving || !valid}>
          {shed ? 'Save changes' : 'Save shed'}
        </button>
        {shed && (
          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 8 }} disabled={saving} onClick={onDelete}>
            Delete this entry
          </button>
        )}
      </form>
    </Sheet>
  );
}
