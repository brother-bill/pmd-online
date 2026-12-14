import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    raiseSkyOfWells,
    SKY_OF_WELLS_DEPTH,
    SKY_OF_WELLS_SEED,
    skyOfWellsFrame,
    skyOfWellsLayout,
    skyPulseCount,
    skyViewRect,
    type SkyOfWellsScene,
} from './sky-of-wells';

/**
 * The sky of wells (doc 70 §14 item 12): an authored layout (one seed, the
 * same sky on every client and visit), a slow flicker and the player's own
 * light's pulse, a handful of lights pulsing for the players online (doc 70
 * §9), and no tween at all under Reduce motion.
 */

const TUNE = BALANCE.skyOfWells;

/** A stand-in scene: one graphics that records its calls, tweens that land at once, a clock. */
function fakeScene(opts: { zoom?: number } = {}) {
    const graphics: (Record<string, unknown> & { calls: string[]; active: boolean; x: number; y: number; alpha: number })[] = [];
    const tweens = {
        add: vi.fn((config: Record<string, unknown> & { targets: Record<string, unknown>; onComplete?: () => void }) => {
            for (const key of ['y', 'alpha', 'mark']) if (typeof config[key] === 'number') config.targets[key] = config[key];
            config.onComplete?.();
        }),
        addCounter: vi.fn(() => ({ stop: vi.fn() })),
        killTweensOf: vi.fn(),
    };
    const add = {
        graphics: () => {
            const g = { calls: [] as string[], active: true, x: 0, y: 0, alpha: 1 } as (typeof graphics)[number];
            for (const name of ['setScrollFactor', 'setDepth', 'clear', 'fillStyle', 'fillRect', 'fillEllipse', 'lineStyle', 'strokeEllipse']) {
                g[name] = (...args: unknown[]) => {
                    g.calls.push(`${name}(${args.join(',')})`);
                    return g;
                };
            }
            g['setPosition'] = (x: number, y: number) => Object.assign(g, { x, y });
            g['setAlpha'] = (alpha: number) => Object.assign(g, { alpha });
            g['destroy'] = () => void (g.active = false);
            graphics.push(g);
            return g;
        },
    };
    const time = { now: 0 };
    const camera = { width: 1280, height: 720, zoom: opts.zoom ?? 4 };
    const scene = { add, tweens, time, cameras: { main: camera } } as unknown as SkyOfWellsScene;
    return { scene, graphics, tweens, time, camera };
}

describe('skyOfWellsLayout: the authored sky', () => {
    it('is the same sky on every build: two layouts from the seed are equal to the bit', () => {
        const a = skyOfWellsLayout();
        const b = skyOfWellsLayout(SKY_OF_WELLS_SEED);
        expect(b).toEqual(a);
        expect(JSON.stringify(b)).toBe(JSON.stringify(a));
        // A different seed is a different sky: the layout really is the seed's.
        expect(skyOfWellsLayout(SKY_OF_WELLS_SEED + 1)).not.toEqual(a);
    });

    it('fills the sky with dozens of wells, spaced apart, clear of the horizon', () => {
        const { wells, yours } = skyOfWellsLayout();
        expect(wells.length).toBe(TUNE.wells);
        const all = [yours, ...wells];
        for (const [i, well] of all.entries()) {
            expect(well.u).toBeGreaterThanOrEqual(0);
            expect(well.u).toBeLessThanOrEqual(1);
            for (const other of all.slice(i + 1)) {
                expect(Math.hypot((well.u - other.u) * TUNE.aspect, well.v - other.v)).toBeGreaterThanOrEqual(TUNE.minGap);
            }
        }
        for (const well of wells) {
            expect(well.v).toBeGreaterThanOrEqual(TUNE.vBand[0]);
            expect(well.v).toBeLessThanOrEqual(TUNE.vBand[1]);
        }
    });

    it("puts the player's own light small and low on the horizon, below every other", () => {
        const { wells, yours } = skyOfWellsLayout();
        expect(yours.v).toBe(TUNE.yours.v);
        expect(yours.u).toBeGreaterThanOrEqual(TUNE.yours.uBand[0]);
        expect(yours.u).toBeLessThanOrEqual(TUNE.yours.uBand[1]);
        expect(wells.every(well => well.v < yours.v)).toBe(true);
        expect(yours.rx).toBeLessThan(TUNE.rxPx.top);
    });

    it('draws a mouth overhead rounder and larger than one at the horizon', () => {
        const { wells } = skyOfWellsLayout();
        const high = wells.reduce((a, b) => (b.v < a.v ? b : a));
        const low = wells.reduce((a, b) => (b.v > a.v ? b : a));
        expect(high.ry / high.rx).toBeGreaterThan(low.ry / low.rx);
        expect(high.rx).toBeGreaterThan(low.rx);
    });
});

