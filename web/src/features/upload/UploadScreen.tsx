import type { CSSProperties } from 'react';
import { cx } from '../../lib/cx';
import { env } from '../../lib/env';
import styles from './UploadScreen.module.css';

/** Sets an element's turn in the staggered page-load reveal (.reveal in base.css). */
const turn = (i: number) => ({ '--i': i }) as CSSProperties;

export function UploadScreen() {
  return (
    <div className={styles.screen}>
      <section className={styles.intro} aria-labelledby="upload-title">
        <p className={cx(styles.kicker, 'reveal')} style={turn(0)}>
          Grounded answers · page citations
        </p>
        <h1 id="upload-title" className={cx(styles.title, 'reveal')} style={turn(1)}>
          Ask your documents. <em>Check</em> every answer.
        </h1>
        <p className={cx(styles.lede, 'reveal')} style={turn(2)}>
          Upload a PDF or text file and ask questions in plain language. Every answer cites the
          pages it came from, so you can verify it in seconds.
        </p>
        <p className={cx(styles.note, 'reveal')} style={turn(3)}>
          <strong>Public demo.</strong> Your file is sent to third-party AI services to index and
          answer it. Don&rsquo;t upload anything private or confidential.
        </p>
      </section>

      <aside className={styles.notes} aria-labelledby="how-title">
        <h2 id="how-title" className={cx(styles.notesTitle, 'reveal')} style={turn(4)}>
          How it works
        </h2>
        <ol className={styles.steps} role="list">
          <li className={cx(styles.step, 'reveal')} style={turn(5)}>
            <span className={styles.stepNumber} aria-hidden="true">
              01
            </span>
            <h3 className={styles.stepTitle}>Upload</h3>
            <p className={styles.stepText}>A PDF or .txt file, up to {env.maxUploadMb} MB.</p>
          </li>
          <li className={cx(styles.step, 'reveal')} style={turn(6)}>
            <span className={styles.stepNumber} aria-hidden="true">
              02
            </span>
            <h3 className={styles.stepTitle}>Indexing</h3>
            <p className={styles.stepText}>
              DocChat splits the text into passages and indexes what each one means. This takes a
              few seconds.
            </p>
          </li>
          <li className={cx(styles.step, 'reveal')} style={turn(7)}>
            <span className={styles.stepNumber} aria-hidden="true">
              03
            </span>
            <h3 className={styles.stepTitle}>Ask</h3>
            <p className={styles.stepText}>
              Answers cite their sources like <span className={styles.cite}>[1]</span>. Open a
              citation to read the passage and its page.
            </p>
          </li>
        </ol>
      </aside>
    </div>
  );
}
