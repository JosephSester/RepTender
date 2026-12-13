import { useSyncExternalStore } from 'react';
import type { Restore } from '../../db/restore';

/** How long a toast stays up on its own (the feeding toast and the Undo toast). */
export const TOAST_MS = 10_000;

export interface RemindToastState {
  petId: string;
  /** Changes on every show, so the same pet logged twice restarts the timer. */
  id: number;
}

/** Spec Part 1 §1.2: "<Thing> deleted" with Undo. */
export interface UndoToastState {
  message: string;
  restore: Restore;
  /** Changes on every show, so a second delete restarts the timer. */
  id: number;
}

// One toast at a time: both sit in the same spot above the tab bar, so showing one hides the other.
let remind: RemindToastState | null = null;
let undo: UndoToastState | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Called by LogFeedingSheet after a successful save. */
export function showRemindToast(petId: string): void {
  remind = { petId, id: ++seq };
  undo = null;
  emit();
}

export function hideRemindToast(): void {
  if (!remind) return;
  remind = null;
  emit();
}

/** Called by deleteEntry after a delete. Replaces any earlier Undo toast (that delete stays done). */
export function showUndoToast(message: string, restore: Restore): void {
  undo = { message, restore, id: ++seq };
  remind = null;
  emit();
}

/** Hides the Undo toast; with an id, only if that toast is still the one showing. */
export function hideUndoToast(id?: number): void {
  if (!undo || (id !== undefined && undo.id !== id)) return;
  undo = null;
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRemindToast(): RemindToastState | null {
  return useSyncExternalStore(subscribe, () => remind, () => null);
}

export function useUndoToast(): UndoToastState | null {
  return useSyncExternalStore(subscribe, () => undo, () => null);
}
