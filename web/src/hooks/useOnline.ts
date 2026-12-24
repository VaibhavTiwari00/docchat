import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/**
 * Whether the browser has a network connection. useSyncExternalStore is React's way to
 * read a value that lives outside React: it subscribes to the browser's online and offline
 * events and re-renders when the value changes. Online only means "a network is
 * connected", not "the API answers", so API errors are still handled on their own.
 */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}
