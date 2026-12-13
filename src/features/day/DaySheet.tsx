import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import type { Pet } from '../../domain/types';
import { dateKey, parseDateKey } from '../../domain/dates';
import { lastMeal, nextFeedingDue } from '../../domain/feeding';
import type { Units } from '../../domain/units';
import { deleteFeeding, listFeedings } from '../../db/feedings';
import { deletePoop } from '../../db/poops';
import { deleteShed } from '../../db/sheds';
import { deleteMeasurement } from '../../db/measurements';
import { deleteHabitatReading } from '../../db/habitat';
import { deleteNote } from '../../db/notes';
import { deleteVetVisit } from '../../db/vetVisits';
import type { Restore } from '../../db/restore';
import { Card } from '../../ui/Card';
import { Sheet } from '../../ui/Sheet';
import { SheetHeader } from '../../ui/SheetHeader';
import { useUnits } from '../settings/useUnits';
import { deleteEntry, type EntryKind } from '../undo/deleteEntry';
import EditFeedingSheet from '../feedings/EditFeedingSheet';
import LogFeedingSheet from '../feedings/LogFeedingSheet';
import LogPoopSheet from '../poop/LogPoopSheet';
import LogShedSheet from '../sheds/LogShedSheet';
import LogMeasurementSheet from '../weight/LogMeasurementSheet';
import LogHabitatSheet from '../habitat/LogHabitatSheet';
import NoteSheet from '../notes/NoteSheet';
import VetVisitSheet from '../vet/VetVisitSheet';
import { describeEntry, loadDayEntries, type DayEntry } from './dayEntries';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';
import type { SharedTable } from '../../domain/shareRows';

const REMOVE: Record<EntryKind, (id: string) => Promise<Restore>> = {
  feeding: deleteFeeding,
  poop: deletePoop,
  shed: deleteShed,
  measurement: deleteMeasurement,
  reading: deleteHabitatReading,
  note: deleteNote,
  vetVisit: deleteVetVisit,
};

/** The shared table of each kind, for the author chip (Plan 6). */
const TABLE: Record<EntryKind, SharedTable> = {
  feeding: 'feedings',
  poop: 'poops',
  shed: 'sheds',
  measurement: 'measurements',
  reading: 'habitatReadings',
  note: 'notes',
  vetVisit: 'vetVisits',
};

type AddKind = 'feeding' | 'poop' | 'shed' | 'measurement';

/** Spec Part 1 §1.3: "Add to this day". */
const ADD: { kind: AddKind; label: string }[] = [
  { kind: 'feeding', label: 'Feeding' },
  { kind: 'poop', label: 'Poop' },
  { kind: 'shed', label: 'Shed' },
  { kind: 'measurement', label: 'Weight' },
];

interface Props {
  pet: Pet;
  /** The day to show (yyyy-MM-dd); null shows nothing. */
  dayKey: string | null;
  onClose: () => void;
  now?: Date;
}

/** Spec Part 1 §1.3: everything logged for the pet on one day, with Edit, Delete (Undo) and "Add to this day". */
export default function DaySheet({ dayKey, ...rest }: Props) {
  if (!dayKey) return null;
  return <DayView key={dayKey} {...rest} dayKey={dayKey} />;
}

/** The edit or add sheet open on top of the day; the day's list is hidden meanwhile. */
type Open = { edit: DayEntry } | { add: AddKind } | null;

