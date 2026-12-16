import { getDefaultMoveset } from './entity-stats-factory';
import { DEFENSIVE_STATUS_MOVES } from './move-support';
import { levelUpLearnset, pmdGenerations } from '../../../../shared/lib/pokemon-data';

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

/** Species×level pairs where a modern level-up list (`levelUpLearnset`) hands out a defensive move. */
async function pairsTeaching(moveName: string): Promise<{ species: string; level: number }[]> {
    const pairs: { species: string; level: number }[] = [];
    for (const species of pmdGenerations.get(9).species) {
        for (const [level, move] of await levelUpLearnset(species.name)) {
            if (move === moveName) pairs.push({ species: species.name, level });
        }
    }
    return pairs;
}

/** The one defensive state no modern level-up list hands out (see its test). */
const NO_LEVEL_UP_LIST = DEFENSIVE_STATUS_MOVES['Mat Block'];

describe('the defensive moves are offered by learnsets again (doc 30 §1.1)', () => {
    // One named anchor per state: a species whose modern level-up list teaches it at
    // this level, where the move is recent enough to survive the last-4 cut.
    const ANCHORS: { species: string; level: number; move: string }[] = [
        { species: 'Blastoise', level: 24, move: 'Protect' },
        { species: 'Absol', level: 15, move: 'Detect' },
        { species: 'Alakazam', level: 28, move: 'Reflect' },
        { species: 'Chansey', level: 36, move: 'Light Screen' },
        { species: 'Butterfree', level: 28, move: 'Safeguard' },
        { species: 'Articuno', level: 8, move: 'Mist' },
        // The team guards (doc 83 §3.14) are moves EoS never had: these
        // come from generation 5+ lists.
        { species: 'Throh', level: 15, move: 'Wide Guard' },
        { species: 'Zapdos-Galar', level: 40, move: 'Quick Guard' },
        { species: 'Yamask', level: 20, move: 'Crafty Shield' },
    ];

    for (const { species, level, move } of ANCHORS) {
        it(`${species}@${level} lists ${move}`, async () => {
            expect(await getDefaultMoveset(species, level)).toContain(move);
        });
    }

    it('no modern level-up list teaches Mat Block, so its state is the one no species brings', async () => {
        // Throh's and Greninja's generation 7 lists taught it at 1; their
        // newest lists (Sword/Shield, Scarlet/Violet) do not, and the owner's
        // rule reads only the newest (#6785). The state stays implemented.
        expect(await pairsTeaching('Mat Block')).toEqual([]);
    });

    it('every other state has at least one species that can actually bring it', async () => {
        const states = new Set(Object.values(DEFENSIVE_STATUS_MOVES).filter(state => state !== NO_LEVEL_UP_LIST));
        const covered = new Set<string>();
        for (const { species, level, move } of ANCHORS) {
            if ((await getDefaultMoveset(species, level)).includes(move)) covered.add(DEFENSIVE_STATUS_MOVES[move]);
        }

        for (const [moveName, state] of Object.entries(DEFENSIVE_STATUS_MOVES)) {
            if (covered.has(state)) continue;
            for (const { species, level } of await pairsTeaching(moveName)) {
                if ((await getDefaultMoveset(species, level)).includes(moveName)) {
                    covered.add(state);
                    break;
                }
            }
        }

        expect([...states].filter(s => !covered.has(s))).toEqual([]);
    });
});
