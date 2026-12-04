import { dialogKey } from '../services/dialog/dialog-key';

/**
 * Which door onto storage this is (doc 58 §3.2). `kangaskhan` is the town
 * counter, which reaches every row under every limit. `home` is a chest in
 * the player's own house: a second door onto the SAME rows, showing only the
 * home limit's and the materials shelf's (`BASE_CATEGORIES` — furniture,
 * materials, tools; `HOME_CHEST_POOLS`), with no travelling-Pokémon tab and
 * a bag side that only takes home items.
 */
export type StorageScope = 'kangaskhan' | 'home';

/** What a caller may pass. No data at all is Kangaskhan's counter. */
export interface StorageDialogData {
    scope?: StorageScope;
}

/** The storage dialog (`features/town`, `StorageDialogComponent`). */
export const STORAGE_DIALOG = dialogKey<StorageDialogData | undefined>('storage');
