import { describe, expect, it, vi } from 'vitest';
import { playOnSquare, SQUARE_CASES, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import type { CutsceneAnimationDecl, CutsceneStage, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import {
    ACT4_SQUARE_CAST,
    ACT4_SQUARE_LINES,
    HOLD_IT_MARKS,
    THREE_SEATS_ANIMATIONS,
    THREE_SEATS_MARKS,
    TWO_SEATS_MARKS,
    act4HoldItAnimations,
    act4TwoSeatsAnimations,
    playHoldIt,
    playThreeSeats,
    playTwoSeats,
} from './act4-square-cutscenes';
import { HILL_SET } from './hill-set';
import type { Act3SquareContext } from './act3-square-cutscenes';
import { jirachiStageClears } from './jirachi-week-cutscene';
import { SQUARE_GUILD_CROSSROADS } from './square-stations';

/**
 * A4-0a "Two seats", A4-1c "Hold it for me" and A4-6b "Three seats", staged
 * on the square: Tyranitar on the crossroads stone with the pair below him
 * and Starly flying in to perch on his head; the pair side by side on the hill at night,
 * their backs to the camera; and the hill at dusk as A1-6 set it
 * (`hill-set.ts`), Tyranitar and Starly in the first of three places and
 * Alakazam walking up to the middle one.
 *
 * Every cast is held to the square's ground here, on both squares and from
 * every arrival point (`squareSceneFaults`, the scenes' `stage-audit`
 * marker), and the rest is read off one recorded run.
 */

type Play = (ctx: Act3SquareContext) => Promise<void>;

interface Look {
    kind: 'pan' | 'cut' | 'follow';
    at?: StagePoint;
}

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

/** One run on a square, with the camera, director, box and stage recorded. */
async function recordedRun(
    square: SquareCase,
    play: Play,
    opts: { reducedMotion?: boolean; hero?: Record<string, unknown>; npcAt?: (key: string) => StagePoint | null } = {},
) {
    const said: string[] = [];
    const looks: Look[] = [];
    const lookAtLine = new Map<string, Look | undefined>();
    const facingAtLine = new Map<string, Map<string, string>>();
    const directorCalls: { kind: 'emote' | 'sparkle'; species: string; glyph?: string; line: string | undefined }[] = [];
    const spawns: { species: string; at: StagePoint; opts: Record<string, unknown> }[] = [];
    const actors: { species: string; actor: StageActor }[] = [];
    const removed: string[] = [];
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
        width: 960,
        height: 540,
        listeners: [] as (() => void)[],
    };
    const director = {
        panTo: async (at: StagePoint) => void looks.push({ kind: 'pan', at: { x: at.x, y: at.y } }),
        emote: async (target: unknown, glyph: string) => void directorCalls.push({ kind: 'emote', species: sprites.get(target) ?? '?', glyph, line }),
        sparkle: async (target: unknown) => void directorCalls.push({ kind: 'sparkle', species: sprites.get(target) ?? '?', line }),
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
                if (actor) {
                    sprites.set(actor.sprite, species);
                    actors.push({ species, actor });
                }
                return actor;
            };
            const remove = stage.remove.bind(stage);
            stage.remove = (actor: StageActor) => {
                removed.push(sprites.get(actor.sprite) ?? '?');
                remove(actor);
            };
            const realScene = ctx['scene'] as object;
            const scene = new Proxy(realScene, {
                get: (target, key) => (key === 'cameras' ? { main: camera } : Reflect.get(target, key)),
            });
            return play({ ...ctx, scene, director } as unknown as Act3SquareContext);
        },
        {
            script,
            reducedMotion: () => opts.reducedMotion ?? true,
            ...(opts.npcAt ? { npcAt: opts.npcAt } : {}),
            say: sayingBox(said, key => {
                line = key;
                lookAtLine.set(key, looks.at(-1));
                facingAtLine.set(key, new Map(actors.map(entry => [entry.species, entry.actor.direction])));
            }),
            setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
            setStationNpcVisible: (key: string, visible: boolean) => void stationVisible.push([key, visible]),
            restoreCamera,
        },
    );
    return { ...run, said, looks, lookAtLine, facingAtLine, directorCalls, spawns, removed, order, playerVisible, stationVisible, restoreCamera, script };
}

