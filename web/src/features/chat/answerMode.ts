import { useCallback, useState } from 'react';
import { askModeSchema, type AskMode } from '../../api/types';
import { loadLocal, saveLocal } from '../../lib/storage';

const KEY = 'docchat.mode';

/** The answer mode chosen last time, or "simple" when none (or nothing valid) is saved. */
export const loadMode = (): AskMode => loadLocal(KEY, askModeSchema) ?? 'simple';

export const saveMode = (mode: AskMode) => saveLocal(KEY, mode);

/** The answer mode, remembered in this browser across visits. */
export function useAnswerMode() {
  const [mode, setMode] = useState<AskMode>(loadMode);
  const change = useCallback((next: AskMode) => {
    setMode(next);
    saveMode(next);
  }, []);
  return [mode, change] as const;
}
