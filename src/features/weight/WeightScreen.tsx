import { useState } from 'react';
import type { Measurement } from '../../domain/types';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import { parseDateKey } from '../../domain/dates';
import { chartSeries, formatChange, latestWith, weightChange, type ChartRange } from '../../domain/growth';
import { formatLength, formatWeight, weightFromG } from '../../domain/units';
import { deleteMeasurement, listMeasurements } from '../../db/measurements';
import { Card } from '../../ui/Card';
import { Segmented } from '../../ui/Segmented';
import { LineChart } from '../../ui/LineChart';
import { useNow } from '../../ui/useNow';
import { formatDateKey } from '../pets/format';
import { PetNotFound, SubScreenHeader, useRoutePet } from '../pets/subScreen';
import { deleteEntry } from '../undo/deleteEntry';
import { useUnits } from '../settings/useUnits';
import LogMeasurementSheet from './LogMeasurementSheet';
import { AuthorChip, useCreatorNames } from '../share/AuthorChip';

const RANGES = [
  { value: '6M', label: '6M' },
  { value: '1Y', label: '1Y' },
  { value: 'All', label: 'All' },
] as const;

export default function WeightScreen({ now: fixedNow }: { now?: Date }) {
  const pet = useRoutePet();
  const creator = useCreatorNames(pet?.id);
  const now = useNow(fixedNow);
  const units = useUnits();
  const petId = pet?.id;
  const ms = useLiveQuery(() => (petId ? listMeasurements(petId) : undefined), [petId]);
  const [range, setRange] = useState<ChartRange>('6M');
  const [sheet, setSheet] = useState<Measurement | 'new' | null>(null);

  if (pet === undefined) return null;
  if (pet === null) return <PetNotFound />;
  if (!ms || !units) return null;

  const weight = latestWith(ms, 'weightG');
  const length = latestWith(ms, 'lengthMm');
  const change = weightChange(ms, now);
  const series = chartSeries(ms, 'weightG', range, now);
  const points = series.map((m) => ({ x: parseDateKey(m.date).getTime(), y: weightFromG(m.weightG!, units.weight) }));
  const history = [...ms].reverse();

  return (
    <>
      <SubScreenHeader pet={pet} title="Weight & length" addLabel="Log weight or length" onAdd={() => setSheet('new')} />

      <Card style={{ marginTop: 12 }}>
        {weight || length ? (
          <div className="row">
            <div className="grow">
              {weight && <div className="big-number">{formatWeight(weight.weightG!, units.weight)}</div>}
              {weight && (
                <div className="muted">
                  {[format(parseDateKey(weight.date), 'MMM d'), change !== null && `${formatChange(change, units.weight)} in 30 days`]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
            {length && (
              <div style={{ textAlign: 'right' }}>
                <b>{formatLength(length.lengthMm!, units.length)}</b>
                <div className="muted">length</div>
              </div>
            )}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>No weight or length logged yet.</p>
        )}
      </Card>

      <Card>
        <LineChart points={points} label={`Weight chart, ${points.length} entries`} emptyText="No weights in this range" />
        {series.length > 0 && (
          <div className="row chart-axis">
            <span className="grow">{format(parseDateKey(series[0]!.date), 'MMM d, yyyy')}</span>
            <span>{format(parseDateKey(series[series.length - 1]!.date), 'MMM d, yyyy')}</span>
          </div>
        )}
        <div style={{ marginTop: 8 }}>
          <Segmented label="Chart range" options={RANGES} value={range} onChange={setRange} />
        </div>
      </Card>

      <div className="label">Entries</div>
      {history.length === 0 && <p className="muted">Nothing logged yet.</p>}
      {history.map((m) => (
        <Card key={m.id} role="article">
          <div className="row">
            <div className="grow">
              <b>{formatDateKey(m.date)}</b>
              <AuthorChip name={creator('measurements', m.id)} />
              <div className="muted">
                {[
                  m.weightG !== undefined && formatWeight(m.weightG, units.weight),
                  m.lengthMm !== undefined && formatLength(m.lengthMm, units.length),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
          </div>
          <div className="row" style={{ marginTop: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => setSheet(m)}>Edit</button>
            <button type="button" className="btn btn-danger" onClick={() => deleteEntry('measurement', () => deleteMeasurement(m.id))}>
              Delete
            </button>
          </div>
        </Card>
      ))}

      <LogMeasurementSheet
        pet={pet}
        open={sheet !== null}
        measurement={sheet === 'new' || sheet === null ? undefined : sheet}
        onClose={() => setSheet(null)}
        now={now}
      />
    </>
  );
}