const LIVE = SQUARE_CASES[0];
const keys = (table: readonly { key: string }[]) => table.map(entry => entry.key);
const offset = (from: { x: number; y: number }, mark: StagePoint): StagePoint => ({ x: from.x + mark.x, y: from.y + mark.y });
const twoSeats: Play = ctx => playTwoSeats(ctx);
const holdIt: Play = ctx => playHoldIt(ctx);
const threeSeats: Play = ctx => playThreeSeats(ctx, { paidCharter: false });
const threeSeatsPaid: Play = ctx => playThreeSeats(ctx, { paidCharter: true });

for (const square of SQUARE_CASES) {
    describe(`A4-0a, A4-1c and A4-6b keep to the ground: ${square.name}`, () => {
        for (const [name, play, least] of [
            ['A4-0a "Two seats"', twoSeats, 4],
            // The pair, and Pecharunt's shadow down the hill.
            ['A4-1c "Hold it for me"', holdIt, 3],
            // Tyranitar, Starly on his head, and Alakazam walking up.
            ['A4-6b "Three seats"', threeSeats, 3],
        ] as const) {
            it(`${name}: stands the whole cast on the ground, or on a post or in the air`, async () => {
                const say = sayingBox([]);
                const run = (ctx: Record<string, unknown>) => play(ctx as unknown as Act3SquareContext);
                expect(await squareSceneFaults(square, run, { say })).toEqual([]);
                // With motion too: the walks are held to the same ground.
                expect(await squareSceneFaults(square, run, { say, reducedMotion: () => false })).toEqual([]);
                const { cast } = await playOnSquare(square, square.layout.descriptor.spawnDefault, run, { say });
                // An early return cannot pass for clean ground.
                expect(cast.length).toBe(least);
            });
        }
    });
}

