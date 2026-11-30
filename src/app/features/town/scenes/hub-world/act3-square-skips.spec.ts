import { describe, expect, it } from 'vitest';
import { playOnSquare, SQUARE_CASES } from '../../../../../testing/square-stage-cases';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { TM_KECLEON_COAT } from '../../../../shared/config/shops/kecleon-shop.config';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { ACT3_SQUARE_LINES, act3SquareAnimations, playSquareSkips, type Act3SquareContext } from './act3-square-cutscenes';

/**
 * A3-0a "The square skips" (owner playtest 2026-11-29): the Kecleon brothers
 * have always stood side by side at one stall, so the skip cannot be that
 * they "suddenly" stand next to each other. What the square shows instead is
 * each brother behind the OTHER's counter for their lines, and the square
 * putting them back: the green one on the TM post, the purple one (in his
 * own coat, R36) on the provisions post, the counters' own keepers hidden
 * meanwhile, and nobody walking (it is a skip, not a stroll).
 *
 * Played on both squares (the live v5 contract and the shipped one,
 * `square-stage-cases.ts`) with the stage's real spawns.
 */

interface Spawned {
    species: string;
    at: StagePoint;
    variant: unknown;
    footing: unknown;
}

interface Run {
    spawned: Spawned[];
    /** Every visibility change, in order, as `key:shown|hidden`. */
    visibility: string[];
    /** Every box shown, as its first line's text (the script is `instant`, so the text is the key). */
    boxes: { first: string; hiddenAtTheTime: string[] }[];
    stations: { shop: StagePoint; tmshop: StagePoint };
    liveAfter: number;
}

async function play(square: (typeof SQUARE_CASES)[number], reducedMotion: boolean, failTwin = false): Promise<Run> {
    const spawned: Spawned[] = [];
    const visibility: string[] = [];
    const hidden = new Set<string>();
    const boxes: Run['boxes'] = [];
    let stations: Run['stations'] | null = null;
    let liveAfter = -1;
    await playOnSquare(
        square,
        square.arrivals[0],
        async ctx => {
            const context = ctx as unknown as Act3SquareContext;
            stations = { shop: context.npcAt('shop')!, tmshop: context.npcAt('tmshop')! };
            const stage = context.stage;
            const spawn = stage.spawn.bind(stage);
            stage.spawn = async (species, at, opts = {}) => {
                spawned.push({ species, at: { ...at }, variant: opts.variant, footing: opts.footing });
                if (failTwin && opts.variant) return null;
                return spawn(species, at, opts);
            };
            await playSquareSkips(context, { dinner: false });
            liveAfter = stage.liveActors().length;
        },
        {
            reducedMotion: () => reducedMotion,
            setStationNpcVisible: (key: string, visible: boolean) => {
                visibility.push(`${key}:${visible ? 'shown' : 'hidden'}`);
                if (visible) hidden.delete(key);
                else hidden.add(key);
            },
            say: async (lines: (string | StoryLine)[]) => {
                const first = lines[0];
                boxes.push({ first: typeof first === 'string' ? first : first.text, hiddenAtTheTime: [...hidden].sort() });
                return {};
            },
        },
    );
    return { spawned, visibility, boxes, stations: stations!, liveAfter };
}

const SIDE = ACT3_SQUARE_LINES.skips.side;

describe('A3-0a the square skips: each Kecleon brother at the other\'s counter (owner playtest 2026-11-29)', () => {
    it('says the swap, never that the brothers stand next to each other for once', () => {
        expect(SIDE.map(line => line.who)).toEqual(['narrator', 'kecleon', 'tmshop', 'kecleon', 'tmshop']);
        expect(ACT3_SQUARE_LINES.skips.back.map(line => line.key)).toEqual(['story.act3.skips.back.1']);
    });

    it('declares the green brother\'s walk set for the stage, so the twins stand idle at once', () => {
        expect(act3SquareAnimations('skips').map(need => need.species)).toEqual(['Kecleon']);
    });

    for (const square of SQUARE_CASES) {
        for (const reducedMotion of [false, true]) {
            it(`${square.name}${reducedMotion ? ', reduced motion' : ''}: green stands on the TM post, purple on the provisions post, for exactly the brothers' lines`, async () => {
                const run = await play(square, reducedMotion);
                expect(run.spawned).toEqual([
                    { species: 'Kecleon', at: run.stations.tmshop, variant: undefined, footing: 'post' },
                    { species: 'Kecleon', at: run.stations.shop, variant: TM_KECLEON_COAT, footing: 'post' },
                ]);
                // Hidden for the brothers' box, shown again before the square slides back.
                expect(run.visibility).toEqual(['shop:hidden', 'tmshop:hidden', 'shop:shown', 'tmshop:shown']);
                const side = run.boxes.find(box => box.first === SIDE[0].key);
                const back = run.boxes.find(box => box.first === 'story.act3.skips.back.1');
                expect(side?.hiddenAtTheTime).toEqual(['shop', 'tmshop']);
                expect(back?.hiddenAtTheTime).toEqual([]);
                // The twins are gone when the scene ends.
                expect(run.liveAfter).toBe(0);
            });
        }

        it(`${square.name}: a twin that cannot load leaves both keepers where the map stands them`, async () => {
            const run = await play(square, true, true);
            expect(run.visibility).toEqual([]);
            expect(run.boxes.every(box => box.hiddenAtTheTime.length === 0)).toBe(true);
            expect(run.liveAfter).toBe(0);
        });
    }
});
