/**
 * True on a touch screen, where the main pointer is a finger. Focusing a text field there
 * opens the on-screen keyboard, which covers what the reader should see first, so code
 * that moves focus for keyboard users checks this before it focuses a field.
 * Without matchMedia, as in tests, it counts as mouse and keyboard.
 */
export const isTouch = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
