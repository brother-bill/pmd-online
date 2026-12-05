import { getDefaultMoveset } from './entity-stats-factory';
import { DEFENSIVE_STATUS_MOVES } from './move-support';
import { PMD_LEARNSET } from '../../../../shared/lib/pokemon-data/pmd-learnset.generated';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data';

/**
 * G4a's other half: the blocklist in `move-support.ts` didn't just leave
 * Protect and the screens broken, it HID them — `filterImplementedMoves`
 * stripped them out of every learnset, so a Blastoise spawned without the
 * move that defines how it plays. These are the guards that they are offered
 * again, species by species.
 *
 * The dedupe from #66 stays green in `spawn-moveset-distinct.spec.ts`, which
 * walks the whole spawnable space; this spec is about presence, not shape.
 */

/** Species×level pairs where the EoS table hands out a defensive move. */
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

describe('the defensive moves are offered by learnsets again (doc 30 §1.1)', () => {
    // One named anchor per state: a species whose EoS learnset teaches it at
    // this level, where the move is recent enough to survive the last-4 cut.
    const ANCHORS: { species: string; level: number; move: string }[] = [
        { species: 'Blastoise', level: 24, move: 'Protect' },
        { species: 'Absol', level: 49, move: 'Detect' },
        { species: 'Alakazam', level: 28, move: 'Reflect' },
        { species: 'Chansey', level: 34, move: 'Light Screen' },
        { species: 'Celebi', level: 10, move: 'Safeguard' },
        { species: 'Articuno', level: 8, move: 'Mist' },
        // The team guards (doc 83 §3.14) are moves EoS never had, so no EoS
        // learnset teaches them: these come from the gen 5+ fallback.
        { species: 'Throh', level: 15, move: 'Wide Guard' },
        { species: 'Throh', level: 1, move: 'Mat Block' },
        { species: 'Zapdos-Galar', level: 40, move: 'Quick Guard' },
        { species: 'Yamask', level: 20, move: 'Crafty Shield' },
    ];

    for (const { species, level, move } of ANCHORS) {
        it(`${species}@${level} lists ${move}`, async () => {
            expect(await getDefaultMoveset(species, level)).toContain(move);
        });
    }

    it('every state has at least one species that can actually bring it', async () => {
        const states = new Set(Object.values(DEFENSIVE_STATUS_MOVES));
        const covered = new Set<string>();
        for (const { species, level, move } of ANCHORS) {
            if ((await getDefaultMoveset(species, level)).includes(move)) covered.add(DEFENSIVE_STATUS_MOVES[move]);
        }

        for (const [moveName, state] of Object.entries(DEFENSIVE_STATUS_MOVES)) {
            if (covered.has(state)) continue;
            for (const { species, level } of pairsTeaching(moveName)) {
                if ((await getDefaultMoveset(species, level)).includes(moveName)) {
                    covered.add(state);
                    break;
                }
            }
        }

        expect([...states].filter(s => !covered.has(s))).toEqual([]);
    });
});
