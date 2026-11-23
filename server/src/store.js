import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * All state lives in one JSON file: { version: 1, devices: { [deviceId]: Device } }, where
 * Device = { subscription, reminders, tz?, sent: { [reminderId]: sentAtMs }, createdAt, updatedAt }.
 * A save writes a temp file and renames it over the old one, so a crash never leaves half a file.
 * Saves run one at a time, in call order; each writes the state as it was when save() was called.
 */
export async function openStore(file, log = () => {}) {
  await mkdir(path.dirname(file), { recursive: true });
  let devices = {};
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    if (typeof parsed?.devices === 'object' && parsed.devices !== null) devices = parsed.devices;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // Unreadable file: keep it for inspection and start empty. Phones re-send everything on their next sync.
      const aside = `${file}.corrupt-${Date.now()}`;
      await rename(file, aside);
      log(`state file unreadable, moved to ${aside}`);
    }
  }

  let queue = Promise.resolve();
  function save() {
    const data = JSON.stringify({ version: 1, devices });
    const run = queue.then(async () => {
      const tmp = `${file}.tmp`;
      await writeFile(tmp, data, { mode: 0o600 });
      await rename(tmp, file);
    });
    queue = run.catch(() => {});
    return run;
  }

  return {
    get: (id) => (Object.hasOwn(devices, id) ? devices[id] : undefined),
    put(id, device) {
      devices[id] = device;
    },
    remove(id) {
      const had = Object.hasOwn(devices, id);
      delete devices[id];
      return had;
    },
    entries: () => Object.entries(devices),
    size: () => Object.keys(devices).length,
    save,
  };
}
