import { format, isValid, parseISO } from 'date-fns';
import type { Feeding, HabitatReading, Measurement, Note, Poop, Regurgitation, Shed, VetVisit } from '../../domain/types';
import { dateKey, parseDateKey } from '../../domain/dates';
import { poopKindLabel } from '../../domain/poop';
import { shedQualityLabel } from '../../domain/sheds';
import { formatHumidity, formatLength, formatTemp, formatWeight, type Units } from '../../domain/units';
import { listFeedings, listRegurgitations } from '../../db/feedings';
import { listPoops } from '../../db/poops';
import { listSheds } from '../../db/sheds';
import { listMeasurements } from '../../db/measurements';
import { listHabitatReadings } from '../../db/habitat';
import { listNotes } from '../../db/notes';
import { listVetVisits } from '../../db/vetVisits';
import { foodIcon } from '../feedings/foodIcon';

/** One row of the Day sheet. `kind` uses the names of deleteEntry's EntryKind. */
export type DayEntry =
  | { kind: 'feeding'; entry: Feeding; regurgitated: boolean }
  | { kind: 'poop'; entry: Poop }
  | { kind: 'shed'; entry: Shed }
  | { kind: 'measurement'; entry: Measurement }
  | { kind: 'reading'; entry: HabitatReading }
  | { kind: 'note'; entry: Note }
  | { kind: 'vetVisit'; entry: VetVisit };

/** One pet's records. */
export interface DayData {
  feedings: readonly Feeding[];
  regurgitations: readonly Regurgitation[];
  poops: readonly Poop[];
  sheds: readonly Shed[];
  measurements: readonly Measurement[];
  readings: readonly HabitatReading[];
  notes: readonly Note[];
  visits: readonly VetVisit[];
}

function onDay(at: string, key: string): boolean {
  const t = parseISO(at);
  return isValid(t) && dateKey(t) === key;
}

const timeOf = (e: DayEntry): number => ('at' in e.entry ? Date.parse(e.entry.at) : 0);

/**
 * Spec Part 1 §1.3: everything logged on one local day (yyyy-MM-dd). Entries with a time come first,
 * newest first; the date-only ones (sheds, weights, vet visits) follow, as they have no time to sort by.
 */
export function buildDayEntries(d: DayData, key: string): DayEntry[] {
  const regurgitated = new Set(d.regurgitations.map((r) => r.feedingId));
  const timed: DayEntry[] = [
    ...d.feedings
      .filter((f) => onDay(f.at, key))
      .map((entry): DayEntry => ({ kind: 'feeding', entry, regurgitated: regurgitated.has(entry.id) })),
    ...d.poops.filter((p) => onDay(p.at, key)).map((entry): DayEntry => ({ kind: 'poop', entry })),
    ...d.readings.filter((r) => onDay(r.at, key)).map((entry): DayEntry => ({ kind: 'reading', entry })),
    ...d.notes.filter((n) => onDay(n.at, key)).map((entry): DayEntry => ({ kind: 'note', entry })),
  ];
  timed.sort((a, b) => timeOf(b) - timeOf(a));
  return [
    ...timed,
    ...d.sheds.filter((s) => s.date === key).map((entry): DayEntry => ({ kind: 'shed', entry })),
    ...d.measurements.filter((m) => m.date === key).map((entry): DayEntry => ({ kind: 'measurement', entry })),
    ...d.visits.filter((v) => v.date === key).map((entry): DayEntry => ({ kind: 'vetVisit', entry })),
  ];
}

/** The Day sheet's list for one pet and day, read fresh (useLiveQuery re-runs it on every change). */
export async function loadDayEntries(petId: string, key: string): Promise<DayEntry[]> {
  const [feedings, regurgitations, poops, sheds, measurements, readings, notes, visits] = await Promise.all([
    listFeedings(petId),
    listRegurgitations(petId),
    listPoops(petId),
    listSheds(petId),
    listMeasurements(petId),
    listHabitatReadings(petId),
    listNotes(petId),
    listVetVisits(petId),
  ]);
  return buildDayEntries({ feedings, regurgitations, poops, sheds, measurements, readings, notes, visits }, key);
}

const time = (at: string): string => format(parseISO(at), 'h:mm a');
const join = (parts: (string | false | undefined)[]): string => parts.filter(Boolean).join(' · ');

/** The icon, title and one-line detail of a Day sheet row. */
export function describeEntry(item: DayEntry, units: Units): { icon: string; title: string; detail: string } {
  switch (item.kind) {
    case 'feeding': {
      const f = item.entry;
      const outcome = f.outcome === 'refused' ? 'Refused' : item.regurgitated ? 'Regurgitated' : 'Ate it';
      return { icon: foodIcon(f.foodItem), title: `${f.quantity} ${f.foodItem}`, detail: join([time(f.at), outcome, f.notes]) };
    }
    case 'poop': {
      const p = item.entry;
      return { icon: '💩', title: 'Poop', detail: join([time(p.at), poopKindLabel(p.kind), p.notes]) };
    }
    case 'shed': {
      const s = item.entry;
      const blue = s.inBlueDate && `in blue ${format(parseDateKey(s.inBlueDate), 'MMM d')}`;
      return { icon: '🐍', title: 'Shed', detail: join([shedQualityLabel(s.quality), blue, s.notes]) };
    }
    case 'measurement': {
      const m = item.entry;
      return {
        icon: '⚖️',
        title: 'Weight & length',
        detail: join([
          m.weightG !== undefined && formatWeight(m.weightG, units.weight),
          m.lengthMm !== undefined && formatLength(m.lengthMm, units.length),
        ]),
      };
    }
    case 'reading': {
      const r = item.entry;
      return {
        icon: '🌡️',
        title: 'Habitat reading',
        detail: join([
          time(r.at),
          r.warmC !== undefined && `Warm ${formatTemp(r.warmC, units.temp)}`,
          r.coolC !== undefined && `Cool ${formatTemp(r.coolC, units.temp)}`,
          r.humidityPct !== undefined && `${formatHumidity(r.humidityPct)} RH`,
        ]),
      };
    }
    case 'note':
      return { icon: '📝', title: 'Note', detail: join([time(item.entry.at), item.entry.text]) };
    case 'vetVisit':
      return { icon: '🩺', title: 'Vet visit', detail: join([item.entry.reason, item.entry.clinic]) };
  }
}
