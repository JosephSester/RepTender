import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET, formatCode, isShareId, isToken, normalizeCode, SHARE_LIMITS, SHARE_TABLES, validateCreate, validateJoin,
  validateSync,
} from '../src/shareValidate.js';
import { ValidationError } from '../src/validate.js';

const DEVICE = '0123456789abcdef0123456789abcdef';
const row = (id, extra = {}) => ({ id, petId: 'p1', ...extra });

describe('codes, ids and tokens', () => {
  it('has 31 unambiguous symbols', () => {
    expect(CODE_ALPHABET).toHaveLength(31);
    expect(CODE_ALPHABET).not.toMatch(/[01ILO]/);
  });

  it('reads a code case-insensitively, ignoring spaces and dashes', () => {
    expect(normalizeCode('NBK4-H7PQ')).toBe('NBK4H7PQ');
    expect(normalizeCode(' nbk4 h7pq ')).toBe('NBK4H7PQ');
    expect(normalizeCode('nb-k4-h7-pq')).toBe('NBK4H7PQ');
    expect(normalizeCode('NBK4-H7P')).toBeUndefined(); // 7 symbols
    expect(normalizeCode('NBK4-H7PO')).toBeUndefined(); // O is not a code symbol
    expect(normalizeCode(12345678)).toBeUndefined();
    expect(normalizeCode('N'.repeat(33))).toBeUndefined();
    expect(formatCode('NBK4H7PQ')).toBe('NBK4-H7PQ');
  });

  it('checks share ids and tokens strictly', () => {
    expect(isShareId(DEVICE)).toBe(true);
    expect(isShareId('A'.repeat(32))).toBe(false);
    expect(isToken('a'.repeat(43))).toBe(true);
    expect(isToken('a'.repeat(42))).toBe(false);
    expect(isToken(`${'a'.repeat(42)}=`)).toBe(false);
  });
});

describe('validateCreate', () => {
  it('trims the names and keeps a device link', () => {
    expect(validateCreate({ name: ' Dad ', petName: 'Noodle', species: 'Corn Snake', pushDeviceId: DEVICE })).toEqual({
      name: 'Dad', petName: 'Noodle', species: 'Corn Snake', pushDeviceId: DEVICE,
    });
    expect(validateCreate({ name: 'Dad', petName: 'Noodle', pushDeviceId: null })).toEqual({
      name: 'Dad', petName: 'Noodle', species: '', pushDeviceId: undefined,
    });
  });

  it('refuses blank or long names and bad device ids', () => {
    expect(() => validateCreate({ name: ' ', petName: 'Noodle', species: '' })).toThrow(ValidationError);
    expect(() => validateCreate({ name: 'x'.repeat(31), petName: 'Noodle', species: '' })).toThrow('name must be 1 to 30 characters');
    expect(() => validateCreate({ name: 'Dad', petName: 'x'.repeat(61), species: '' })).toThrow(ValidationError);
    expect(() => validateCreate({ name: 'Dad', petName: 'Noodle', species: 'x'.repeat(61) })).toThrow(ValidationError);
    expect(() => validateCreate({ name: 'Dad', petName: 'Noodle', species: '', pushDeviceId: 'nope' })).toThrow('pushDeviceId is not valid');
    expect(() => validateCreate([])).toThrow('body must be a JSON object');
  });
});

it('validateJoin keeps the raw code for the route to check', () => {
  expect(validateJoin({ code: 'nbk4 h7pq', name: 'Alex' })).toEqual({ code: 'nbk4 h7pq', name: 'Alex', pushDeviceId: undefined });
  expect(() => validateJoin({ code: 5, name: 'Alex' })).toThrow('code is not valid');
  expect(() => validateJoin({ code: 'NBK4H7PQ', name: '' })).toThrow(ValidationError);
});

describe('validateSync', () => {
  it('accepts rows, tombstones, notices and a device link', () => {
    const body = {
      since: 3,
      changes: [{ table: 'feedings', id: 'f-1', row: row('f-1') }, { table: 'poops', id: 'p_2', row: null }],
      notices: [{ title: 'Alex fed Noodle', body: '1 Pinky mouse · Ate it' }, { title: 'Alex logged a poop for Noodle' }],
      pushDeviceId: null,
    };
    expect(validateSync(body)).toEqual({
      since: 3,
      changes: body.changes,
      notices: [body.notices[0], { title: 'Alex logged a poop for Noodle', body: '' }],
      pushDeviceId: null,
    });
    expect(validateSync({ since: 0, changes: [] })).toEqual({ since: 0, changes: [], notices: [], pushDeviceId: undefined });
  });

  it('refuses what the server does not understand', () => {
    const ok = { table: 'feedings', id: 'f1', row: row('f1') };
    const bad = (body) => () => validateSync({ since: 0, changes: [], ...body });
    expect(bad({ since: -1 })).toThrow('since is not valid');
    expect(bad({ since: 1.5 })).toThrow('since is not valid');
    expect(bad({ changes: 'x' })).toThrow('changes must be a list');
    expect(bad({ changes: [{ ...ok, table: 'photos' }] })).toThrow('changes[0].table is not valid');
    expect(bad({ changes: [{ ...ok, table: 'settings' }] })).toThrow('changes[0].table is not valid');
    expect(bad({ changes: [{ ...ok, id: 'a b' }] })).toThrow('changes[0].id is not valid');
    expect(bad({ changes: [{ ...ok, id: 'x'.repeat(65) }] })).toThrow('changes[0].id is not valid');
    expect(bad({ changes: [{ ...ok, row: row('other') }] })).toThrow('changes[0].row is not valid');
    expect(bad({ changes: [{ ...ok, row: [] }] })).toThrow('changes[0].row is not valid');
    expect(bad({ changes: [{ ...ok, row: row('f1', { notes: 'x'.repeat(SHARE_LIMITS.maxRowBytes) }) }] })).toThrow('changes[0].row is too large');
    expect(bad({ changes: Array.from({ length: 501 }, () => ok) })).toThrow('at most 500 changes');
    expect(bad({ notices: [{ title: ' ' }] })).toThrow('notices[0].title is not valid');
    expect(bad({ notices: [{ title: 'x'.repeat(81) }] })).toThrow('notices[0].title is not valid');
    expect(bad({ notices: [{ title: 'Hi', body: 'x'.repeat(161) }] })).toThrow('notices[0].body is not valid');
    expect(bad({ notices: Array.from({ length: 4 }, () => ({ title: 'Hi' })) })).toThrow('at most 3 notices');
    expect(bad({ pushDeviceId: 'x' })).toThrow('pushDeviceId is not valid');
  });

  it('knows the shared tables', () => {
    expect(SHARE_TABLES).toEqual([
      'pets', 'feedings', 'regurgitations', 'sheds', 'poops', 'measurements', 'habitatReadings', 'notes', 'vetVisits',
      'careTasks', 'careCompletions',
    ]);
  });
});
