import { getPMDMove } from './pmd-move-adapter';
import { PMD_MOVE_DESCRIPTIONS } from './pmd-move-descriptions';
import type { PMDMoveRange } from './pmd-types';

/**
 * A description is held to the move the engine actually builds: whatever
 * reach a line promises (one foe in reach, a target from range, every foe
 * next to the user, the whole room) must be the range `getPMDMove` resolves.
 * The move panel prints the range too, so a line that disagrees with it
 * tells the player two different things.
 */
const REACH: readonly { says: RegExp; ranges: readonly PMDMoveRange[] }[] = [
    {
        says: /every (foe|other Pokémon|teammate) (in the room|on the floor)/,
        ranges: ['room', 'floor'],
    },
    { says: /next to (the user|it)\b/, ranges: ['around-1'] },
    { says: /within two tiles/, ranges: ['around-2'] },
    { says: /as far as two tiles away/, ranges: ['front-2'] },
    {
        says: /from range|down a straight line/,
        ranges: ['front-10', 'front-10-piercing', 'front-endlessly'],
    },
    {
        says: /^(Hits|Strikes|Kicks) the target\b/,
        ranges: ['front-1', 'front-1-wide', 'front-area'],
    },
];

describe('pmd-move-descriptions: each line matches the engine', () => {
    it('promises only the reach the engine gives the move', () => {
        const wrong: string[] = [];
        for (const [id, text] of Object.entries(PMD_MOVE_DESCRIPTIONS)) {
            const range = getPMDMove(id).range;
            const claim = REACH.find(r => r.says.test(text));
            if (claim && !claim.ranges.includes(range)) wrong.push(`${id} (${range}): ${text}`);
        }
        expect(wrong).toEqual([]);
    });

    it('says "the target" only of a move that reaches one Pokémon at a time', () => {
        const AREA: readonly PMDMoveRange[] = ['around-1', 'around-2', 'room', 'floor'];
        const wrong = Object.entries(PMD_MOVE_DESCRIPTIONS)
            .filter(
                ([id, text]) =>
                    /\b(the|a) target\b/.test(text) && AREA.includes(getPMDMove(id).range),
            )
            .map(([id]) => id);
        expect(wrong).toEqual([]);
    });

    it('says "every foe" only of a move aimed at foes, and "every other Pokémon" only of one that hits both sides', () => {
        const wrong = Object.entries(PMD_MOVE_DESCRIPTIONS)
            .filter(([id, text]) => {
                const target = getPMDMove(id).target;
                // A self move (Metal Burst) may name who its later answer reaches.
                if (target === 'self') return false;
                return (
                    (/every foe/.test(text) && target !== 'enemy') ||
                    (/every other Pokémon/.test(text) && target !== 'all')
                );
            })
            .map(([id]) => id);
        expect(wrong).toEqual([]);
    });
});