describe('skyOfWellsFrame', () => {
    const layout = skyOfWellsLayout();

    it('flickers slowly, the same on every client for the same time', () => {
        const a = skyOfWellsFrame(layout, 0, 0, false);
        const b = skyOfWellsFrame(layout, 2_300, 0, false);
        expect(b.wells.map(w => w.glow)).not.toEqual(a.wells.map(w => w.glow));
        expect(skyOfWellsFrame(layout, 2_300, 0, false)).toEqual(b);
    });

    it('holds still under Reduce motion: no flicker and no pulse, the mark a steady glow and ring', () => {
        expect(skyOfWellsFrame(layout, 2_300, 0, true)).toEqual(skyOfWellsFrame(layout, 0, 0, true));
        const marked = [0, 350, 900].map(ms => skyOfWellsFrame(layout, ms, 1, true));
        expect(marked[1]).toEqual(marked[0]);
        expect(marked[2]).toEqual(marked[0]);
        expect(marked[0]!.yours.glow).toBeGreaterThan(skyOfWellsFrame(layout, 0, 0, true).yours.glow);
        expect(marked[0]!.yours.ring.alpha).toBeGreaterThan(0);
    });

    it("pulses the player's light brighter once marked, a ring growing off it", () => {
        const unmarked = skyOfWellsFrame(layout, TUNE.yours.pulseMs / 2, 0, false);
        const marked = skyOfWellsFrame(layout, TUNE.yours.pulseMs / 2, 1, false);
        expect(unmarked.yours.ring.alpha).toBe(0);
        expect(marked.yours.glow).toBeGreaterThan(unmarked.yours.glow);
        expect(marked.yours.halo).toBeGreaterThan(unmarked.yours.halo ?? 1);
        const early = skyOfWellsFrame(layout, TUNE.yours.pulseMs * 0.1, 1, false).yours.ring;
        const late = skyOfWellsFrame(layout, TUNE.yours.pulseMs * 0.8, 1, false).yours.ring;
        expect(late.scale).toBeGreaterThan(early.scale);
        expect(late.alpha).toBeLessThan(early.alpha);
        // The other wells are not marked.
        expect(marked.wells).toEqual(unmarked.wells);
    });
});

