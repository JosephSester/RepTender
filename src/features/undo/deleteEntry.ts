import { nothingToRestore, type Restore } from '../../db/restore';
import { showUndoToast } from '../reminders/toastStore';

/** What the Undo toast calls each kind of entry: "<name> deleted". */
export const ENTRY_NAME = {
  feeding: 'Feeding',
  poop: 'Poop',
  shed: 'Shed',
  measurement: 'Weight & length entry',
  reading: 'Habitat reading',
  note: 'Note',
  vetVisit: 'Vet visit',
} as const;

export type EntryKind = keyof typeof ENTRY_NAME;

/**
 * Spec Part 1 §1.2: deletes at once (no "Are you sure?") and shows "<Thing> deleted" with Undo.
 * A delete that found nothing (a double tap on a row that is already gone) shows no toast, so the
 * first delete's Undo stays. A failed delete shows an alert instead of failing silently (spec §11).
 * Resolves true when the entry was deleted (or was already gone).
 */
export async function deleteEntry(kind: EntryKind, remove: () => Promise<Restore>): Promise<boolean> {
  let restore: Restore;
  try {
    restore = await remove();
  } catch {
    window.alert('Could not delete. Please try again.');
    return false;
  }
  if (restore !== nothingToRestore) showUndoToast(`${ENTRY_NAME[kind]} deleted`, restore);
  return true;
}
