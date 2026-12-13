import { useState, type FormEvent } from 'react';
import type { Measurement, Pet } from '../../domain/types';
import { dateKey, isDateKey } from '../../domain/dates';
import { displayLength, displayWeight, lengthToMm, weightToG, type Units } from '../../domain/units';
import { deleteMeasurement, logMeasurement, updateMeasurement } from '../../db/measurements';
import { saveErrorText } from '../../db/ids';
import { parseOptionalNumber } from '../../lib/numbers';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { SheetHeader } from '../../ui/SheetHeader';
import { useUnits } from '../settings/useUnits';
import { deleteEntry } from '../undo/deleteEntry';

interface Props {
  pet: Pet;
  open: boolean;
  onClose: () => void;
  now?: Date;
  /** Edit this entry (spec Part 1 §1.1): the sheet opens filled in and can delete it. */
  measurement?: Measurement;
  /** A new entry starts on this day (yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons. */
  date?: string;
}

export default function LogMeasurementSheet(props: Props) {
  const units = useUnits();
  if (!props.open || !units) return null;
  return <MeasurementForm {...props} units={units} />;
}

function MeasurementForm({ pet, onClose, now: fixedNow, units, measurement, date: startDate }: Props & { units: Units }) {
  const [now] = useState(() => fixedNow ?? new Date());
  // The stored values as the form shows them: converted to the user's units and rounded.
  const [startWeight] = useState(() =>
    measurement?.weightG === undefined ? '' : String(displayWeight(measurement.weightG, units.weight)),
  );
  const [startLength] = useState(() =>
    measurement?.lengthMm === undefined ? '' : String(displayLength(measurement.lengthMm, units.length)),
  );
  const [date, setDate] = useState(measurement?.date ?? startDate ?? dateKey(now));
  const [weight, setWeight] = useState(startWeight);
  const [length, setLength] = useState(startLength);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const title = measurement ? 'Edit weight & length' : 'Log weight & length';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isDateKey(date) || saving) return;
    const w = parseOptionalNumber(weight);
    const l = parseOptionalNumber(length);
    if (Number.isNaN(w)) return setError('Weight must be a number');
    if (Number.isNaN(l)) return setError('Length must be a number');
    // A value the user didn't touch keeps its exact stored number (the form shows it rounded).
    const weightG =
      measurement && weight === startWeight ? measurement.weightG : w === undefined ? undefined : weightToG(w, units.weight);
    const lengthMm =
      measurement && length === startLength ? measurement.lengthMm : l === undefined ? undefined : lengthToMm(l, units.length);
    setError(undefined);
    setSaving(true);
    try {
      if (measurement) await updateMeasurement(measurement.id, { date, weightG, lengthMm });
      else await logMeasurement({ petId: pet.id, date, weightG, lengthMm });
      onClose();
    } catch (err) {
      setError(saveErrorText(err));
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!measurement || saving) return;
    setSaving(true);
    if (await deleteEntry('measurement', () => deleteMeasurement(measurement.id))) onClose();
    else setSaving(false);
  }

  return (
    <Sheet open onClose={onClose} title={title}>
      <form onSubmit={onSubmit} noValidate>
        <SheetHeader
          photoId={pet.photoId}
          species={pet.species}
          title={measurement ? title : 'Weight & length'}
          subtitle={pet.name}
        />
        {error && <div role="alert" className="form-error">{error}</div>}
        <Field label="Date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={`Weight (${units.weight})`}>
          <input type="number" inputMode="decimal" step="any" min={0} value={weight} onChange={(e) => setWeight(e.target.value)} />
        </Field>
        <Field label={`Length (${units.length})`}>
          <input type="number" inputMode="decimal" step="any" min={0} value={length} onChange={(e) => setLength(e.target.value)} />
        </Field>
        <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>Fill in one or both.</div>
        <button type="submit" className="btn-primary" disabled={saving || !isDateKey(date)}>
          {measurement ? 'Save changes' : 'Save entry'}
        </button>
        {measurement && (
          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 8 }} disabled={saving} onClick={onDelete}>
            Delete this entry
          </button>
        )}
      </form>
    </Sheet>
  );
}
