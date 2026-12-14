import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    hangKeeperHoard,
    KEEPER_HOARD_THINGS,
    keeperHoardLiftMs,
    keeperHoardMotes,
    keeperHoardPose,
    type KeeperHoardArtLoader,
    type KeeperHoardScene,
} from './keeper-hoard';

/**
 * Pecharunt's hoard (doc 71 A4-5c, §15 item 10): the sway and the lift as
 * plain poses, the sweep of motes, and the hoard on a stand-in scene (hung
 * from its hooks, lifted out of sight and taken down).
 */
const TUNE = BALANCE.keeperHoard;
const TILE = 24;
const KEEPER = { x: 252, y: 108 };
const DOOR = 'story-prop-Door_Dusk.None';
const LANTERN = 'story-lantern-paper';

describe('the hoard as BALANCE lists it', () => {
    it('hangs only art that exists, in the dark above the room', () => {
        const arts = new Set(KEEPER_HOARD_THINGS.map(thing => thing.art));
        expect([...arts].sort()).toEqual(['door', 'lantern', 'light']);
        // The Keeper stands on the room's second row: its top row is y -1, the wall's dark -2 and up.
        for (const thing of KEEPER_HOARD_THINGS) expect(thing.at.y).toBeLessThanOrEqual(-2);
        // Every light is a glow: the spoon-shaped light and the music box have nothing else.
        for (const thing of KEEPER_HOARD_THINGS.filter(t => t.art === 'light')) expect(thing.glow).not.toBeNull();
    });
});

describe('keeperHoardPose', () => {
    it('sways while it hangs, within the tuning, each thing on its own phase', () => {
        const angles = Array.from({ length: 30 }, (_, i) => keeperHoardPose(0, 0, 2000 + i * 211, null, false).angle);
        expect(new Set(angles.map(a => a.toFixed(3))).size).toBeGreaterThan(10);
        for (const angle of angles) expect(Math.abs(angle)).toBeLessThanOrEqual(TUNE.sway.degrees + 1e-9);
        expect(keeperHoardPose(0, 0, 3000, null, false).angle).not.toBeCloseTo(keeperHoardPose(1, 0.35, 3000, null, false).angle, 3);
    });

    it('fades in as it is hung, threads and all', () => {
        expect(keeperHoardPose(0, 0, 0, null, false)).toMatchObject({ dy: 0, alpha: 0, thread: 0 });
        expect(keeperHoardPose(0, 0, TUNE.fadeInMs, null, false)).toMatchObject({ dy: 0, alpha: 1, thread: 1 });
    });

    it('lifts each thing up and out of sight in turn, the threads letting go first', () => {
        const hung = 10_000;
        const start = keeperHoardPose(0, 0, hung, 0, false);
        expect(start).toMatchObject({ dy: 0, alpha: 1, thread: 1 });
        const mid = keeperHoardPose(0, 0, hung, TUNE.lift.ms / 2, false);
        expect(mid.dy).toBeLessThan(0);
        expect(mid.thread).toBe(0);
        // The second thing starts a stagger later: it has risen less.
        expect(keeperHoardPose(1, 0, hung, TUNE.lift.ms / 2, false).dy).toBeGreaterThan(mid.dy);
        const done = keeperHoardPose(0, 0, hung, TUNE.lift.ms, false);
        expect(done.dy).toBeCloseTo(-TUNE.lift.risePx);
        expect(done.alpha).toBeCloseTo(0);
    });

    it('under Reduce motion: nothing sways, and the lift is a fade where it hangs', () => {
        for (const ms of [0, 1234, 5678]) expect(keeperHoardPose(2, 0.7, TUNE.fadeInMs + ms, null, true).angle).toBe(0);
        const half = keeperHoardPose(3, 0.2, 10_000, TUNE.lift.reducedFadeMs / 2, true);
        expect(half).toMatchObject({ angle: 0, dy: 0 });
        expect(half.alpha).toBeCloseTo(0.5);
        expect(keeperHoardPose(3, 0.2, 10_000, TUNE.lift.reducedFadeMs, true).alpha).toBe(0);
    });

    it('is the same hoard on every client: a pure function of the time', () => {
        expect(keeperHoardPose(2, 0.4, 4321, 987, false)).toEqual(keeperHoardPose(2, 0.4, 4321, 987, false));
    });
});

