import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Unmount what each test rendered and forget what it saved, so tests cannot see each other.
afterEach(() => {
  cleanup();
  if (typeof window !== 'undefined') {
    sessionStorage.clear();
    localStorage.clear();
  }
});

if (typeof window !== 'undefined') {
  // jsdom has no layout, so it does not implement scrolling: make it a no-op.
  window.scrollTo = () => {};
}
