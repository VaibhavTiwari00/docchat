import styles from './App.module.css';
import { AppHeader } from './components/AppHeader/AppHeader';
import { UploadScreen } from './features/upload/UploadScreen';

export function App() {
  return (
    <div className={styles.app}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <AppHeader />
      <main id="main" className={styles.main} tabIndex={-1}>
        <UploadScreen />
      </main>
    </div>
  );
}
