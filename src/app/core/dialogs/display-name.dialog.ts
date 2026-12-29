import { dialogKey } from '../services/dialog/dialog-key';

export interface DisplayNameDialogData {
    /** The name other players see now: the card's `alias` (a chosen name, or the pseudonym). */
    current: string;
    /** The stored name other players are not shown, when `current` stands in for one. */
    unfit?: string;
}

/** What the dialog stored: the card's new byline. `closed` emits undefined when nothing was sent. */
export interface DisplayNameDialogResult {
    alias: string;
}

/** Display name (`features/settings`, `DisplayNameDialogComponent`). */
export const DISPLAY_NAME_DIALOG = dialogKey<DisplayNameDialogData, DisplayNameDialogResult>('display-name');
