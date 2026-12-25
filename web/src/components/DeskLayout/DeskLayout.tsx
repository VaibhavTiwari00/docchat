import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import styles from './DeskLayout.module.css';

interface Props {
  /** The rail on desktop, the top bar below 1100px: brand, document and chat actions. */
  rail: ReactNode;
  children: ReactNode;
  /** The sources panel. On desktop it is a sticky column; below that it shows itself. */
  aside?: ReactNode;
}

/**
 * The reading desk: rail, page and sources side by side on desktop, a top bar over one
 * column below 1100px. The window scrolls, never an inner container, because the chat's
 * stick-to-bottom behaviour follows the window.
 */
export function DeskLayout({ rail, children, aside }: Props) {
  return (
    <div className={cx(styles.desk, aside != null && styles.withAside)}>
      <header className={styles.rail}>{rail}</header>
      <main id="main" className={styles.main} tabIndex={-1}>
        {children}
      </main>
      {aside != null && <div className={styles.aside}>{aside}</div>}
    </div>
  );
}
