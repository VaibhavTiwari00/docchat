import { env } from '../../lib/env';
import styles from './AppHeader.module.css';

export function AppHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.bar}>
        <p className={styles.brand}>
          DocChat
          <span className={styles.brandMark} aria-hidden="true">
            [1]
          </span>
        </p>
        {env.useMock && (
          <p
            className={styles.flag}
            title="Answers are made up in your browser; no server is used."
          >
            Mock data
          </p>
        )}
      </div>
    </header>
  );
}
