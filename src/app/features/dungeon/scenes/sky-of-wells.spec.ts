import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    raiseSkyOfWells,
    SKY_OF_WELLS_DEPTH,
    SKY_OF_WELLS_SEED,
    skyOfWellsFrame,
    skyOfWellsLayout,
    skyViewRect,
    type SkyOfWellsScene,
} from './sky-of-wells';

/**
 * The sky of wells (doc 70 §14 item 12): an authored layout (one seed, the
 * same sky on every client and visit), a slow flicker and the player's own
 * light's pulse, and no tween at all under Reduce motion.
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

    it('is a state only on a scene that cannot draw', async () => {
        const sky = await raiseSkyOfWells({ tweens: {}, cameras: { main: {} } } as unknown as SkyOfWellsScene, { reducedMotion: () => false });
        expect(sky.up).toBe(true);
        await sky.mark();
        expect(sky.marked).toBe(true);
        await sky.away();
        expect(sky.up).toBe(false);
    });
});
