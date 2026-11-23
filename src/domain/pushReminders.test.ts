import { describe, expect, it } from 'vitest';
import type { CareCompletion, CareTask, Feeding, Pet, VetVisit } from './types';
import { buildPushReminders, MAX_PUSH_REMINDERS, type PushReminder } from './pushReminders';

const now = new Date(2026, 10, 22, 12, 0); // Sun Nov 22 2026, noon
const local = (d: number, h = 0, m = 0) => new Date(2026, 10, d, h, m);
const iso = (d: number, h = 0, m = 0) => local(d, h, m).toISOString();
const base = { createdAt: iso(1, 8), updatedAt: iso(1, 8) };

const pet = (id: string, over: Partial<Pet> = {}): Pet => ({
  ...base, id, name: id, species: 'Corn Snake', sex: 'unknown', origin: 'unknown', birthDateApprox: false,
  feedingIntervalDays: 7, usualQuantity: 1, usualFoodItem: 'Pinky mouse', usualFeedTime: '18:00', habitatTargets: {}, ...over,
});
const ate = (petId: string, at: string): Feeding => ({ ...base, id: `${petId}-${at}`, petId, at, foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
const task = (id: string, over: Partial<CareTask> = {}): CareTask => ({ ...base, id, name: id, intervalDays: 1, ...over });
const done = (taskId: string, at: string): CareCompletion => ({ ...base, id: `${taskId}-${at}`, taskId, at });
const visit = (id: string, petId: string, nextAppointment?: string, over: Partial<VetVisit> = {}): VetVisit => ({
  ...base, id, petId, date: '2026-11-01', photoIds: [], nextAppointment, ...over,
});

const summary = (list: PushReminder[]) => list.map((r) => [r.at, r.title]);

describe('feeding reminders', () => {
  it('reminds at the due time and once more at 09:00 the next morning', () => {
    const noodle = pet('noodle', { name: 'Noodle' });
    const list = buildPushReminders([{ pet: noodle, feedings: [ate('noodle', iso(17, 18))] }], [], [], now);
    expect(list).toEqual([
      { id: `feed:noodle:${iso(24, 18)}`, at: iso(24, 18), title: 'Feed Noodle · 1 Pinky mouse', body: 'Tap to log the feeding.', url: '#/pets/noodle' },
      { id: `late:noodle:${iso(25, 9)}`, at: iso(25, 9), title: 'Noodle is 1 day late', body: 'Feed Noodle · 1 Pinky mouse was due yesterday.', url: '#/pets/noodle' },
    ]);
  });

  it('keeps only the follow-up when the pet was due yesterday, and nothing once it is further behind', () => {
    const basil = pet('basil', { name: 'Basil', feedingIntervalDays: 3 });
    const yesterday = buildPushReminders([{ pet: basil, feedings: [ate('basil', iso(18, 18))] }], [], [], local(22, 7));
    expect(summary(yesterday)).toEqual([[iso(22, 9), 'Basil is 1 day late']]);
    expect(buildPushReminders([{ pet: basil, feedings: [ate('basil', iso(17, 18))] }], [], [], now)).toEqual([]);
  });

  it('moves with the data: a logged feeding replaces both reminders', () => {
    const noodle = pet('noodle', { name: 'Noodle' });
    const before = buildPushReminders([{ pet: noodle, feedings: [ate('noodle', iso(17, 18))] }], [], [], now);
    const after = buildPushReminders([{ pet: noodle, feedings: [ate('noodle', iso(17, 18)), ate('noodle', iso(22, 11))] }], [], [], now);
    expect(after.map((r) => r.at)).toEqual([iso(29, 18), iso(30, 9)]);
    expect(after.some((r) => before.some((b) => b.id === r.id))).toBe(false);
  });

  it('skips pets never fed, uses the push-back date, and leaves out reminders past 14 days', () => {
    const list = buildPushReminders(
      [
        { pet: pet('new'), feedings: [] },
        { pet: pet('pushed', { name: 'Pushed', nextFeedingOverride: iso(23, 18) }), feedings: [ate('pushed', iso(20, 18))] },
        { pet: pet('monthly', { feedingIntervalDays: 30 }), feedings: [ate('monthly', iso(21, 18))] },
      ],
      [], [], now,
    );
    expect(summary(list)).toEqual([[iso(23, 18), 'Feed Pushed · 1 Pinky mouse'], [iso(24, 9), 'Pushed is 1 day late']]);
  });

  it('keeps a reminder that passed under 10 minutes ago (the server may not have sent it yet)', () => {
    const noodle = pet('noodle', { name: 'Noodle' });
    const sources = [{ pet: noodle, feedings: [ate('noodle', iso(15, 18))] }];
    expect(buildPushReminders(sources, [], [], local(22, 18, 9))[0].at).toBe(iso(22, 18));
    expect(buildPushReminders(sources, [], [], local(22, 18, 10))[0].at).toBe(iso(23, 9));
  });
});

describe('care reminders', () => {
  it('reminds each occurrence in the window, at its time of day or 09:00', () => {
    const mist = task('mist', { name: 'Mist', intervalDays: 7, timeOfDay: '07:30' });
    const uvb = task('uvb', { name: 'Replace UVB bulb', intervalDays: 180 });
    const water = task('water', { name: 'Fresh water', intervalDays: 5 });
    const noodle = pet('noodle', { name: 'Noodle' });
    const list = buildPushReminders(
      [],
      [
        { task: mist, pet: noodle, completions: [done('mist', iso(20, 8))] },
        { task: uvb, completions: [done('uvb', iso(1, 9))] },
        { task: water, completions: [done('water', iso(21, 9))] },
      ],
      [], now,
    );
    expect(summary(list)).toEqual([
      [iso(26, 9), 'Fresh water · All pets'],
      [iso(27, 7, 30), 'Mist · Noodle'],
      [new Date(2026, 11, 1, 9).toISOString(), 'Fresh water · All pets'],
      [new Date(2026, 11, 4, 7, 30).toISOString(), 'Mist · Noodle'],
      [new Date(2026, 11, 6, 9).toISOString(), 'Fresh water · All pets'],
    ]);
    expect(list[0]).toMatchObject({ id: `care:water:${iso(26, 9)}`, body: 'Tap to tick it off on the Schedule.', url: '#/schedule' });
  });

  it('keeps reminding a late daily task every day', () => {
    const spot = task('spot', { name: 'Spot clean' });
    const list = buildPushReminders([], [{ task: spot, completions: [done('spot', iso(10, 9))] }], [], now);
    expect(list).toHaveLength(14);
    expect(list[0].at).toBe(iso(23, 9)); // today's 09:00 has passed
    expect(list[13].at).toBe(new Date(2026, 11, 6, 9).toISOString());
  });
});

describe('vet reminders', () => {
  it('reminds at 18:00 the day before and 2 hours before, with the clinic', () => {
    const list = buildPushReminders([], [], [
      { pet: { id: 'ziggy', name: 'Ziggy' }, visits: [visit('v1', 'ziggy', iso(25, 10, 30), { clinic: 'Exotic Vets' }), visit('v0', 'ziggy', iso(2, 10))] },
    ], now);
    expect(list).toEqual([
      { id: `vet-eve:ziggy:${iso(25, 10, 30)}:${iso(24, 18)}`, at: iso(24, 18), title: 'Vet tomorrow · Ziggy', body: '10:30 AM at Exotic Vets', url: '#/pets/ziggy/vet' },
      { id: `vet-soon:ziggy:${iso(25, 10, 30)}:${iso(25, 8, 30)}`, at: iso(25, 8, 30), title: 'Vet in 2 hours · Ziggy', body: '10:30 AM at Exotic Vets', url: '#/pets/ziggy/vet' },
    ]);
  });

  it('reminds an appointment named by two visits once, and skips unreadable dates', () => {
    const list = buildPushReminders([], [], [
      { pet: { id: 'ziggy', name: 'Ziggy' }, visits: [visit('v1', 'ziggy', iso(25, 10)), visit('v2', 'ziggy', iso(25, 10)), visit('v3', 'ziggy', 'garbage')] },
    ], now);
    expect(summary(list)).toEqual([[iso(24, 18), 'Vet tomorrow · Ziggy'], [iso(25, 8), 'Vet in 2 hours · Ziggy']]);
  });
});

describe('the whole list', () => {
  it('is sorted by time, capped, and fits the server limits', () => {
    const tasks = Array.from({ length: 10 }, (_, i) => ({ task: task(`t${i}`, { name: `Task ${i}` }), completions: [done(`t${i}`, iso(22, 9))] }));
    const longName = pet('long', { name: 'N'.repeat(150) });
    const list = buildPushReminders([{ pet: longName, feedings: [ate('long', iso(20, 18))] }], tasks, [], now);
    expect(list).toHaveLength(MAX_PUSH_REMINDERS);
    expect(list.map((r) => r.at)).toEqual([...list.map((r) => r.at)].sort());
    expect(new Set(list.map((r) => r.id)).size).toBe(list.length);
    for (const r of list) {
      expect(r.title.length).toBeLessThanOrEqual(120);
      expect(r.body.length).toBeLessThanOrEqual(240);
      expect(r.id).toMatch(/^[A-Za-z0-9:._-]{1,120}$/);
      expect(r.url).toMatch(/^#\/[A-Za-z0-9/_-]*$/);
    }
    expect(list.find((r) => r.title.startsWith('Feed N'))!.title).toMatch(/…$/);
  });

  it('makes safe ids and routes from odd imported ids', () => {
    const odd = pet('id with spaces/../x', { name: 'Odd' });
    const [r] = buildPushReminders([{ pet: odd, feedings: [ate(odd.id, iso(16, 18))] }], [], [], now);
    expect(r.id).toBe(`feed:id_with_spaces____x:${iso(23, 18)}`);
    expect(r.url).toBe('#/');
  });

  it('never throws on an out-of-range interval', () => {
    const broken = pet('broken', { feedingIntervalDays: 999999999 });
    const brokenTask = task('broken', { intervalDays: 999999999 });
    expect(buildPushReminders([{ pet: broken, feedings: [ate('broken', iso(20, 18))] }], [{ task: brokenTask, completions: [] }], [], now)).toEqual([]);
  });
});
