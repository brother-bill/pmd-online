import { getDefaultMoveset } from './entity-stats-factory';
import { isMoveImplemented } from './move-support';
import { PMD_LEARNSET } from '../../pokemon-data/pmd-learnset.generated';
import { getPMDSpecies } from '../../pokemon-data';

/**
 * G4b's other half, the same shape as `defensive-moves-offered.spec.ts`: the
 * blocklist in `move-support.ts` didn't just leave these six unmodelled, it
 * HID them — `filterImplementedMoves` stripped them out of every learnset, so
 * a Bulbasaur spawned without Leech Seed and a Gengar without Curse. These
 * are the guards that they are offered again, species by species.
 *
 * Presence, not shape: the #66 dedupe walk lives in
 * `spawn-moveset-distinct.spec.ts`.
 */

/** The six moves G4b unhides, and the state each one lands. */
const UTILITY_MOVES = ['Leech Seed', 'Curse', 'Taunt', 'Encore', 'Attract', 'Substitute'];

/** Species×level pairs where the EoS table hands out `moveName`. */
function pairsTeaching(moveName: string): { species: string; level: number }[] {
    const pairs: { species: string; level: number }[] = [];
    for (const [id, list] of Object.entries(PMD_LEARNSET)) {
        const species = getPMDSpecies(id);
        if (!species) continue;
        for (const [level, move] of list as readonly (readonly [number, string])[]) {
            if (move === moveName) pairs.push({ species: species.name, level });
        }
    }
    return pairs;
}

describe('the utility moves are offered by learnsets again (doc 30 §1.1)', () => {
    // One named anchor per move: a species whose EoS learnset teaches it at
    // this level, where the move is recent enough to survive the last-4 cut.
    const ANCHORS: { species: string; level: number; move: string }[] = [
        { species: 'Bulbasaur', level: 7, move: 'Leech Seed' },
        { species: 'Dusclops', level: 30, move: 'Curse' },
        { species: 'Absol', level: 9, move: 'Taunt' },
        { species: 'Clefairy', level: 4, move: 'Encore' },
        { species: 'Beautifly', level: 31, move: 'Attract' },
        { species: 'Mr. Mime', level: 29, move: 'Substitute' },
    ];

    for (const { species, level, move } of ANCHORS) {
        it(`${species}@${level} lists ${move}`, async () => {
            expect(await getDefaultMoveset(species, level)).toContain(move);
        });
    }

    it('every unhidden move is implemented — nothing is offered that would shrug', () => {
        for (const move of UTILITY_MOVES) {
            expect(isMoveImplemented(move), move).toBe(true);
        }
    });

    it('every unhidden move has at least one species that can actually bring it', async () => {
        const uncovered: string[] = [];
        for (const move of UTILITY_MOVES) {
            let covered = false;
            for (const { species, level } of pairsTeaching(move)) {
                if ((await getDefaultMoveset(species, level)).includes(move)) {
                    covered = true;
                    break;
                }
            }
            if (!covered) uncovered.push(move);
        }
        expect(uncovered).toEqual([]);
    }, 120_000);
});
