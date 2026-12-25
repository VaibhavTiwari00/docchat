import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const distanceFromBottom = () =>
  document.documentElement.scrollHeight - window.innerHeight - window.scrollY;

const scrollToEnd = () => window.scrollTo({ top: document.documentElement.scrollHeight });

/**
 * Keeps the page scrolled to the newest text while it grows, unless the reader has
 * scrolled up to read something: then it stays put and `away` turns true, so a button can
 * offer the way back. A layout effect runs after React updates the page but before the
 * browser paints it, so new text never flashes below the fold first. With nothing to show
 * yet it leaves the page alone, so an empty chat opens at the top.
 */
export function useStickToBottom(content: readonly unknown[], threshold = 80) {
  const stick = useRef(true);
  const [away, setAway] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const atBottom = distanceFromBottom() <= threshold;
      stick.current = atBottom;
      setAway(!atBottom);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [threshold]);

  useLayoutEffect(() => {
    if (stick.current && content.length > 0) scrollToEnd();
  }, [content]);

  const toBottom = useCallback(() => {
    stick.current = true;
    setAway(false);
    scrollToEnd();
  }, []);

  return { away, toBottom };
}
