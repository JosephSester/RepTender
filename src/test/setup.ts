import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { hideRemindToast, hideUndoToast } from '../features/reminders/toastStore';

afterEach(() => {
  cleanup();
  // The toasts are module state: never leak one into the next test (after cleanup, so nothing re-renders).
  hideRemindToast();
  hideUndoToast();
});

// jsdom has no matchMedia; ThemeSync and the theme helpers need it.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    }) as unknown as MediaQueryList;
}
