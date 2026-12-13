import { useEffect, useRef, useState } from 'react';
import { hideUndoToast, TOAST_MS, useUndoToast } from '../reminders/toastStore';

/** Spec Part 1 §1.2: "<Thing> deleted" with Undo for TOAST_MS. Rendered by AppShell, above any open sheet. */
export default function UndoToast() {
  const toast = useUndoToast();
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);

  const toastId = toast?.id;
  useEffect(() => setError(undefined), [toastId]); // a new toast starts without the last toast's error

  useEffect(() => {
    if (toastId === undefined || restoring) return;
    const id = window.setTimeout(() => hideUndoToast(toastId), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toastId, restoring]);

  if (!toast) return null;

  const undo = async () => {
    if (inFlight.current) return; // a double tap must not run the restore twice
    inFlight.current = true;
    setRestoring(true);
    setError(undefined);
    try {
      await toast.restore();
      hideUndoToast(toast.id);
    } catch {
      setError('Couldn’t undo. Please try again.');
    } finally {
      inFlight.current = false;
      setRestoring(false);
    }
  };

  return (
    <div className="toast" role="status" aria-label={toast.message}>
      <div className="grow">
        <b>{toast.message}</b>
        {error && <div role="alert" className="toast-sub">{error}</div>}
      </div>
      <button type="button" className="btn" disabled={restoring} onClick={undo}>
        Undo
      </button>
      <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => hideUndoToast(toast.id)}>
        ✕
      </button>
    </div>
  );
}