function DayView({ pet, dayKey, onClose, now }: Omit<Props, 'dayKey'> & { dayKey: string }) {
  const entries = useLiveQuery(() => loadDayEntries(pet.id, dayKey), [pet.id, dayKey]);
  const feedings = useLiveQuery(() => listFeedings(pet.id), [pet.id]);
  const units = useUnits();
  const [open, setOpen] = useState<Open>(null);
  const creator = useCreatorNames(pet.id);
  const back = () => setOpen(null);

  if (!entries || !feedings || !units) return null;
  if (open && 'edit' in open) return <EditSheet item={open.edit} pet={pet} now={now} onClose={back} />;
  if (open && 'add' in open) {
    switch (open.add) {
      case 'feeding':
        return (
          <LogFeedingSheet
            pet={pet}
            open
            date={dayKey}
            lastMealAt={lastMeal(feedings)?.at}
            currentDue={nextFeedingDue(pet, feedings)}
            now={now}
            onClose={back}
          />
        );
      case 'poop':
        return <LogPoopSheet pet={pet} open date={dayKey} now={now} onClose={back} />;
      case 'shed':
        return <LogShedSheet pet={pet} open date={dayKey} now={now} onClose={back} />;
      case 'measurement':
        return <LogMeasurementSheet pet={pet} open date={dayKey} now={now} onClose={back} />;
    }
  }

  const title = format(parseDateKey(dayKey), 'EEE, MMM d');
  return (
    <Sheet open onClose={onClose} title={title}>
      <SheetHeader photoId={pet.photoId} species={pet.species} title={title} subtitle={pet.name} />
      <div style={{ marginTop: 8 }} />
      {entries.length === 0 && <p className="muted">Nothing logged on this day.</p>}
      {entries.map((item) => (
        <DayEntryRow
          key={`${item.kind}-${item.entry.id}`}
          item={item}
          units={units}
          author={creator(TABLE[item.kind], item.entry.id)}
          onEdit={() => setOpen({ edit: item })}
          onDelete={() => deleteEntry(item.kind, () => REMOVE[item.kind](item.entry.id))}
        />
      ))}
      {dayKey <= dateKey(now ?? new Date()) && (
        <>
          <div className="label">Add to this day</div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {ADD.map((a) => (
              <button key={a.kind} type="button" className="btn" onClick={() => setOpen({ add: a.kind })}>
                {a.label}
              </button>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

interface DayEntryRowProps {
  item: DayEntry;
  units: Units;
  /** Who logged it, when another phone of a shared pet did (Plan 6). */
  author?: string;
  onEdit: () => void;
  onDelete: () => void;
}

/** One entry of the Day sheet: icon, title, detail, author chip, Edit and Delete. Every row goes through here. */
export function DayEntryRow({ item, units, author, onEdit, onDelete }: DayEntryRowProps) {
  const { icon, title, detail } = describeEntry(item, units);
  return (
    <Card role="article" aria-label={title}>
      <div className="row">
        <span aria-hidden="true" style={{ fontSize: 20 }}>{icon}</span>
        <div className="grow">
          <b>{title}</b>
          <AuthorChip name={author} />
          {detail && <div className="muted">{detail}</div>}
        </div>
      </div>
      <div className="row" style={{ marginTop: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onEdit}>Edit</button>
        <button type="button" className="btn btn-danger" onClick={onDelete}>Delete</button>
      </div>
    </Card>
  );
}

/** The matching edit sheet for a row. */
function EditSheet({ item, pet, now, onClose }: { item: DayEntry; pet: Pet; now?: Date; onClose: () => void }) {
  switch (item.kind) {
    case 'feeding':
      return <EditFeedingSheet feeding={item.entry} onClose={onClose} />;
    case 'poop':
      return <LogPoopSheet pet={pet} open poop={item.entry} now={now} onClose={onClose} />;
    case 'shed':
      return <LogShedSheet pet={pet} open shed={item.entry} now={now} onClose={onClose} />;
    case 'measurement':
      return <LogMeasurementSheet pet={pet} open measurement={item.entry} now={now} onClose={onClose} />;
    case 'reading':
      return <LogHabitatSheet pet={pet} open reading={item.entry} now={now} onClose={onClose} />;
    case 'note':
      return <NoteSheet pet={pet} open note={item.entry} now={now} onClose={onClose} />;
    case 'vetVisit':
      return <VetVisitSheet pet={pet} open visit={item.entry} now={now} onClose={onClose} />;
  }
}
