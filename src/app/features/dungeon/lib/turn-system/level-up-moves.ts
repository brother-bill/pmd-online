import type { AddMessage } from '../../../../shared/lib/log-line/log-line';
import { movesLearnedAtLevel } from '../progression';
import type { DungeonEntity } from './entity-types';
import { who } from './log-ref';
import type { PPTracker } from './pp-tracker';

/** What learning a move touches besides the entity's own move list. */
export interface LevelUpMoveDeps {
    ppTracker?: Pick<PPTracker, 'addMove' | 'replaceMove'>;
    addMessage: AddMessage;
    /**
     * Keep-4 flow (doc 03 §5): which move to forget for `newMove`, or null
     * to keep the four it has.
     */
    promptMoveReplace(entity: DungeonEntity, newMove: string): Promise<string | null>;
    /** A move went into a NEW slot (the engine keeps the leader's links). */
    onMoveAppended?(entity: DungeonEntity): void;
}

/**
 * The ONE level-up learnset walk (doc 03 §5): every level from
 * `oldLevel + 1` to `newLevel`, each move the species learns there, in
 * order. A move it knows is skipped, a free slot takes it, and a full
 * moveset asks the keep-4 prompt once per move.
 *
 * Every way a level is gained in a dungeon goes through here: experience
 * (`TurnEngine.grantPartyExperience`) and a level-raising item (a Joy Seed,
 * a Golden Seed's five levels at once, through
 * `TurnEngineContext.learnLevelUpMoves`). Before 2026-12-05 the item path
 * raised the stats and learned nothing: a Tentacool fed a Golden Seed went
 * up five levels with the moves of the first (Discord report).
 */
export async function learnLevelUpMoves(
    entity: DungeonEntity,
    oldLevel: number,
    newLevel: number,
    deps: LevelUpMoveDeps,
): Promise<void> {
    for (let level = oldLevel + 1; level <= newLevel; level++) {
        const learned = await movesLearnedAtLevel(entity.speciesName, level);
        for (const moveName of learned) {
            if (entity.moves.includes(moveName)) continue;
            if (entity.moves.length < 4) {
                entity.moves.push(moveName);
                deps.ppTracker?.addMove(entity.id, moveName);
                deps.onMoveAppended?.(entity);
                deps.addMessage('dungeon.log.move.learned', {
                    name: who(entity),
                    move: moveName,
                });
                continue;
            }
            const forget = await deps.promptMoveReplace(entity, moveName);
            if (forget && entity.moves.includes(forget)) {
                entity.moves[entity.moves.indexOf(forget)] = moveName;
                deps.ppTracker?.replaceMove(entity.id, forget, moveName);
                if (entity.isPlayer && 'defaultMoveName' in entity) {
                    // keep the quick-attack binding valid
                    (entity as { defaultMoveName?: string }).defaultMoveName = entity.moves[0];
                }
                deps.addMessage('dungeon.log.move.replaced', {
                    name: who(entity),
                    forgot: forget,
                    move: moveName,
                });
            } else {
                deps.addMessage('dungeon.log.move.kept', { name: who(entity) });
            }
        }
    }
}
