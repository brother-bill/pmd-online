import { vi } from 'vitest';

// The level-up walk's imports reach EventBus, which wraps a Phaser
// EventEmitter; the real bundle can't boot under jsdom, so the package is
// the ONE shared stub (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { levelUpLearnset } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity } from '../turn-system/entity-types';
import { isMoveImplemented } from '../turn-system/move-support';
import { learnLevelUpMoves, relearnableMoves, type LevelUpMoveDeps } from './move-learn';

/**
 * The switch to modern level-up lists (#6785) takes nothing away.
 *
 * A save from before it can hold a move only the Explorers of Sky table
 * taught: that table gave Charmander Dragon Rage at 16, where Scarlet/Violet
 * gives it Dragon Breath at 12. (Fire Fang, the first example the ticket
 * reached for, is on both lists: Explorers at 25, Scarlet/Violet at 17.)
 * Nothing strips such a move. A roster entry's moves are what the dungeon
 * fights with when it has any (`dungeon.scene.ts` builds an ally from
 * `entry.moves` before it asks `getDefaultMoveset`), the level-up walk only
 * adds or swaps the move the player picks, and the relearner only offers.
 * What changes is what is OFFERED: the relearner's stock is the modern list.
 */

const LEGACY_MOVE = 'Dragon Rage';
const SAVED_MOVES = ['Scratch', 'Growl', 'Ember', LEGACY_MOVE];

function savedCharmander(): DungeonEntity {
    return {
        id: 'player',
        speciesName: 'Charmander',
        moves: [...SAVED_MOVES],
        isPlayer: true,
    } as unknown as DungeonEntity;
}

function deps(forget: string | null): LevelUpMoveDeps & { asked: string[] } {
    const asked: string[] = [];
    return {
        asked,
        addMessage: () => undefined,
        promptMoveReplace: (_entity, move) => {
            asked.push(move);
            return Promise.resolve(forget);
        },
    };
}

describe('a saved Charmander keeps its Explorers-only move (#6785)', () => {
    it('holds a move only the Explorers table taught', async () => {
        // That table (Dragon Rage at 16) was deleted in #6785 part 5; the
        // modern list has no Dragon Rage, and the engine still runs it.
        expect((await levelUpLearnset('Charmander')).map(([, move]) => move)).not.toContain(LEGACY_MOVE);
        expect(isMoveImplemented(LEGACY_MOVE)).toBe(true);
    });

    it('keeps it through level-ups when the player keeps their four', async () => {
        const charmander = savedCharmander();
        const step = deps(null);
        await learnLevelUpMoves(charmander, 16, 20, step);
        // Fire Fang at 17 and Slash at 20, each asked about once.
        expect(step.asked).toEqual(['Fire Fang', 'Slash']);
        expect(charmander.moves).toEqual(SAVED_MOVES);
    });

    it('keeps it when the player gives up another move', async () => {
        const charmander = savedCharmander();
        await learnLevelUpMoves(charmander, 16, 17, deps('Growl'));
        expect(charmander.moves).toEqual(['Scratch', 'Fire Fang', 'Ember', LEGACY_MOVE]);
    });

    it('is offered modern moves only by the relearner', async () => {
        const offered = await relearnableMoves('Charmander', 20);
        const modern = (await levelUpLearnset('Charmander'))
            .filter(([level]) => level <= 20)
            .map(([, move]) => move)
            .filter(move => isMoveImplemented(move));
        expect(offered).toEqual([...new Set(modern)]);
        expect(offered).not.toContain(LEGACY_MOVE);
        expect(offered).toContain('Dragon Breath');
    });
});
