import { describe, expect, it, vi } from 'vitest';
import { playOnSquare, SQUARE_CASES, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import type { CutsceneAnimationDecl, CutsceneStage, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import {
    ACT4_SQUARE_CAST,
    ACT4_SQUARE_LINES,
    ACT4_WALK_REACTIONS,
    ACT4_WALK_ROADSIDE,
    ACT4_WALK_STATIONS,
    ACT4_WALK_TYRANITAR_BEHIND,
    act4WalkAnimations,
    act4WalkRoadside,
    playWalk,
} from './act4-square-cutscenes';
import type { Act3SquareContext } from './act3-square-cutscenes';
import { OLD_WELL_POINT } from './square-old-well';
import { gateTriggerHolds } from './square-layout';

/**
 * A4-4b "The walk to the gate", staged: the hero and the Partner walk from
 * where the walker stood to the gate, past the Old Well, Tyranitar a step
 * behind them (A4-0a's "Yes. Come."); the keepers react
 * at their stations, the rest of the town lines the road, and the camera is
 * on the well for Whiscash's line and the well's.
 *
 * The cast is held to the square's ground here, on both squares and from
 * every arrival point (`squareSceneFaults`, the scene's `stage-audit`
 * marker), and the rest is read off one recorded run.
 */

/** Plays every line's `onShow` as the box would, and keeps what was said. */
function sayingBox(said: string[], onLine?: (key: string) => void) {
    return async (lines: (string | StoryLine)[]) => {
        for (const line of lines) {
            if (typeof line === 'string') continue;
            said.push(line.text);
            onLine?.(line.text);
            line.onShow?.();
        }
        return {};
    };
}

for (const square of SQUARE_CASES) {
    describe(`A4-4b keeps to the ground: ${square.name}`, () => {
        for (const tookEmber of [true, false]) {
            it(`stands and walks the whole cast on the ground (faraway-ember ${tookEmber ? 'take' : 'leave'})`, async () => {
                const play = (ctx: Record<string, unknown>) => playWalk(ctx as unknown as Act3SquareContext, { tookEmber });
                const say = sayingBox([]);
                expect(await squareSceneFaults(square, play, { say })).toEqual([]);
                const { cast } = await playOnSquare(square, square.layout.descriptor.spawnDefault, play, { say });
                // An early return cannot pass for clean ground.
                expect(cast.length).toBeGreaterThan(ACT4_WALK_ROADSIDE.length);
                expect(cast.reduce((n, actor) => n + actor.walks.length, 0)).toBeGreaterThan(ACT4_WALK_ROADSIDE.length);
            });
        }
    });
}

interface Look {
    kind: 'pan' | 'cut' | 'follow';
    at?: StagePoint;
}

/** One run on the live square, with the camera, director, box and stage recorded. */
async function recordedRun(square: SquareCase, opts: { tookEmber: boolean; reducedMotion?: boolean; hero?: Record<string, unknown> }) {
    const said: string[] = [];
    const looks: Look[] = [];
    const lookAtLine = new Map<string, Look | undefined>();
    const emotes: { species: string; glyph: string; line: string | undefined }[] = [];
    const spawns: { species: string; at: StagePoint; opts: Record<string, unknown> }[] = [];
    const order: string[] = [];
    const playerVisible: boolean[] = [];
    const stationVisible: [string, boolean][] = [];
    const restoreCamera = vi.fn();
    const sprites = new Map<unknown, string>();
    let line: string | undefined;
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero', ...opts.hero };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    const script = new StoryScript({ instant: (key: string) => key }, { hero, partner });
    const camera = {
        stopFollow: vi.fn(),
        centerOn: (x: number, y: number) => void looks.push({ kind: 'cut', at: { x, y } }),
        startFollow: () => void looks.push({ kind: 'follow' }),
        once: (_event: string, fn: () => void) => void camera.listeners.push(fn),
        off: () => camera,
        fadeOut: () => {
            for (const fn of camera.listeners.splice(0)) fn();
        },
        fadeIn: vi.fn(),
        listeners: [] as (() => void)[],
    };
    const director = {
        panTo: async (at: StagePoint) => void looks.push({ kind: 'pan', at: { x: at.x, y: at.y } }),
        emote: async (target: unknown, glyph: string) => void emotes.push({ species: sprites.get(target) ?? '?', glyph, line }),
        wait: async () => undefined,
    };
    const run = await playOnSquare(
        square,
        square.layout.descriptor.spawnDefault,
        async ctx => {
            const stage = ctx['stage'] as CutsceneStage;
            const ensureLoaded = stage.ensureLoaded.bind(stage);
            stage.ensureLoaded = async (decl?: CutsceneAnimationDecl) => {
                order.push('ensureLoaded');
                await ensureLoaded(decl);
            };
            const spawn = stage.spawn.bind(stage);
            stage.spawn = async (species, at, spawnOpts = {}) => {
                order.push(`spawn ${species}`);
                spawns.push({ species, at: { ...at }, opts: { ...spawnOpts } });
                const actor: StageActor | null = await spawn(species, at, spawnOpts);
                if (actor) sprites.set(actor.sprite, species);
                return actor;
            };
            const scene = new Proxy(ctx['scene'] as object, {
                get: (target, key) => (key === 'cameras' ? { main: camera } : Reflect.get(target, key)),
            });
            return playWalk({ ...ctx, scene, director } as unknown as Act3SquareContext, opts);
        },
        {
            script,
            reducedMotion: () => opts.reducedMotion ?? true,
            say: sayingBox(said, key => {
                line = key;
                lookAtLine.set(key, looks.at(-1));
            }),
            setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
            setStationNpcVisible: (key: string, visible: boolean) => void stationVisible.push([key, visible]),
            restoreCamera,
        },
    );
    return { ...run, said, looks, lookAtLine, emotes, spawns, order, playerVisible, stationVisible, restoreCamera, script };
}

const LIVE = SQUARE_CASES[0];
const L = ACT4_SQUARE_LINES.walk;
const keys = (table: readonly { key: string }[]) => table.map(entry => entry.key);

describe('A4-4b "The walk to the gate", staged', () => {
    it('says every line of the table in order, the ember only for a save that took it (no text changes)', async () => {
        const took = await recordedRun(LIVE, { tookEmber: true });
        expect(took.said).toEqual([...keys(L.open), ...keys(L.well), ...keys(L.ember), ...keys(L.town), ...keys(L.gate)]);
        const left = await recordedRun(LIVE, { tookEmber: false });
        expect(left.said).toEqual([...keys(L.open), ...keys(L.well), ...keys(L.town), ...keys(L.gate)]);
    });

    it('declares Idle and Walk for every species it spawns, before the first spawn', async () => {
        const run = await recordedRun(LIVE, { tookEmber: true });
        expect(run.order[0]).toBe('ensureLoaded');
        const decl = act4WalkAnimations(run.script);
        for (const need of decl) expect(need.animations).toEqual(CUTSCENE_WALK_ANIMATIONS);
        const declared = new Set(decl.map(need => need.species));
        for (const { species } of run.spawns) expect(declared.has(species), `${species} is spawned undeclared`).toBe(true);
    });

    it('hides the walker for the hero and the Partner, in their own coats, and shows the walker after', async () => {
        const run = await recordedRun(LIVE, { tookEmber: false, hero: { shiny: true } });
        const [hero, partner] = run.spawns;
        expect(hero.species).toBe('Pikachu');
        expect(hero.opts['variant']).toEqual({ shiny: true });
        expect(partner.species).toBe('Eevee');
        expect(hero.at).toEqual(LIVE.layout.descriptor.spawnDefault);
        expect(run.playerVisible).toEqual([false, true]);
        expect(run.restoreCamera).toHaveBeenCalledOnce();
    });

    it('walks the pair from the walker into the strip where Set Out opens (owner R8, point 163)', async () => {
        const run = await recordedRun(LIVE, { tookEmber: false });
        const hero = run.cast.find(actor => actor.species === 'Pikachu')!;
        const end = hero.walks.at(-1)!;
        const trigger = LIVE.layout.gateTrigger!;
        expect(end.asked).toEqual(LIVE.layout.stageGate);
        // Where the walk really ended, on the cast's ground: the walker's feet box there touches the gate's strip.
        const stop = end.legs.at(-1) ?? end.from;
        expect(gateTriggerHolds(trigger, { left: stop.x - 8, right: stop.x + 8, top: stop.y, bottom: stop.y + 16 }), `ended at (${stop.x},${stop.y})`).toBe(true);
        expect(hero.walks[0].from).toEqual(LIVE.layout.descriptor.spawnDefault);
    });

    it('walks Tyranitar with the team, a step behind the pair to every stop and into the gate (doc 71 §3, §15 item 20)', async () => {
        for (const tookEmber of [true, false]) {
            const run = await recordedRun(LIVE, { tookEmber });
            const hero = run.cast.find(actor => actor.species === 'Pikachu')!;
            const tyranitar = run.cast.find(actor => actor.species === 'Tyranitar')!;
            expect(tyranitar.footing).toBe('ground');
            expect(run.order.indexOf('spawn Tyranitar')).toBeGreaterThan(run.order.indexOf('spawn Eevee'));
            const behind = (at: StagePoint) => ({ x: at.x + ACT4_WALK_TYRANITAR_BEHIND.x, y: at.y + ACT4_WALK_TYRANITAR_BEHIND.y });
            expect(tyranitar.walks.map(walk => walk.asked)).toEqual(hero.walks.map(walk => behind(walk.asked)));
            expect(tyranitar.walks.at(-1)!.asked).toEqual(behind(LIVE.layout.stageGate!));
        }
    });

    it('stands in for each keeper on its post, turned and reacting as its line plays, and gives the station back', async () => {
        const run = await recordedRun(LIVE, { tookEmber: false });
        for (const [id, key] of Object.entries(ACT4_WALK_STATIONS)) {
            const species = ACT4_SQUARE_CAST[id as keyof typeof ACT4_WALK_STATIONS].species;
            const npc = LIVE.layout.stations.find(row => row.key === key)!;
            const spawn = run.spawns.find(entry => entry.species === species && entry.at.x === (LIVE.anchors.get(npc.anchor) ?? npc).x
                && (id === 'tmshop') === (entry.opts['variant'] !== undefined));
            expect(spawn, `${id} at the ${key} station`).toBeDefined();
            expect(spawn!.opts['footing']).toBe('post');
            expect(run.emotes).toContainEqual({ species, glyph: ACT4_WALK_REACTIONS[id as keyof typeof ACT4_WALK_REACTIONS], line: `story.act4.walk.${id}.1` });
        }
        expect(run.spawns.find(entry => entry.opts['variant'] && entry.species === 'Kecleon')!.opts['variant']).toEqual({ variantId: '0001' });
        const hidden = run.stationVisible.filter(([, visible]) => !visible).map(([key]) => key).sort();
        const shown = run.stationVisible.filter(([, visible]) => visible).map(([key]) => key).sort();
        expect(hidden).toEqual(Object.values(ACT4_WALK_STATIONS).sort());
        expect(shown).toEqual(hidden);
    });

    it('lines the road with the rest of the town, each walker on the ground, each reacting as its line plays', async () => {
        const run = await recordedRun(LIVE, { tookEmber: false });
        for (const id of ACT4_WALK_ROADSIDE) {
            const species = ACT4_SQUARE_CAST[id].species;
            const actor = run.cast.find(entry => entry.species === species);
            expect(actor, `${id} is on the road`).toBeDefined();
            expect(actor!.footing).toBe('ground');
            expect(run.emotes).toContainEqual({ species, glyph: ACT4_WALK_REACTIONS[id], line: `story.act4.walk.${id}.1` });
        }
    });

    it('holds the camera on the Old Well for Whiscash and the well, and follows the pair along the road', async () => {
        for (const reducedMotion of [true, false]) {
            const run = await recordedRun(LIVE, { tookEmber: true, reducedMotion });
            const kind = reducedMotion ? 'cut' : 'pan';
            for (const key of [...keys(L.well), ...keys(L.ember)]) {
                expect(run.lookAtLine.get(key), `${key} (reduced motion ${reducedMotion})`).toEqual({ kind, at: OLD_WELL_POINT });
            }
            for (const key of keys(L.town)) expect(run.lookAtLine.get(key)?.kind, key).toBe('follow');
            expect(run.emotes).toContainEqual({ species: 'Whiscash', glyph: ACT4_WALK_REACTIONS.whiscash, line: L.well[0].key });
        }
    });

    it('sends the Partner to the well\'s rope post only when the team took the ember', async () => {
        const near = (point: StagePoint) => Math.hypot(point.x - OLD_WELL_POINT.x, point.y - OLD_WELL_POINT.y) < 60;
        const partnerWalks = async (tookEmber: boolean) => {
            const run = await recordedRun(LIVE, { tookEmber });
            return run.cast.find(actor => actor.species === 'Eevee')!.walks.length;
        };
        const took = await partnerWalks(true);
        const left = await partnerWalks(false);
        // To the post and back.
        expect(took - left).toBe(2);
        const run = await recordedRun(LIVE, { tookEmber: true });
        const partner = run.cast.find(actor => actor.species === 'Eevee')!;
        expect(near(partner.walks[1].asked)).toBe(true);
        expect(partner.walks[1].asked.x).toBeGreaterThan(OLD_WELL_POINT.x);
    });

    it('strikes the set and gives everything back when the box fails mid-scene', async () => {
        const playerVisible: boolean[] = [];
        const stationVisible: [string, boolean][] = [];
        const restoreCamera = vi.fn();
        let destroyed = 0;
        let lines = 0;
        await expect(
            playOnSquare(
                LIVE,
                LIVE.layout.descriptor.spawnDefault,
                ctx => {
                    const stage = ctx['stage'] as CutsceneStage;
                    const destroyAll = stage.destroyAll.bind(stage);
                    stage.destroyAll = () => ((destroyed += 1), destroyAll());
                    return playWalk(ctx as unknown as Act3SquareContext, { tookEmber: true });
                },
                {
                    say: async () => {
                        if (++lines === 3) throw new Error('box closed');
                        return {};
                    },
                    setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
                    setStationNpcVisible: (key: string, visible: boolean) => void stationVisible.push([key, visible]),
                    restoreCamera,
                },
            ),
        ).rejects.toThrow('box closed');
        expect(destroyed).toBe(1);
        expect(playerVisible.at(-1)).toBe(true);
        expect(stationVisible.filter(([, visible]) => visible).length).toBe(Object.keys(ACT4_WALK_STATIONS).length);
        expect(restoreCamera).toHaveBeenCalledOnce();
    });
});

describe('act4WalkRoadside', () => {
    it('spaces the stops evenly along the road, the speakers either side of it', () => {
        const road = [{ x: 0, y: 100 }, { x: 800, y: 100 }];
        const marks = act4WalkRoadside(road);
        expect(marks).toHaveLength(ACT4_WALK_ROADSIDE.length);
        expect(marks.map(mark => mark.stop.x)).toEqual([100, 200, 300, 400, 500, 600, 700]);
        expect(marks.map(mark => mark.stand.y)).toEqual([70, 130, 70, 130, 70, 130, 70]);
    });

    it('follows a road that turns', () => {
        const marks = act4WalkRoadside([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }]);
        // Half the stops on each leg; the last ones beside the second, down it.
        expect(marks[3].stop).toEqual({ x: 400, y: 0 });
        expect(marks[6].stop).toEqual({ x: 400, y: 300 });
        expect(Math.abs(marks[6].stand.x - 400)).toBe(30);
    });
});

describe('the roadside keeps clear of the stone and the well', () => {
    it('stands a speaker on the far side of the road from a clearing', () => {
        const road = [{ x: 0, y: 100 }, { x: 800, y: 100 }];
        // The first speaker's side is up (y 70): a clearing there sends them down.
        const [first] = act4WalkRoadside(road, [{ at: { x: 100, y: 70 }, radius: 20 }]);
        expect(first.stand).toEqual({ x: 100, y: 130 });
    });

    it('judges the spot the ground gives, and slides the stop along the road when neither side settles clear', () => {
        const road = [{ x: 0, y: 100 }, { x: 800, y: 100 }];
        const clearing = { at: { x: 100, y: 60 }, radius: 20 };
        // A wall below the road: the ground puts anything asked for below y 75 back on y 75.
        const settle = (point: { x: number; y: number }) => ({ x: point.x, y: Math.min(point.y, 75) });
        const [asked] = act4WalkRoadside(road, [clearing]);
        expect(asked.stand).toEqual({ x: 100, y: 130 });
        const [first] = act4WalkRoadside(road, [clearing], settle);
        expect(first.stand.y).toBeLessThanOrEqual(75);
        expect(Math.hypot(first.stand.x - clearing.at.x, first.stand.y - clearing.at.y)).toBeGreaterThanOrEqual(clearing.radius);
        // Slid, but less than halfway to the next stop (200).
        expect(first.stop.x).not.toBe(100);
        expect(Math.abs(first.stop.x - 100)).toBeLessThan(50);
    });

    for (const square of SQUARE_CASES) {
        // The fallback square's east road is one walker deep and runs over
        // the stone, so both of Magnemite's sides are walls; the roadside
        // judges the spot the ground gives and slides the stop along the
        // road until it is clear (owner R8, point 163; it was an `it.fails`
        // until the scene judged the settled spot).
        it(`puts nobody on Jirachi's stone or in the well: ${square.name}`, async () => {
            for (const arrival of square.arrivals) {
                const { cast } = await playOnSquare(square, arrival, ctx => playWalk(ctx as unknown as Act3SquareContext, { tookEmber: true }));
                const stone = square.layout.jirachiStone;
                for (const id of ACT4_WALK_ROADSIDE) {
                    const actor = cast.find(entry => entry.species === ACT4_SQUARE_CAST[id].species)!;
                    expect(Math.hypot(actor.spawn.x - stone.x, actor.spawn.y - stone.y), `${id} by the stone`).toBeGreaterThanOrEqual(20);
                    expect(Math.hypot(actor.spawn.x - OLD_WELL_POINT.x, actor.spawn.y - OLD_WELL_POINT.y), `${id} by the well`).toBeGreaterThanOrEqual(26);
                }
            }
        });
    }
});
