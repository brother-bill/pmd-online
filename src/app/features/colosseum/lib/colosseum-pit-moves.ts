import { getPMDMove, pmdGenerations } from '../../../shared/lib/pokemon-data';
import { EnemyAI } from '../../dungeon/lib/turn-system/enemy-ai';
import { COLOSSEUM_IDLE_MOVES } from '../config/colosseum.config';

/**
 * What a move is worth in the pit (doc 64 §2.3): the rules the offline bank
 * builder (`colosseum-generator.ts`) and the app both ask, in a file of their
 * own so the app never pulls the builder in.
 */

/**
 * Could the pit's AI ever pick this move? `EnemyAI.mayChoose`, less the
 * moves the bank's probe never saw picked (`COLOSSEUM_IDLE_MOVES`).
 */
export function pitMoveUsable(move: string): boolean {
    return EnemyAI.mayChoose(move) && !COLOSSEUM_IDLE_MOVES.has(move);
}

/** Does this move do damage? A name the dex lacks reads as Tackle here (`getPMDMove`), so ask `pitMoveKnown` first. */
export function pitMoveDamages(move: string): boolean {
    try {
        return getPMDMove(move).category !== 'Status';
    } catch {
        return false;
    }
}

/** Does any generation `getPMDMove` reads know this move? */
export function pitMoveKnown(move: string): boolean {
    for (const gen of [9, 8, 7, 6, 5, 4, 3] as const) if (pmdGenerations.get(gen).moves.get(move)) return true;
    return false;
}