describe('the online pulses (doc 70 §9, doc 13 §9)', () => {
    const layout = skyOfWellsLayout();
    const MAX = BALANCE.skyOfWellsMaxPulses;
    /** The wells whose light differs from the authored sky's at `timeMs`. */
    const lit = (online: number | null, timeMs: number, reduced = false) => {
        const authored = skyOfWellsFrame(layout, timeMs, 0, reduced);
        const frame = skyOfWellsFrame(layout, timeMs, 0, reduced, SKY_OF_WELLS_SEED, online);
        return frame.wells.flatMap((light, i) => (light.glow !== authored.wells[i]!.glow || (light.halo ?? 1) !== 1 ? [i] : []));
    };

    it('counts a handful at most: the count, whole, capped, and none for null, zero or less', () => {
        expect(MAX).toBeGreaterThan(0);
        expect(MAX).toBeLessThan(TUNE.wells);
        expect(skyPulseCount(null, TUNE.wells)).toBe(0);
        expect(skyPulseCount(undefined, TUNE.wells)).toBe(0);
        expect(skyPulseCount(0, TUNE.wells)).toBe(0);
        expect(skyPulseCount(-3, TUNE.wells)).toBe(0);
        expect(skyPulseCount(Number.NaN, TUNE.wells)).toBe(0);
        expect(skyPulseCount(1, TUNE.wells)).toBe(1);
        expect(skyPulseCount(2.9, TUNE.wells)).toBe(2);
        expect(skyPulseCount(MAX, TUNE.wells)).toBe(MAX);
        expect(skyPulseCount(MAX + 1, TUNE.wells)).toBe(MAX);
        expect(skyPulseCount(37_000, TUNE.wells)).toBe(MAX);
        expect(skyPulseCount(37_000, 2)).toBe(2);
    });

    it('leaves the authored sky as it is when the count is unknown or zero', () => {
        for (const timeMs of [0, 900, 2_300]) {
            const authored = skyOfWellsFrame(layout, timeMs, 0, false);
            expect(skyOfWellsFrame(layout, timeMs, 0, false, SKY_OF_WELLS_SEED, null)).toEqual(authored);
            expect(skyOfWellsFrame(layout, timeMs, 0, false, SKY_OF_WELLS_SEED, 0)).toEqual(authored);
        }
        expect(skyOfWellsFrame(layout, 0, 1, true, SKY_OF_WELLS_SEED, 0)).toEqual(skyOfWellsFrame(layout, 0, 1, true));
    });

    it('pulses one light per player, never more than the cap, the same wells on every client', () => {
        // Over a whole period every pulsing well is off its rest at some sample.
        const over = (online: number) => new Set([0, 1, 2, 3, 4, 5, 6, 7].flatMap(k => lit(online, (TUNE.pulse.periodMs * k) / 8 + 50)));
        expect(over(1).size).toBe(1);
        expect(over(3).size).toBe(3);
        expect(over(MAX).size).toBe(MAX);
        expect(over(10_000).size).toBe(MAX);
        // A count lights the first wells of the layout's own order, so more players add wells, never move them.
        expect([...over(3)].sort()).toEqual([...layout.pulseOrder.slice(0, 3)].sort());
        expect(new Set(layout.pulseOrder)).toEqual(new Set(layout.wells.map((_, i) => i)));
        expect(skyOfWellsLayout().pulseOrder).toEqual(layout.pulseOrder);
    });

    it('swells and settles on its own beat, and under Reduce motion is a steady brighter glow', () => {
        const [first] = layout.pulseOrder;
        const glows = [0, 0.25, 0.5, 0.75].map(share => skyOfWellsFrame(layout, TUNE.pulse.periodMs * share, 0, false, SKY_OF_WELLS_SEED, 1).wells[first!]!);
        expect(new Set(glows.map(light => light.halo)).size).toBeGreaterThan(1);
        const still = [0, 900, 2_300].map(ms => skyOfWellsFrame(layout, ms, 0, true, SKY_OF_WELLS_SEED, 1));
        expect(still[1]).toEqual(still[0]);
        expect(still[2]).toEqual(still[0]);
        expect(still[0]!.wells[first!]!.glow).toBeGreaterThan(skyOfWellsFrame(layout, 0, 0, true).wells[first!]!.glow);
        expect(lit(1, 0, true)).toEqual([first]);
    });

    it("never pulses the player's own light: it is not one of the wells, and it is the same at any count", () => {
        for (const online of [null, 0, 1, MAX, 10_000]) {
            for (const mark of [0, 1]) {
                for (const timeMs of [0, 700, 2_300]) {
                    const frame = skyOfWellsFrame(layout, timeMs, mark, false, SKY_OF_WELLS_SEED, online);
                    expect(frame.yours).toEqual(skyOfWellsFrame(layout, timeMs, mark, false).yours);
                }
            }
        }
        expect(layout.wells).not.toContain(layout.yours);
    });
});

