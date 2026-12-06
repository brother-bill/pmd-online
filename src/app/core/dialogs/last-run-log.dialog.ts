import { dialogKey } from '../services/dialog/dialog-key';

/**
 * The Last Expedition page (`features/dungeon`, `LastRunLogDialogComponent`):
 * the previous run's combat log, read back in town. The Team Log opens it
 * over itself (owner 2026-12-06: it left the Tab menu's Team page), so
 * closing it lands back on the Team Log.
 */
export const LAST_RUN_LOG_DIALOG = dialogKey<undefined, void>('last-run-log');
