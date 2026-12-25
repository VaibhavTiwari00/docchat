import { shell } from '../../copy';
import styles from './RailDocument.module.css';

interface Props {
  name: string;
  /** Unknown (null) for some text files: then no count is shown. */
  pages?: number | null;
  status: 'reading' | 'ready';
}

/** The open document in the rail or top bar: its name, page count and whether it is ready. */
export function RailDocument({ name, pages, status }: Props) {
  return (
    <section className={styles.document} aria-label={shell.document}>
      <p className={styles.name}>{name}</p>
      <p className={styles.meta}>
        {pages != null && <span className={styles.pages}>{shell.pages(pages)}</span>}
        <span>{status === 'reading' ? shell.statusReading : shell.statusReady}</span>
      </p>
    </section>
  );
}