describe('raiseSkyOfWells', () => {
    it('draws in the camera\'s fixed space, under the cast and their shadows, inside the view the zoom shows', () => {
        const { scene, graphics, camera } = fakeScene();
        void raiseSkyOfWells(scene, { reducedMotion: () => true });
        const g = graphics[0]!;
        expect(g.calls).toContain('setScrollFactor(0)');
        expect(g.calls).toContain(`setDepth(${SKY_OF_WELLS_DEPTH})`);
        expect(SKY_OF_WELLS_DEPTH).toBeLessThan(9);
        const view = skyViewRect(camera);
        expect(view).toEqual({ x: 480, y: 270, width: 320, height: 180 });
        // One stone rim per well, the player's own included.
        expect(g.calls.filter(call => call.startsWith('strokeEllipse'))).toHaveLength(TUNE.wells + 1);
    });

    it('comes down from above as it fades in, and goes back up when sent away', async () => {
        const { scene, graphics, tweens } = fakeScene();
        const sky = await raiseSkyOfWells(scene, { reducedMotion: () => false });
        const g = graphics[0]!;
        const arrive = tweens.add.mock.calls[0]![0] as Record<string, unknown>;
        expect(arrive).toMatchObject({ targets: g, y: 0, alpha: 1, duration: TUNE.inMs });
        expect(tweens.addCounter).toHaveBeenCalledTimes(1);
        expect(sky.up).toBe(true);
        await sky.away();
        const leave = tweens.add.mock.calls.at(-1)![0] as Record<string, unknown>;
        expect(leave['y']).toBe(-180 * TUNE.panShare);
        expect(leave['alpha']).toBe(0);
        expect(sky.up).toBe(false);
        expect(g.active).toBe(false);
    });

    it('under Reduce motion is cut in and out with no tween at all: no pan, no fade, no flicker clock', async () => {
        const { scene, graphics, tweens } = fakeScene();
        const sky = await raiseSkyOfWells(scene, { reducedMotion: () => true });
        const g = graphics[0]!;
        expect(g.y).toBe(0);
        expect(g.alpha).toBe(1);
        await sky.mark();
        expect(sky.marked).toBe(true);
        await sky.away();
        expect(g.active).toBe(false);
        expect(tweens.add).not.toHaveBeenCalled();
        expect(tweens.addCounter).not.toHaveBeenCalled();
    });

    it("marks the player's light, once", async () => {
        const { scene, tweens } = fakeScene();
        const sky = await raiseSkyOfWells(scene, { reducedMotion: () => false });
        await sky.mark();
        await sky.mark();
        const marks = tweens.add.mock.calls.filter(([config]) => 'mark' in (config as object));
        expect(marks).toHaveLength(1);
        expect(sky.marked).toBe(true);
    });

    it('reads the players online on every frame it draws, and draws the authored sky without them', async () => {
        const authored = fakeScene();
        await raiseSkyOfWells(authored.scene, { reducedMotion: () => true });
        const counted = fakeScene();
        const pulses = vi.fn(() => BALANCE.skyOfWellsMaxPulses);
        await raiseSkyOfWells(counted.scene, { reducedMotion: () => true, pulses });
        expect(pulses).toHaveBeenCalled();
        expect(counted.graphics[0]!.calls).not.toEqual(authored.graphics[0]!.calls);
        const none = fakeScene();
        await raiseSkyOfWells(none.scene, { reducedMotion: () => true, pulses: () => null });
        expect(none.graphics[0]!.calls).toEqual(authored.graphics[0]!.calls);
    });

    it('is a state only on a scene that cannot draw', async () => {
        const sky = await raiseSkyOfWells({ tweens: {}, cameras: { main: {} } } as unknown as SkyOfWellsScene, { reducedMotion: () => false });
        expect(sky.up).toBe(true);
        await sky.mark();
        expect(sky.marked).toBe(true);
        await sky.away();
        expect(sky.up).toBe(false);
    });
});
