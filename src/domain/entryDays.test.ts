import { describe, expect, it } from 'vitest';
import { entryDays } from './calendar';

const at = (m: number, d: number, h: number, min = 0) => new Date(2026, m, d, h, min).toISOString();
const none = { poops: [], readings: [], notes: [], sheds: [], measurements: [], visits: [] };

describe('entryDays (spec Part 1 §1.3)', () => {
  it('collects the local day of every non-feeding entry', () => {
    const days = entryDays({
      poops: [{ at: at(10, 6, 8) }],
      readings: [{ at: at(10, 8, 23, 30) }], // late evening stays on its local day
      notes: [{ at: at(10, 3, 0, 5) }],
      sheds: [{ date: '2026-10-21' }],
      measurements: [{ date: '2026-11-01' }, { date: '2026-11-01' }],
      visits: [{ date: '2026-06-14' }],
    });
    expect([...days].sort()).toEqual(['2026-06-14', '2026-10-21', '2026-11-01', '2026-11-03', '2026-11-06', '2026-11-08']);
  });

  it('is empty without entries and skips a time it cannot read', () => {
    expect(entryDays(none).size).toBe(0);
    expect([...entryDays({ ...none, notes: [{ at: 'not a time' }, { at: at(10, 2, 9) }] })]).toEqual(['2026-11-02']);
  });
});