describe('keeperHoardMotes', () => {
    it('sweeps upward through the room: every mote rising from below the Keeper, within the spread', () => {
        const early = keeperHoardMotes(TUNE.motes.sweepMs / 2, false);
        expect(early.length).toBeGreaterThan(0);
        for (const mote of early) {
            expect(mote.dy).toBeLessThanOrEqual(TUNE.motes.fromDyPx);
            expect(mote.dy).toBeGreaterThan(TUNE.motes.fromDyPx - TUNE.motes.risePx);
            expect(Math.abs(mote.dx)).toBeLessThanOrEqual(TUNE.motes.spreadPx / 2 + TUNE.motes.swayPx);
        }
        // One mote, a moment later: higher.
        const first = (ms: number) => keeperHoardMotes(ms, false)[0]!;
        expect(first(800).dy).toBeLessThan(first(400).dy);
    });

    it('ends: none left once the last has risen', () => {
        expect(keeperHoardMotes(TUNE.motes.sweepMs + TUNE.motes.lifeMs, false)).toEqual([]);
        expect(keeperHoardLiftMs(KEEPER_HOARD_THINGS.length, false)).toBeGreaterThanOrEqual(TUNE.motes.sweepMs + TUNE.motes.lifeMs);
    });

    it('rises no motes under Reduce motion', () => {
        expect(keeperHoardMotes(1000, true)).toEqual([]);
        expect(keeperHoardLiftMs(KEEPER_HOARD_THINGS.length, true)).toBe(TUNE.lift.reducedFadeMs);
    });
});

/** A stand-in scene: every object it makes, its tweens and its clock; a loader with the art it is told it has. */
interface Made {
    kind: string;
    calls: string[];
    active: boolean;
    alpha: number;
    x: number;
    y: number;
    angle: number;
    destroy: () => void;
}

function fakeScene(has: readonly string[] = [DOOR, LANTERN]) {
    const made: Made[] = [];
    const object = (kind: string, x = 0, y = 0) => {
        const o = { kind, calls: [] as string[], active: true, alpha: 1, x, y, angle: 0, destroy: () => void (o.active = false) } as Made & Record<string, unknown>;
        for (const name of ['setDepth', 'setBlendMode', 'setOrigin', 'setScale', 'clear', 'fillStyle', 'fillEllipse', 'fillRect', 'lineStyle', 'lineBetween']) {
            o[name] = (...args: unknown[]) => {
                o.calls.push(`${name}(${args.join(',')})`);
                return o;
            };
        }
        o['setPosition'] = (nx: number, ny: number) => Object.assign(o, { x: nx, y: ny });
        o['setAlpha'] = (alpha: number) => Object.assign(o, { alpha });
        o['setAngle'] = (angle: number) => Object.assign(o, { angle });
        made.push(o);
        return o;
    };
    const counters: { onUpdate: () => void; stop: ReturnType<typeof vi.fn> }[] = [];
    const tweens = {
        addCounter: vi.fn((config: { onUpdate: () => void }) => {
            const counter = { onUpdate: config.onUpdate, stop: vi.fn() };
            counters.push(counter);
            return counter;
        }),
        killTweensOf: vi.fn(),
    };
    const time = { now: 1000 };
    const scene = {
        add: {
            graphics: () => object('graphics'),
            image: (x: number, y: number, key: string) => object(`image:${key}`, x, y),
        },
        tweens,
        time,
    };
    const loader = { art: vi.fn(async (kind: 'door' | 'lantern') => {
        const key = kind === 'door' ? DOOR : LANTERN;
        return has.includes(key) ? key : null;
    }) } satisfies KeeperHoardArtLoader;
    const tick = (ms: number) => {
        time.now += ms;
        for (const counter of counters) counter.onUpdate();
    };
    return { scene: scene as unknown as KeeperHoardScene, made, counters, tick, loader };
}

