import { dialogKey } from '../services/dialog/dialog-key';

/**
 * Which board a story quest is posted on (`StoryQuestDef.board`), and which
 * board a dialog is (`BulletinBoardDialogData.board`): the square's, or a
 * place's own (doc 71 §15 item 16, Kirlia's at Lastlight).
 */
export type QuestBoardId = 'square' | 'lastlight';

/** What the gate passes when it opens the board for one posting (doc 69 G4). */
export interface BulletinBoardDialogData {
    readonly tab?: 'daily' | 'accepted';
    /** The posting's mission id: the cursor starts on it. */
    readonly missionId?: string;
    /**
     * A region map's board (doc 68 §5): only the postings whose dungeon is in
     * this region (`placementFor(dungeonId).regionId`), under the region's
     * name. Absent: the square's board, with everything on it.
     */
    readonly regionId?: string;
    /**
     * A place's own quest board (doc 71 §15 item 16): only the story quests
     * homed there (`StoryQuestDef.board`), open and accepted, under the
     * place's own title. No daily missions, rescues, expeditions or notices.
     * Absent, or `square`: the square's board.
     */
    readonly board?: QuestBoardId;
}

/** The bulletin board (`features/town`, `BulletinBoardDialogComponent`). No data: the board as the square opens it. */
export const BULLETIN_BOARD_DIALOG = dialogKey<BulletinBoardDialogData | undefined>('bulletin-board');
