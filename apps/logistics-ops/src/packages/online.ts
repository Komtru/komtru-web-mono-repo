'use client';

// Whether the browser currently has a network. `useSyncExternalStore` rather than an effect that
// sets state: the connection is external state React can subscribe to, and the server snapshot is
// what makes the first paint match the HTML the server sent.
//
// `navigator.onLine` is a floor, not a promise — it says the device has an interface, not that
// Komtru is reachable — so it only ever explains a screen, never decides whether a request is worth
// sending. The request goes out; the answer is the truth.
//
// A copy of `apps/web-app-ui/src/shell/OfflineStatus.tsx`'s hook rather than an import of it: an app
// does not reach into another app's source tree, and the three lines are not worth a package.
import { useSyncExternalStore } from 'react';

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
};

export const useOnline = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    // The server cannot know, and rendering "offline" into the HTML would flash a warning at
    // everyone who is not.
    () => true,
  );
