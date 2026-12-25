import { useOnline } from '../../hooks/useOnline';
import styles from './OfflineBanner.module.css';

/**
 * Says so when the browser goes offline. The status region stays in the page even when
 * empty: screen readers announce changes inside a live region they already know about,
 * but may miss one that appears together with its text.
 */
export function OfflineBanner() {
  const online = useOnline();
  return (
    <div role="status">
      {!online && (
        <p className={styles.banner}>
          You’re offline. DocChat will carry on when the connection is back.
        </p>
      )}
    </div>
  );
}
