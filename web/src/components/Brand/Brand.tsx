import { shell } from '../../copy';
import styles from './Brand.module.css';

/**
 * The mark (a portrait page with one highlighted line) and the plain wordmark. It is not a
 * heading: each screen has its own h1.
 */
export function Brand() {
  return (
    <span className={styles.brand}>
      <svg
        className={styles.mark}
        viewBox="0 0 20 28"
        width="20"
        height="28"
        aria-hidden="true"
        focusable="false"
      >
        <rect
          x="0.75"
          y="0.75"
          width="18.5"
          height="26.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <rect className={styles.line} x="4" y="6" width="12" height="1" />
        <rect className={styles.highlight} x="3.5" y="10.5" width="13" height="3" />
        <rect className={styles.line} x="4" y="17" width="12" height="1" />
        <rect className={styles.line} x="4" y="21" width="8" height="1" />
      </svg>
      <span className={styles.wordmark}>{shell.wordmark}</span>
    </span>
  );
}
