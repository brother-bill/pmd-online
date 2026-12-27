import { dialogKey } from '../services/dialog/dialog-key';

/**
 * Where the lantern dialog opens (doc 92 §2.5):
 *
 * - `wall`: the wall panel, opened at the wall on the Landing: every lantern it shows,
 *   as text, and **Write your lantern** once a game day.
 * - `pick`: straight into the picker, from Whiscash's offer after a festival
 *   scene; closing it writes nothing.
 */
export interface LanternDialogData {
    readonly mode: 'wall' | 'pick';
}

/**
 * The lantern wall's panel and picker (`features/story`,
 * `LanternDialogComponent`), opened by the Landing: at the wall, and at the
 * festival offer (`features/town`). Closes with the word the player wrote,
 * or null when they wrote nothing.
 */
export const LANTERN_DIALOG = dialogKey<LanternDialogData, string | null>('lantern');
