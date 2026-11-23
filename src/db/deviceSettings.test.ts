import { beforeEach, expect, it } from 'vitest';
import { resetDb } from './db';
import { deviceSettings, getSettings, updateSettings, withoutDeviceSettings } from './settings';
import { createBackup, parseBackup, restoreBackup } from './backup';
import type { Settings } from '../domain/types';

const now = new Date(2026, 10, 22, 9, 0);
const PHONE_A = 'a'.repeat(32);
const PHONE_B = 'b'.repeat(32);

beforeEach(async () => {
  await resetDb();
});

it('splits the push fields from the other settings', () => {
  const s: Settings = { id: 'settings', theme: 'dark', tempUnit: 'C', weightUnit: 'g', lengthUnit: 'cm', pushDeviceId: PHONE_A, pushEnabled: true };
  expect(withoutDeviceSettings(s)).toEqual({ id: 'settings', theme: 'dark', tempUnit: 'C', weightUnit: 'g', lengthUnit: 'cm' });
  expect(deviceSettings(s)).toEqual({ pushDeviceId: PHONE_A, pushEnabled: true });
  expect(deviceSettings(undefined)).toEqual({});
  expect(Object.keys(deviceSettings({ ...s, pushDeviceId: undefined, pushEnabled: undefined }))).toEqual([]);
});

it('stores the push fields in the settings row (no schema change)', async () => {
  await updateSettings({ pushDeviceId: PHONE_A, pushEnabled: true });
  expect(await getSettings()).toMatchObject({ theme: 'auto', pushDeviceId: PHONE_A, pushEnabled: true });
});

it('leaves the push fields out of a backup', async () => {
  await updateSettings({ theme: 'dark', pushDeviceId: PHONE_A, pushEnabled: true });
  const backup = await createBackup(now);
  expect(backup.tables.settings).toEqual([expect.objectContaining({ theme: 'dark' })]);
  expect(backup.tables.settings[0]).not.toHaveProperty('pushDeviceId');
  expect(backup.tables.settings[0]).not.toHaveProperty('pushEnabled');
  expect(await getSettings()).toMatchObject({ pushDeviceId: PHONE_A, pushEnabled: true }); // the database keeps them
});

it("keeps this phone's push settings on restore and ignores any in the file", async () => {
  await updateSettings({ theme: 'dark' });
  const backup = await createBackup(now);
  backup.tables.settings[0] = { ...backup.tables.settings[0], pushDeviceId: PHONE_B, pushEnabled: false }; // a hand-made file
  await updateSettings({ theme: 'light', pushDeviceId: PHONE_A, pushEnabled: true });
  await restoreBackup(parseBackup(JSON.stringify(backup)));
  expect(await getSettings()).toMatchObject({ theme: 'dark', pushDeviceId: PHONE_A, pushEnabled: true, lastBackupAt: now.toISOString() });
});

it('restores without push settings on a phone that never turned notifications on', async () => {
  await updateSettings({ pushDeviceId: PHONE_B, pushEnabled: true });
  const backup = await createBackup(now);
  await resetDb();
  await restoreBackup(parseBackup(JSON.stringify(backup)));
  const settings = await getSettings();
  expect(settings).not.toHaveProperty('pushDeviceId');
  expect(settings).not.toHaveProperty('pushEnabled');
});