describe('A4-0a "Two seats", staged', () => {
    const L = ACT4_SQUARE_LINES.twoSeats;

    it('says every line of the table in order (no text changes)', async () => {
        const run = await recordedRun(LIVE, twoSeats);
        expect(run.said).toEqual([...keys(L.open), ...keys(L.starly), ...keys(L.map), ...keys(L.margin), ...keys(L.come), ...keys(L.plain), ...keys(L.road)]);
    });

    it('declares what each species plays, before the first spawn', async () => {
        const run = await recordedRun(LIVE, twoSeats);
        expect(run.order[0]).toBe('ensureLoaded');
        const decl = act4TwoSeatsAnimations(run.script);
        const byName = new Map(decl.map(need => [need.species, need.animations]));
        expect(byName.get('Starly')).toEqual(CUTSCENE_WALK_ANIMATIONS);
        expect(byName.get('Tyranitar')).toEqual(SPRITE_STILL_ANIMATIONS);
        for (const { species } of run.spawns) expect(byName.has(species), `${species} is spawned undeclared`).toBe(true);
    });

    it('folds a species two roles share into one declaration with both needs', () => {
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Starly', dexNo: 396, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        });
        const decl = act4TwoSeatsAnimations(script);
        expect(decl.filter(need => need.species === 'Starly')).toEqual([{ species: 'Starly', animations: [...new Set([...SPRITE_STILL_ANIMATIONS, ...CUTSCENE_WALK_ANIMATIONS])] }]);
    });

    it('sits Tyranitar on the stone, a post facing down, and the pair below it facing up, the walker hidden', async () => {
        const run = await recordedRun(LIVE, twoSeats, { hero: { shiny: true } });
        const stone = LIVE.layout.jirachiStone;
        const tyranitar = run.spawns.find(entry => entry.species === ACT4_SQUARE_CAST.tyranitar.species)!;
        expect(tyranitar.at).toEqual({ x: stone.x, y: stone.y });
        expect(tyranitar.opts['footing']).toBe('post');
        expect(tyranitar.opts['facing']).toBe('down');
        const hero = run.spawns.find(entry => entry.species === 'Pikachu')!;
        const partner = run.spawns.find(entry => entry.species === 'Eevee')!;
        expect(hero.at).toEqual(offset(stone, TWO_SEATS_MARKS.hero));
        expect(partner.at).toEqual(offset(stone, TWO_SEATS_MARKS.partner));
        for (const pair of [hero, partner]) {
            expect(pair.opts['facing']).toBe('up');
            expect(pair.at.y).toBeGreaterThan(stone.y);
        }
        expect(hero.opts['variant']).toEqual({ shiny: true });
        expect(run.playerVisible).toEqual([false, true]);
        expect(run.restoreCamera).toHaveBeenCalledOnce();
    });

    it('flies Starly in to perch on his head for its line, and keeps it there for the rest of the scene ("Bird stays.")', async () => {
        const run = await recordedRun(LIVE, twoSeats);
        const stone = LIVE.layout.jirachiStone;
        const starly = run.cast.find(entry => entry.species === 'Starly')!;
        expect(starly.footing).toBe('air');
        expect(starly.walks.map(walk => walk.asked)).toEqual([offset(stone, TWO_SEATS_MARKS.perch)]);
        expect(run.order.indexOf('spawn Starly')).toBeGreaterThan(run.order.indexOf('spawn Eevee'));
        expect(run.removed).toEqual([]);
        // Perched, facing down, for its line; never taken off the stage before the set is struck.
        expect(run.facingAtLine.get(L.starly[0].key)?.get('Starly')).toBe('down');
    });

    it('restores "Come with us." to "Yes. Come." after "Always does." (doc 71 §3): Tyranitar looks up at the bird, it chirps, and he turns back down', async () => {
        const run = await recordedRun(LIVE, twoSeats);
        expect(keys(L.come)).toEqual([1, 2, 3, 4].map(n => `story.act4.two-seats.come.${n}`));
        expect(L.come.map(line => line.who)).toEqual(['partner', 'tyranitar', 'starly', 'tyranitar']);
        expect(run.said.indexOf(L.come[0].key)).toBe(run.said.indexOf('story.act4.two-seats.11') + 1);
        // Read as each box opens, before its own cue: he turns up on "…Bird stays." and down again on "Yes. Come."
        const facing = (key: string) => run.facingAtLine.get(key)?.get('Tyranitar');
        expect(facing(L.come[1].key)).toBe('down');
        expect(facing(L.come[2].key)).toBe('up');
        expect(facing(L.come[3].key)).toBe('up');
        expect(facing(L.plain[0].key)).toBe('down');
        expect(run.directorCalls).toContainEqual({ kind: 'emote', species: 'Starly', glyph: '♪', line: L.come[2].key });
    });

    it('has the hero hold up the map they carried down from the snow (a sparkle), puts a "…" over the Partner at the margin note, and one over Tyranitar for his wordless line', async () => {
        const run = await recordedRun(LIVE, twoSeats);
        const handover = L.map.at(-1)!.key;
        // The hero picked the map up at A3-7e and says "We've got it.": it never passes from Tyranitar.
        expect(run.directorCalls.filter(call => call.kind === 'sparkle')).toEqual([{ kind: 'sparkle', species: 'Pikachu', line: handover }]);
        expect(run.directorCalls.filter(call => call.kind === 'emote')).toEqual([
            { kind: 'emote', species: 'Eevee', glyph: '…', line: 'story.act4.two-seats.10' },
            // "Chirp!": the bird answers "…Bird stays."
            { kind: 'emote', species: 'Starly', glyph: '♪', line: 'story.act4.two-seats.come.3' },
            // R30: "…" with nothing to say, the spoon in his claw.
            { kind: 'emote', species: 'Tyranitar', glyph: '…', line: 'story.act4.two-seats.plain.1' },
        ]);
    });

    it('holds the camera on the stone, then the gate for the road', async () => {
        for (const reducedMotion of [true, false]) {
            const run = await recordedRun(LIVE, twoSeats, { reducedMotion });
            const kind = reducedMotion ? 'cut' : 'pan';
            const stone = LIVE.layout.jirachiStone;
            for (const key of [...keys(L.open), ...keys(L.starly), ...keys(L.map), ...keys(L.margin), ...keys(L.come), ...keys(L.plain)]) {
                expect(run.lookAtLine.get(key), key).toEqual({ kind, at: offset(stone, TWO_SEATS_MARKS.camera) });
            }
            expect(run.lookAtLine.get(L.road[0].key)).toEqual({ kind, at: LIVE.layout.stageGate });
        }
    });

    it('steps nobody out on the live contract: Ampharos is at his own house, off the stage (owner 2026-11-22)', async () => {
        const run = await recordedRun(LIVE, twoSeats);
        expect(run.stationVisible).toEqual([]);
    });

    it("steps Ampharos out of his rim post on a square that still stands him on the crossroads, and gives it back", async () => {
        const run = await recordedRun(LIVE, twoSeats, { npcAt: key => (key === 'guild' ? { ...SQUARE_GUILD_CROSSROADS } : null) });
        expect(run.stationVisible).toEqual([['guild', false], ['guild', true]]);
    });

    it('a keeper steps out only while he stands within the stage', () => {
        const stone = LIVE.layout.jirachiStone;
        expect(jirachiStageClears(stone, () => ({ ...SQUARE_GUILD_CROSSROADS }))).toEqual(['guild']);
        expect(jirachiStageClears(stone, key => LIVE.layout.stations.find(row => row.key === key) ?? null)).toEqual([]);
        expect(jirachiStageClears(stone, () => null)).toEqual([]);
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
                    return playTwoSeats(ctx as unknown as Act3SquareContext);
                },
                {
                    say: async () => {
                        if (++lines === 2) throw new Error('box closed');
                        return {};
                    },
                    setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
                    setStationNpcVisible: (key: string, visible: boolean) => void stationVisible.push([key, visible]),
                    // A square that still stands Ampharos on the rim, so there is a keeper to give back.
                    npcAt: (key: string) => (key === 'guild' ? { ...SQUARE_GUILD_CROSSROADS } : null),
                    restoreCamera,
                },
            ),
        ).rejects.toThrow('box closed');
        expect(destroyed).toBe(1);
        expect(playerVisible.at(-1)).toBe(true);
        expect(stationVisible).toEqual([['guild', false], ['guild', true]]);
        expect(restoreCamera).toHaveBeenCalledOnce();
    });
});

