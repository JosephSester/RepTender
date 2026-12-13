import { useState, type FormEvent } from 'react';
import { format, parseISO } from 'date-fns';
import type { HabitatReading, Pet } from '../../domain/types';
import { combineDateTime, dateKey } from '../../domain/dates';
import { displayTemp, tempToC, type Units } from '../../domain/units';
import { deleteHabitatReading, logHabitatReading, updateHabitatReading } from '../../db/habitat';
import { saveErrorText } from '../../db/ids';
import { parseOptionalNumber } from '../../lib/numbers';
import { Sheet } from '../../ui/Sheet';
import { DateTimeFields, Field } from '../../ui/Field';
import { SheetHeader } from '../../ui/SheetHeader';
import { useUnits } from '../settings/useUnits';
import { deleteEntry } from '../undo/deleteEntry';

interface Props {
  pet: Pet;
  open: boolean;
  onClose: () => void;
  now?: Date;
  /** Edit this reading (spec Part 1 §1.1): the sheet opens filled in and can delete it. */
  reading?: HabitatReading;
  /** A new reading starts on this day (yyyy-MM-dd) instead of today: the Day sheet's "Add" buttons. */
  date?: string;
}

export default function LogHabitatSheet(props: Props) {
  const units = useUnits();
  if (!props.open || !units) return null;
  return <HabitatForm {...props} units={units} />;
}

function HabitatForm({ pet, onClose, now: fixedNow, units, reading, date: startDate }: Props & { units: Units }) {
  const [start] = useState(() => (reading ? parseISO(reading.at) : (fixedNow ?? new Date())));
  // The stored temperatures as the form shows them: converted to the user's unit and rounded.
  const [startWarm] = useState(() => (reading?.warmC === undefined ? '' : String(displayTemp(reading.warmC, units.temp))));
  const [startCool] = useState(() => (reading?.coolC === undefined ? '' : String(displayTemp(reading.coolC, units.temp))));
  const [date, setDate] = useState(reading ? dateKey(start) : (startDate ?? dateKey(start)));
  const [time, setTime] = useState(format(start, 'HH:mm'));
  const [warm, setWarm] = useState(startWarm);
  const [cool, setCool] = useState(startCool);
  const [humidity, setHumidity] = useState(reading?.humidityPct === undefined ? '' : String(reading.humidityPct));
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const at = combineDateTime(date, time);
  const title = reading ? 'Edit habitat reading' : 'Log habitat reading';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!at || saving) return;
    const [w, c, h] = [warm, cool, humidity].map(parseOptionalNumber);
    if ([w, c, h].some((v) => Number.isNaN(v))) return setError('Readings must be numbers');
    const toC = (v: number | undefined) => (v === undefined ? undefined : tempToC(v, units.temp));
    // A temperature the user didn't touch keeps its exact stored number (the form shows it rounded).
    const warmC = reading && warm === startWarm ? reading.warmC : toC(w);
    const coolC = reading && cool === startCool ? reading.coolC : toC(c);
    setError(undefined);
    setSaving(true);
    try {
      if (reading) await updateHabitatReading(reading.id, { at: at.toISOString(), warmC, coolC, humidityPct: h });
      else await logHabitatReading({ petId: pet.id, at: at.toISOString(), warmC, coolC, humidityPct: h });
      onClose();
    } catch (err) {
      setError(saveErrorText(err));
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!reading || saving) return;
    setSaving(true);
    if (await deleteEntry('reading', () => deleteHabitatReading(reading.id))) onClose();
    else setSaving(false);
  }

  const number = (value: string, set: (v: string) => void) => (
    <input type="number" inputMode="decimal" step="any" value={value} onChange={(e) => set(e.target.value)} />
  );

  return (
    <Sheet open onClose={onClose} title={title}>
      <form onSubmit={onSubmit} noValidate>
        <SheetHeader photoId={pet.photoId} species={pet.species} title={reading ? title : 'Habitat reading'} subtitle={pet.name} />
        {error && <div role="alert" className="form-error">{error}</div>}
        <DateTimeFields date={date} time={time} onDate={setDate} onTime={setTime} />
        <Field label={`Warm side (°${units.temp})`}>{number(warm, setWarm)}</Field>
        <Field label={`Cool side (°${units.temp})`}>{number(cool, setCool)}</Field>
        <Field label="Humidity (%)">{number(humidity, setHumidity)}</Field>
        <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>Fill in any of the three.</div>
        <button type="submit" className="btn-primary" disabled={saving || !at}>
          {reading ? 'Save changes' : 'Save reading'}
        </button>
        {reading && (
          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 8 }} disabled={saving} onClick={onDelete}>
            Delete this entry
          </button>
        )}
      </form>
    </Sheet>
  );
}
