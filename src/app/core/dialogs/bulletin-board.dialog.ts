import { dialogKey } from '../services/dialog/dialog-key';

/** What the gate passes when it opens the board for one posting (doc 69 G4). */
export interface BulletinBoardDialogData {
    readonly tab?: 'daily' | 'accepted';
    /** The posting's mission id: the cursor starts on it. */
    readonly missionId?: string;
}

/** The bulletin board (`features/town`, `BulletinBoardDialogComponent`). No data: the board as the square opens it. */
export const BULLETIN_BOARD_DIALOG = dialogKey<BulletinBoardDialogData | undefined>('bulletin-board');