describe('A4-1c "Hold it for me", staged', () => {
    const L = ACT4_SQUARE_LINES.holdIt;
    const ask = 'story.act4.hold-it.4';

    it('says every line of the table in order (no text changes)', async () => {
        const run = await recordedRun(LIVE, holdIt);
        expect(run.said).toEqual([...keys(L.open), ...keys(L.remind), ...keys(L.talk), ...keys(L.shadow)]);
        expect(keys(L.talk)).toContain(ask);
    });

    it('declares Idle for the pair, before the first spawn', async () => {
        const run = await recordedRun(LIVE, holdIt);
        expect(run.order[0]).toBe('ensureLoaded');
        const decl = act4HoldItAnimations(run.script);
        for (const need of decl) expect(need.animations).toEqual(SPRITE_STILL_ANIMATIONS);
        const declared = new Set(decl.map(need => need.species));
        for (const { species } of run.spawns) expect(declared.has(species), `${species} is spawned undeclared`).toBe(true);
    });

    it('sits the pair side by side on the hill, backs to the camera, the walker hidden', async () => {
        const run = await recordedRun(LIVE, holdIt);
        const hill = LIVE.anchors.get('hill') ?? LIVE.layout.hillPoint;
        const hero = run.spawns.find(entry => entry.species === 'Pikachu')!;
        const partner = run.spawns.find(entry => entry.species === 'Eevee')!;
        expect(hero.at).toEqual(offset(hill, HOLD_IT_MARKS.hero));
        expect(partner.at).toEqual(offset(hill, HOLD_IT_MARKS.partner));
        expect(hero.at.y).toBe(partner.at.y);
        expect(hero.at.x).toBeLessThan(partner.at.x);
        expect(hero.opts['facing']).toBe('up');
        expect(partner.opts['facing']).toBe('up');
        expect(run.cast.every(entry => entry.walks.length === 0)).toBe(true);
        expect(run.playerVisible).toEqual([false, true]);
        expect(run.lookAtLine.get(L.open[0].key)).toEqual({ kind: 'cut', at: offset(hill, HOLD_IT_MARKS.camera) });
        expect(run.restoreCamera).toHaveBeenCalledOnce();
    });

    it('turns the Partner to the hero on the ask, and ends on a ♪ over them', async () => {
        const run = await recordedRun(LIVE, holdIt);
        const before = keys(L.talk).slice(0, keys(L.talk).indexOf(ask));
        for (const key of [...keys(L.open), ...keys(L.remind), ...before]) expect(run.facingAtLine.get(key)?.get('Eevee'), key).toBe('up');
        // The line's own onShow runs after the record of who faced where; the next line shows the turn.
        const after = keys(L.talk)[keys(L.talk).indexOf(ask) + 1];
        const hero = run.cast.find(entry => entry.species === 'Pikachu')!;
        const partner = run.cast.find(entry => entry.species === 'Eevee')!;
        expect(hero.spawn.x).toBeLessThan(partner.spawn.x);
        expect(run.facingAtLine.get(after)?.get('Eevee')).toBe('left');
        expect(run.facingAtLine.get(after)?.get('Pikachu')).toBe('up');
        expect(run.directorCalls).toEqual([
            { kind: 'emote', species: 'Eevee', glyph: '♪', line: L.talk.at(-1)!.key },
            { kind: 'emote', species: 'Eevee', glyph: '!', line: L.shadow[2].key },
        ]);
    });

    it("stands Pecharunt's shadow down the hill, inked and unseen until its line, and turns the Partner to it at the giggle", async () => {
        const run = await recordedRun(LIVE, holdIt);
        const hill = LIVE.anchors.get('hill') ?? LIVE.layout.hillPoint;
        const shadow = run.spawns.find(entry => entry.species === ACT4_SQUARE_CAST.pecharunt.species)!;
        expect(shadow.at).toEqual(offset(hill, HOLD_IT_MARKS.shadow));
        // Below the pair, in frame, and to one side: down the hill.
        expect(shadow.at.y).toBeGreaterThan(hill.y);
        // Nobody faces it before the giggle; the Partner does after "Did you hear that?".
        expect(run.facingAtLine.get(L.shadow[1].key)?.get('Eevee')).not.toMatch(/^down/);
        expect(run.facingAtLine.get(L.shadow[3].key)?.get('Eevee')).toMatch(/^down/);
    });

    it('strikes the set and gives everything back when the box fails mid-scene', async () => {
        const playerVisible: boolean[] = [];
        const restoreCamera = vi.fn();
        const restoreTheme = vi.fn();
        let destroyed = 0;
        await expect(
            playOnSquare(
                LIVE,
                LIVE.layout.descriptor.spawnDefault,
                ctx => {
                    const stage = ctx['stage'] as CutsceneStage;
                    const destroyAll = stage.destroyAll.bind(stage);
                    stage.destroyAll = () => ((destroyed += 1), destroyAll());
                    return playHoldIt(ctx as unknown as Act3SquareContext);
                },
                {
                    say: async () => {
                        throw new Error('box closed');
                    },
                    setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
                    restoreCamera,
                    restoreTheme,
                },
            ),
        ).rejects.toThrow('box closed');
        expect(destroyed).toBe(1);
        expect(playerVisible.at(-1)).toBe(true);
        expect(restoreTheme).toHaveBeenCalledOnce();
        expect(restoreCamera).toHaveBeenCalledOnce();
    });
});

