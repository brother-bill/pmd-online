import type { MoveUser } from '../../shared/lib/pokemon-data';
import { dialogKey } from '../services/dialog/dialog-key';

/** The keep-4 prompt's question: who, the move offered, and the four it knows. */
export interface MoveReplaceData {
    speciesName: string;
    newMove: string;
    currentMoves: string[];
    /** Who it is as the user of these moves: its forme can change a move's type (Ivy Cudgel's mask). */
    user?: MoveUser;
    /**
     * The four are the roster member's own, asked about while a Pit copy
     * learns the move (`DungeonScene.stageRosterTeach`): the body says the
     * choice is what the Pokémon keeps after the Pit.
     */
    home?: boolean;
}

/**
 * The keep-4 move prompt (`features/dungeon`, `MoveReplaceDialogComponent`,
 * doc 03 §5): pick a move to forget for the new one, or keep the set.
 * Closes with the forgotten move's name, or null to learn nothing. The
 * dungeon opens it for a level-up or a TM; the town's item use opens it for
 * a TM used from the bag or storage.
 */
export const MOVE_REPLACE_DIALOG = dialogKey<MoveReplaceData, string | null>('move-replace');
