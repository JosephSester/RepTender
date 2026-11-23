import type { Settings } from '../domain/types';
import { db, DEFAULT_SETTINGS } from './db';

/** Settings that belong to this phone rather than to the pet data (the push device). */
export type DeviceSettings = Pick<Settings, 'pushDeviceId' | 'pushEnabled'>;

/**
 * A copy without the push fields. Backups leave them out: restored on another phone, the device id would make
 * both phones share (and overwrite) one entry on the push server, and "on" would be wrong without a subscription.
 */
export function withoutDeviceSettings(s: Settings): Settings {
  const { pushDeviceId: _id, pushEnabled: _on, ...rest } = s;
  return rest;
}

/** Just the push fields that are set (a restore keeps this phone's own). */
export function deviceSettings(s: Settings | undefined): DeviceSettings {
  const out: DeviceSettings = {};
  if (s?.pushDeviceId !== undefined) out.pushDeviceId = s.pushDeviceId;
  if (s?.pushEnabled !== undefined) out.pushEnabled = s.pushEnabled;
  return out;
}

export async function getSettings(): Promise<Settings> {
  return (await db.settings.get('settings')) ?? DEFAULT_SETTINGS;
}

/** Read-modify-write in one transaction, so quick taps on different pickers never undo each other. */
export async function updateSettings(patch: Partial<Omit<Settings, 'id'>>): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const current = await getSettings();
    await db.settings.put({ ...current, ...patch, id: 'settings' });
  });
}