describe('A4-6b "Three seats", on the square\'s hill (A1-6\'s set, doc 71 §15 item 13)', () => {
    const L = ACT4_SQUARE_LINES.threeSeats;
    const hill = LIVE.anchors.get('hill') ?? LIVE.layout.hillPoint;
    const onHill = (mark: StagePoint): StagePoint => offset(hill, mark);

    it('says every line of the table in order, the charter exchange only when it was paid (no text changes)', async () => {
        expect((await recordedRun(LIVE, threeSeats)).said).toEqual([...keys(L.open), ...keys(L.talk), ...keys(L.close)]);
        expect((await recordedRun(LIVE, threeSeatsPaid)).said).toEqual([...keys(L.open), ...keys(L.talk), ...keys(L.pay), ...keys(L.close)]);
    });

    it('declares what each species plays, before the first spawn: Alakazam walks, the others sit', async () => {
        const run = await recordedRun(LIVE, threeSeats);
        expect(run.order[0]).toBe('ensureLoaded');
        const byName = new Map(THREE_SEATS_ANIMATIONS.map(need => [need.species, need.animations]));
        expect(byName.get(ACT4_SQUARE_CAST.alakazam.species)).toEqual(CUTSCENE_WALK_ANIMATIONS);
        expect(byName.get(ACT4_SQUARE_CAST.tyranitar.species)).toEqual(SPRITE_STILL_ANIMATIONS);
        for (const { species } of run.spawns) expect(byName.has(species), `${species} is spawned undeclared`).toBe(true);
    });

    it('sits Tyranitar in the first place facing the town, Starly in the air on his head, the walker hidden, the camera up-slope', async () => {
        const run = await recordedRun(LIVE, threeSeats);
        const tyranitar = run.spawns.find(entry => entry.species === ACT4_SQUARE_CAST.tyranitar.species)!;
        const starly = run.spawns.find(entry => entry.species === ACT4_SQUARE_CAST.starly.species)!;
        expect(tyranitar.at).toEqual(onHill(THREE_SEATS_MARKS.tyranitar));
        expect(tyranitar.opts['facing']).toBe(HILL_SET.facing);
        expect(starly.at).toEqual(onHill(THREE_SEATS_MARKS.starly));
        expect(starly.opts['footing']).toBe('air');
        expect(starly.at.x).toBe(tyranitar.at.x);
        expect(starly.at.y).toBeLessThan(tyranitar.at.y);
        expect(run.playerVisible).toEqual([false, true]);
        expect(run.lookAtLine.get(L.open[0].key)).toEqual({ kind: 'cut', at: onHill(HILL_SET.camera) });
        expect(run.restoreCamera).toHaveBeenCalledOnce();
    });

    it('walks Alakazam up the slope on "Footsteps." to the middle place, and leaves the third empty', async () => {
        const run = await recordedRun(LIVE, threeSeats, { reducedMotion: false });
        const alakazam = run.cast.find(entry => entry.species === ACT4_SQUARE_CAST.alakazam.species)!;
        const spawn = run.spawns.find(entry => entry.species === ACT4_SQUARE_CAST.alakazam.species)!;
        expect(spawn.at).toEqual(onHill(THREE_SEATS_MARKS.from));
        // Up the hill: from below the places, to the middle one.
        expect(spawn.at.y).toBeGreaterThan(hill.y);
        expect(alakazam.walks.map(walk => walk.asked)).toEqual([onHill(THREE_SEATS_MARKS.alakazam)]);
        // Seated and facing the town by the next block.
        expect(run.facingAtLine.get(L.talk[0].key)?.get(ACT4_SQUARE_CAST.alakazam.species)).toBe(HILL_SET.facing);
        const third = onHill(THREE_SEATS_MARKS.third);
        for (const member of run.cast) {
            expect(member.spawn, member.species).not.toEqual(third);
            for (const walk of member.walks) expect(walk.asked, member.species).not.toEqual(third);
        }
    });

    it('turns Alakazam to the third place, Tyranitar to him for "Leave it?", and both back to the town on "Leave it."', async () => {
        const run = await recordedRun(LIVE, threeSeatsPaid);
        const alakazam = ACT4_SQUARE_CAST.alakazam.species;
        const tyranitar = ACT4_SQUARE_CAST.tyranitar.species;
        // A line's turn shows on the next line's record (the record is taken before the line's own cue runs).
        expect(run.facingAtLine.get('story.act4.three-seats.4')?.get(alakazam)).toBe('right');
        expect(run.facingAtLine.get('story.act4.three-seats.5')?.get(tyranitar)).toBe('right');
        expect(run.facingAtLine.get(L.pay[0].key)?.get(alakazam)).toBe(HILL_SET.facing);
        expect(run.facingAtLine.get(L.pay[0].key)?.get(tyranitar)).toBe(HILL_SET.facing);
        expect(run.directorCalls).toEqual([{ kind: 'emote', species: alakazam, glyph: '…', line: L.pay[0].key }]);
    });

    it('under reduced motion sits Alakazam in his place from the start, and nobody walks', async () => {
        const run = await recordedRun(LIVE, threeSeats, { reducedMotion: true });
        const spawn = run.spawns.find(entry => entry.species === ACT4_SQUARE_CAST.alakazam.species)!;
        expect(spawn.at).toEqual(onHill(THREE_SEATS_MARKS.alakazam));
        expect(spawn.opts['facing']).toBe(HILL_SET.facing);
        expect(run.cast.every(entry => entry.walks.length === 0)).toBe(true);
    });

    it('strikes the set and gives everything back when the box fails mid-scene', async () => {
        const playerVisible: boolean[] = [];
        const restoreCamera = vi.fn();
        let destroyed = 0;
        await expect(
            playOnSquare(
                LIVE,
                LIVE.layout.descriptor.spawnDefault,
                ctx => {
                    const stage = ctx['stage'] as CutsceneStage;
                    const destroyAll = stage.destroyAll.bind(stage);
                    stage.destroyAll = () => ((destroyed += 1), destroyAll());
                    return playThreeSeats(ctx as unknown as Act3SquareContext, { paidCharter: true });
                },
                {
                    say: async () => {
                        throw new Error('box closed');
                    },
                    setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
                    restoreCamera,
                },
            ),
        ).rejects.toThrow('box closed');
        expect(destroyed).toBe(1);
        expect(playerVisible.at(-1)).toBe(true);
        expect(restoreCamera).toHaveBeenCalledOnce();
    });
});
