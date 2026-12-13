import { describe, expect, it } from 'vitest';
import type { Feeding } from '../../domain/types';
import { DEFAULT_UNITS, tempToC } from '../../domain/units';
import { buildDayEntries, describeEntry, type DayData } from './dayEntries';

const ts = '2026-11-01T00:00:00.000Z';
const base = { petId: 'p1', createdAt: ts, updatedAt: ts };
const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
const feeding = (id: string, when: string, outcome: Feeding['outcome'] = 'ate', notes?: string): Feeding => ({
  ...base, id, at: when, foodItem: 'Pinky mouse', quantity: 1, outcome, notes,
});
const empty: DayData = { feedings: [], regurgitations: [], poops: [], sheds: [], measurements: [], readings: [], notes: [], visits: [] };

describe('buildDayEntries (spec Part 1 §1.3)', () => {
  it('lists one local day: entries with a time newest first, then the date-only ones', () => {
    const data: DayData = {
      feedings: [feeding('f1', at(6, 18)), feeding('f0', at(5, 18))],
      regurgitations: [{ ...base, id: 'r1', feedingId: 'f1', at: at(7, 7) }],
      poops: [{ ...base, id: 'p1', at: at(6, 8), kind: 'runny' }],
      readings: [{ ...base, id: 'h1', at: at(6, 23, 30), warmC: 31 }],
      notes: [
        { ...base, id: 'n1', at: at(6, 0, 15), text: 'Early' },
        { ...base, id: 'n0', at: at(7, 0, 15), text: 'Next day' },
      ],
      sheds: [{ ...base, id: 's1', date: '2026-11-06', quality: 'complete' }],
      measurements: [
        { ...base, id: 'm1', date: '2026-11-06', weightG: 42 },
        { ...base, id: 'm0', date: '2026-11-05', weightG: 41 },
      ],
      visits: [{ ...base, id: 'v1', date: '2026-11-06', photoIds: [] }],
    };
    const day = buildDayEntries(data, '2026-11-06');
    expect(day.map((e) => `${e.kind}:${e.entry.id}`)).toEqual([
      'reading:h1', 'feeding:f1', 'poop:p1', 'note:n1', 'shed:s1', 'measurement:m1', 'vetVisit:v1',
    ]);
    expect(day[1]).toMatchObject({ kind: 'feeding', regurgitated: true });
    expect(buildDayEntries(data, '2026-11-05').map((e) => e.entry.id)).toEqual(['f0', 'm0']);
    expect(buildDayEntries(data, '2026-11-04')).toEqual([]);
  });

  it('skips an entry whose time it cannot read', () => {
    const data: DayData = { ...empty, notes: [{ ...base, id: 'bad', at: 'soon', text: 'x' }] };
    expect(buildDayEntries(data, '2026-11-06')).toEqual([]);
  });
});

describe('describeEntry', () => {
  const units = DEFAULT_UNITS; // °F, g, in

  it('feedings: the meal as title, the time and outcome as detail', () => {
    expect(describeEntry({ kind: 'feeding', entry: feeding('f', at(6, 18, 5)), regurgitated: false }, units)).toEqual({
      icon: '🐭', title: '1 Pinky mouse', detail: '6:05 PM · Ate it',
    });
    expect(describeEntry({ kind: 'feeding', entry: feeding('f', at(6, 18, 5)), regurgitated: true }, units).detail).toBe(
      '6:05 PM · Regurgitated',
    );
    expect(describeEntry({ kind: 'feeding', entry: feeding('f', at(6, 18, 5), 'refused', 'Not hungry'), regurgitated: false }, units).detail).toBe(
      '6:05 PM · Refused · Not hungry',
    );
  });

  it('the other kinds', () => {
    expect(describeEntry({ kind: 'poop', entry: { ...base, id: 'p', at: at(6, 8), kind: 'runny', notes: 'Mucus' } }, units)).toEqual({
      icon: '💩', title: 'Poop', detail: '8:00 AM · Runny · Mucus',
    });
    expect(
      describeEntry({ kind: 'shed', entry: { ...base, id: 's', date: '2026-11-06', quality: 'partial', inBlueDate: '2026-11-01', notes: 'tail tip' } }, units),
    ).toEqual({ icon: '🐍', title: 'Shed', detail: 'Partial · in blue Nov 1 · tail tip' });
    expect(describeEntry({ kind: 'measurement', entry: { ...base, id: 'm', date: '2026-11-06', weightG: 42, lengthMm: 457.2 } }, units)).toEqual({
      icon: '⚖️', title: 'Weight & length', detail: '42 g · 18 in',
    });
    expect(
      describeEntry(
        { kind: 'reading', entry: { ...base, id: 'h', at: at(6, 20, 15), warmC: tempToC(88, 'F'), coolC: tempToC(74, 'F'), humidityPct: 52 } },
        units,
      ),
    ).toEqual({ icon: '🌡️', title: 'Habitat reading', detail: '8:15 PM · Warm 88°F · Cool 74°F · 52% RH' });
    expect(describeEntry({ kind: 'note', entry: { ...base, id: 'n', at: at(6, 12), text: 'Hid all day' } }, units)).toEqual({
      icon: '📝', title: 'Note', detail: '12:00 PM · Hid all day',
    });
    expect(
      describeEntry(
        { kind: 'vetVisit', entry: { ...base, id: 'v', date: '2026-11-06', reason: 'Wellness exam', clinic: 'Exotic Animal Clinic', photoIds: [] } },
        units,
      ),
    ).toEqual({ icon: '🩺', title: 'Vet visit', detail: 'Wellness exam · Exotic Animal Clinic' });
  });
});