describe('hangKeeperHoard', () => {
    it('hangs every thing from its hook above the Keeper, fading in, on threads', async () => {
        const { scene, made, loader, tick } = fakeScene();
        const hoard = await hangKeeperHoard(scene, KEEPER, TILE, { reducedMotion: () => false, loader });
        expect(hoard.state).toBe('hanging');
        expect(hoard.count).toBe(KEEPER_HOARD_THINGS.length);
        // The art is asked for once a kind.
        expect(loader.art).toHaveBeenCalledTimes(2);
        const door = made.find(o => o.kind === `image:${DOOR}`)!;
        const row = KEEPER_HOARD_THINGS.find(thing => thing.art === 'door')!;
        expect(door.x).toBe(KEEPER.x + row.at.x * TILE);
        expect(door.y).toBe(KEEPER.y + row.at.y * TILE);
        expect(door.calls).toContain('setOrigin(0.5,0)');
        expect(door.alpha).toBe(0);
        tick(TUNE.fadeInMs + 500);
        expect(door.alpha).toBe(1);
        expect(door.angle).not.toBe(0);
        const threads = made.find(o => o.calls.some(call => call.startsWith('lineBetween')))!;
        expect(threads.calls.filter(call => call.startsWith('lineBetween')).length).toBeGreaterThanOrEqual(KEEPER_HOARD_THINGS.length);
        // A light's glow: additive, round its own origin.
        const glows = made.filter(o => o.kind === 'graphics' && o.calls.includes('setBlendMode(ADD)'));
        expect(glows.length).toBe(KEEPER_HOARD_THINGS.filter(thing => thing.glow !== null).length);
    });

    it('leaves out a thing whose art never came; the rest still hang', async () => {
        const { scene, made, loader } = fakeScene([LANTERN]);
        const hoard = await hangKeeperHoard(scene, KEEPER, TILE, { reducedMotion: () => false, loader });
        expect(made.some(o => o.kind === `image:${DOOR}`)).toBe(false);
        expect(hoard.count).toBe(KEEPER_HOARD_THINGS.filter(thing => thing.art !== 'door').length);
    });

    it('lifts it all up and out of sight with a sweep of motes, then takes itself down', async () => {
        const { scene, made, counters, loader, tick } = fakeScene();
        const hoard = await hangKeeperHoard(scene, KEEPER, TILE, { reducedMotion: () => false, loader, atOnce: true });
        const door = made.find(o => o.kind === `image:${DOOR}`)!;
        const restY = door.y;
        expect(door.alpha).toBe(1);
        hoard.lift();
        expect(hoard.state).toBe('lifting');
        const motes = made.at(-1)!;
        expect(motes.calls).toContain('setBlendMode(ADD)');
        tick(TUNE.lift.ms / 2);
        expect(door.y).toBeLessThan(restY);
        expect(motes.calls.some(call => call.startsWith('fillRect'))).toBe(true);
        // A second lift changes nothing.
        hoard.lift();
        tick(keeperHoardLiftMs(hoard.count, false));
        expect(hoard.state).toBe('gone');
        expect(counters[0].stop).toHaveBeenCalled();
        expect(made.every(o => !o.active)).toBe(true);
    });

    it('under Reduce motion: held still, the lift a fade where it hangs, no motes drawn', async () => {
        const { scene, made, loader, tick } = fakeScene();
        const hoard = await hangKeeperHoard(scene, KEEPER, TILE, { reducedMotion: () => true, loader, atOnce: true });
        const door = made.find(o => o.kind === `image:${DOOR}`)!;
        tick(2000);
        expect(door.angle).toBe(0);
        const restY = door.y;
        hoard.lift();
        const motes = made.at(-1)!;
        tick(TUNE.lift.reducedFadeMs / 2);
        expect(door.y).toBe(restY);
        expect(door.alpha).toBeCloseTo(0.5);
        expect(motes.calls.some(call => call.startsWith('fillRect'))).toBe(false);
        tick(TUNE.lift.reducedFadeMs);
        expect(hoard.state).toBe('gone');
    });

    it('comes down whole on destroy', async () => {
        const { scene, made, loader } = fakeScene();
        const hoard = await hangKeeperHoard(scene, KEEPER, TILE, { reducedMotion: () => false, loader });
        hoard.destroy();
        expect(hoard.state).toBe('gone');
        expect(made.every(o => !o.active)).toBe(true);
    });

    it('is a state only on a scene that cannot draw', async () => {
        const { loader } = fakeScene();
        const hoard = await hangKeeperHoard({} as KeeperHoardScene, KEEPER, TILE, { reducedMotion: () => false, loader });
        expect(hoard.state).toBe('hanging');
        hoard.lift();
        expect(hoard.state).toBe('gone');
    });
});
