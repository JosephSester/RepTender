import { describe, expect, it } from 'vitest';
import {
  buildNotices, canonicalJson, clip, entryNotice, isShareableId, isSharedTable, rowKey, sharedForm, sharedJson, withLocalFields, keepLocalGenes,
  type NoticeContext,
} from './shareRows';

const ts = '2026-12-12T18:00:00.000Z';
const ctx: NoticeContext = { who: 'Alex', petName: 'Noodle', units: { temp: 'F', weight: 'g', length: 'in' }, taskName: (id) => (id === 't1' ? 'Spot clean' : undefined) };

describe('rows', () => {
  it('knows the shared tables and the ids the server accepts', () => {
    expect(isSharedTable('feedings')).toBe(true);
    expect(isSharedTable('photos')).toBe(false);
    expect(isSharedTable('settings')).toBe(false);
    expect(isShareableId('0b6f1c0e-6a39-4bb2-9d0f-0f0b8a7f6f1e')).toBe(true);
    expect(isShareableId('old id')).toBe(false);
    expect(isShareableId('x'.repeat(65))).toBe(false);
    expect(rowKey('poops', 'p1')).toBe('poops|p1');
  });

  it('makes the same JSON for the same row whatever the key order, leaving undefined out', () => {
    expect(canonicalJson({ b: 1, a: { d: [{ y: 1, x: 2 }], c: undefined } })).toBe('{"a":{"d":[{"x":2,"y":1}]},"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it('leaves out the pet photo, links to other pets and vet visit photos', () => {
    const pet = { id: 'p', name: 'Noodle', photoId: 'ph1', sire: { name: 'Big Red', petId: 'p9' }, dam: { petId: 'p8' }, habitatTargets: {} };
    expect(sharedForm('pets', pet)).toEqual({ id: 'p', name: 'Noodle', sire: { name: 'Big Red' }, habitatTargets: {} });
    expect(sharedForm('vetVisits', { id: 'v', photoIds: ['a'], clinic: 'Exotic Vets' })).toEqual({ id: 'v', clinic: 'Exotic Vets' });
    const poop = { id: 'x', kind: 'normal' };
    expect(sharedForm('poops', poop)).toBe(poop);
    expect(sharedJson('pets', { ...pet, photoId: 'other', updatedAt: ts })).toBe(sharedJson('pets', { updatedAt: ts, ...pet }));
  });

  it('puts this phone’s own photo and parent links back on a row from another phone', () => {
    const local = { id: 'p', name: 'Noodle', photoId: 'mine', sire: { name: 'Old', petId: 'p9' }, dam: { petId: 'p8' } };
    const remote = { id: 'p', name: 'Noodle II', photoId: 'theirs', sire: { name: 'Big Red', petId: 'their-pet' } };
    expect(withLocalFields('pets', remote, local)).toEqual({ id: 'p', name: 'Noodle II', photoId: 'mine', sire: { name: 'Big Red', petId: 'p9' }, dam: { petId: 'p8' } });
    expect(withLocalFields('pets', remote, undefined)).toEqual({ id: 'p', name: 'Noodle II', sire: { name: 'Big Red' } });
    expect(withLocalFields('vetVisits', { id: 'v', photoIds: ['theirs'] }, { id: 'v', photoIds: ['mine'] })).toEqual({ id: 'v', photoIds: ['mine'] });
    expect(withLocalFields('vetVisits', { id: 'v' }, undefined)).toEqual({ id: 'v', photoIds: [] });
    // Merging and stripping again gives the remote's shared form: nothing to send back.
    expect(sharedJson('pets', withLocalFields('pets', remote, local))).toBe(sharedJson('pets', remote));
  });
});

describe('notices', () => {
  it('describes each kind of new entry', () => {
    const n = (table: Parameters<typeof entryNotice>[0], row: Record<string, unknown>) => entryNotice(table, row, ctx);
    expect(n('feedings', { quantity: 1, foodItem: 'Pinky mouse', outcome: 'ate' })).toEqual({ title: 'Alex fed Noodle', body: '1 Pinky mouse · Ate it' });
    expect(n('feedings', { quantity: 2, foodItem: 'Crickets', outcome: 'refused' })).toEqual({ title: 'Alex offered Noodle food', body: '2 Crickets · Refused' });
    expect(n('regurgitations', { feedingId: 'f' })).toEqual({ title: 'Alex logged a regurgitation for Noodle', body: '' });
    expect(n('poops', { kind: 'runny' })).toEqual({ title: 'Alex logged a poop for Noodle', body: 'Runny' });
    expect(n('sheds', { quality: 'complete' })).toEqual({ title: 'Alex logged a shed for Noodle', body: 'Complete' });
    expect(n('measurements', { weightG: 42, lengthMm: 254 })).toEqual({ title: 'Alex weighed Noodle', body: '42 g · 10 in' });
    expect(n('measurements', { lengthMm: 254 })).toEqual({ title: 'Alex measured Noodle', body: '10 in' });
    expect(n('habitatReadings', { warmC: 31, humidityPct: 55 })).toEqual({ title: 'Alex logged a habitat reading for Noodle', body: 'Warm 88°F · 55%' });
    expect(n('notes', { text: 'Ate slowly' })).toEqual({ title: 'Alex added a note for Noodle', body: 'Ate slowly' });
    expect(n('vetVisits', { clinic: 'Exotic Vets' })).toEqual({ title: 'Alex logged a vet visit for Noodle', body: 'Exotic Vets' });
    expect(n('careCompletions', { taskId: 't1' })).toEqual({ title: 'Alex did Spot clean for Noodle', body: '' });
    expect(n('careCompletions', { taskId: 'gone' })).toEqual({ title: 'Alex ticked off a care task for Noodle', body: '' });
    expect(n('pets', { name: 'Noodle' })).toBeUndefined();
    expect(n('careTasks', { name: 'Mist' })).toBeUndefined();
  });

  it('sends one each up to 3, else one summary', () => {
    const poop = { table: 'poops' as const, row: { kind: 'normal' } };
    expect(buildNotices([poop, poop, poop], ctx)).toHaveLength(3);
    expect(buildNotices([poop, poop, poop, poop, { table: 'careTasks', row: {} }], ctx)).toEqual([{ title: 'Alex logged 4 things for Noodle', body: '' }]);
    expect(buildNotices([{ table: 'pets', row: {} }], ctx)).toEqual([]);
  });

  it('cuts long texts to the server limits without splitting an emoji', () => {
    expect(clip('abcdef', 6)).toBe('abcdef');
    expect(clip('abcdefg', 6)).toBe('abcde…');
    expect(clip('abcd🐍xyz', 6)).toBe('abcd…'); // the snake's two halves stay together
    const long = entryNotice('notes', { text: 'x'.repeat(500) }, { ...ctx, petName: 'N'.repeat(100) })!;
    expect(long.title.length).toBeLessThanOrEqual(80);
    expect(long.body.length).toBeLessThanOrEqual(160);
  });
});

describe('genes and parents (Plan 8)', () => {
  const hypo = [{ name: 'Hypo', level: 'visual' }];
  const lav = [{ name: 'Lavender', level: 'het', percent: 66 }];

  it('shares parents’ genes but not their photos or pet links', () => {
    const pet = {
      id: 'p', genes: hypo,
      sire: { name: 'Big Red', genes: lav, photoId: 'ph1', petId: 'p9' },
      dam: { photoId: 'ph2', petId: 'p8' },
    };
    expect(sharedForm('pets', pet)).toEqual({ id: 'p', genes: hypo, sire: { name: 'Big Red', genes: lav } });
  });

  it('puts this phone’s parent photos and links back, never the other phone’s', () => {
    const local = { id: 'p', sire: { name: 'Old', photoId: 'mine', petId: 'p9' }, dam: { photoId: 'mine2' } };
    const remote = { id: 'p', sire: { name: 'Big Red', photoId: 'theirs' }, dam: { name: 'June', photoId: 'theirs2' } };
    expect(withLocalFields('pets', remote, local)).toEqual({
      id: 'p', sire: { name: 'Big Red', photoId: 'mine', petId: 'p9' }, dam: { name: 'June', photoId: 'mine2' },
    });
    expect(withLocalFields('pets', remote, undefined)).toEqual({ id: 'p', sire: { name: 'Big Red' }, dam: { name: 'June' } });
  });

  it('keeps this phone’s genes when the received pet has none, and takes [] or a list when it has', () => {
    const local = { id: 'p', genes: hypo, sire: { name: 'Red', genes: lav } };
    expect(withLocalFields('pets', { id: 'p', sire: { name: 'Red' } }, local)).toEqual(local);
    expect(withLocalFields('pets', { id: 'p', genes: null, sire: { name: 'Red', genes: null } }, local)).toEqual(local);
    const emptied = { id: 'p', genes: [], sire: { name: 'Red', genes: [] } };
    expect(withLocalFields('pets', emptied, local)).toEqual(emptied);
    const theirs = { id: 'p', genes: lav, sire: { name: 'Red', genes: hypo } };
    expect(withLocalFields('pets', theirs, local)).toEqual(theirs);
  });

  it('keeps a parent’s genes, photo and link when the received pet has no such parent, but not its name or morph', () => {
    const local = { id: 'p', sire: { name: 'Red', morph: 'Amel', genes: lav, photoId: 'mine', petId: 'p9' } };
    expect(withLocalFields('pets', { id: 'p' }, local)).toEqual({ id: 'p', sire: { genes: lav, photoId: 'mine', petId: 'p9' } });
  });

  it('keepLocalGenes changes nothing without a local row', () => {
    const remote = { id: 'p' };
    expect(keepLocalGenes(remote, undefined)).toBe(remote);
  });
});
