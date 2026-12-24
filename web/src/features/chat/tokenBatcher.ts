const nextFrame: (callback: () => void) => number =
  typeof requestAnimationFrame === 'function'
    ? (callback) => requestAnimationFrame(callback)
    : (callback) => setTimeout(callback, 16);
const cancelFrame = (id: number) =>
  typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id);

/**
 * Collects streamed tokens and hands them over at most once per animation frame. Tokens can
 * arrive many times a frame; updating React state for each one would re-render the answer
 * just as often for no visible gain. One update per frame (about 60 a second) looks the
 * same to people and costs far less, so typing stays smooth on slow phones.
 */
export function createTokenBatcher(onFlush: (text: string) => void) {
  let pending = '';
  let frame = 0;

  const flush = () => {
    if (frame) cancelFrame(frame);
    frame = 0;
    if (!pending) return;
    const text = pending;
    pending = '';
    onFlush(text);
  };

  return {
    add(text: string) {
      pending += text;
      if (!frame) frame = nextFrame(flush);
    },
    /** Hands over what is waiting now, before an event that must come after it. */
    flush,
    /** Drops what is waiting. */
    cancel() {
      if (frame) cancelFrame(frame);
      frame = 0;
      pending = '';
    },
  };
}
