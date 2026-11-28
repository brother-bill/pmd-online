import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import {
    LEGEND_FILM_WIDTH,
    LEGEND_RING_LOOKS,
    legendBoltPath,
    legendRingFrame,
    legendRingsAt,
    legendRingsDurationMs,
    playLegendRings,
    type LegendRingScene,
} from './legend-rings';

/**
 * The legendaries' ring effects (owner R12): the title film's set pieces
 * as plain frames (`legendRingsAt`), the film frame over a view
 * (`legendRingFrame`), and the drawer on a stand-in scene (animated, and
 * one still frame under Reduce motion).
 */
const LOOKS = BALANCE.legendRings.looks;

describe('legendRingsAt', () => {
    it('starts every ring at its look\'s starting radii and grows it to its reach over its life', () => {
        for (const look of LEGEND_RING_LOOKS) {
            const ring = LOOKS[look].rings;
            const first = legendRingsAt(look, 0).rings[0];
            expect(first.rx, look).toBeCloseTo(ring.from.x);
            expect(first.ry, look).toBeCloseTo(ring.from.y);
            expect(first.alpha, look).toBeCloseTo(ring.alpha);
            const last = legendRingsAt(look, ring.lifeS).rings[0];
            expect(last.rx, look).toBeCloseTo(ring.reach.x);
            expect(last.ry, look).toBeCloseTo(ring.reach.y);
            expect(last.alpha, look).toBeCloseTo(0);
            expect(last.width, look).toBeCloseTo(ring.width[1]);
        }
    });

    it("keeps the film's numbers: Kyogre's surge is four rings, Groudon's roar three, a breath apart", () => {
        expect(LOOKS.sea.rings.delaysS).toEqual([0, 0.14, 0.28, 0.42]);
        expect(LOOKS.magma.rings.delaysS).toEqual([0, 0.12, 0.24]);
        expect(legendRingsAt('sea', 0.43).rings).toHaveLength(4);
        expect(legendRingsAt('magma', 0.25).rings).toHaveLength(3);
        // The first of each is gone once its life is over.
        expect(legendRingsAt('sea', 0.95).rings).toHaveLength(3);
    });

    it('grows the film\'s rings linearly (`bossShot`) and the storm\'s eased (`Burst`)', () => {
        const half = legendRingsAt('magma', LOOKS.magma.rings.lifeS / 2).rings[0];
        expect(half.rx).toBeCloseTo((LOOKS.magma.rings.from.x + LOOKS.magma.rings.reach.x) / 2);
        const storm = legendRingsAt('storm', LOOKS.storm.rings.lifeS / 2).rings[0];
        expect(storm.rx).toBeGreaterThan(LOOKS.storm.rings.reach.x / 2);
    });

    it('lights the glow on the moment and lets it decay', () => {
        for (const look of LEGEND_RING_LOOKS) {
            const start = legendRingsAt(look, 0).glow;
            const later = legendRingsAt(look, 0.5).glow;
            expect(start?.alpha, look).toBeCloseTo(LOOKS[look].glow.alpha);
            expect(later!.alpha, look).toBeLessThan(start!.alpha / 5);
        }
    });

    it('draws nothing before the moment or once the effect is over', () => {
        for (const look of LEGEND_RING_LOOKS) {
            expect(legendRingsAt(look, -0.1), look).toEqual({ rings: [], glow: null, bolts: [] });
            expect(legendRingsAt(look, LOOKS[look].durationS + 0.01), look).toEqual({ rings: [], glow: null, bolts: [] });
        }
    });

    it("strikes the storm's bolts from the frame's top down under Rayquaza, the same shape every time", () => {
        const strikes = LOOKS.storm.bolts.strikes;
        const at = legendRingsAt('storm', 0.05, 400).bolts;
        expect(at).toHaveLength(1);
        const points = at[0].points;
        expect(points[0][1]).toBe(-430);
        expect(points[points.length - 1]).toEqual([strikes[0][1], strikes[0][2] + LOOKS.storm.bolts.drop]);
        expect(legendRingsAt('storm', 0.05, 400).bolts[0].points).toEqual(points);
        expect(legendBoltPath(7, 0, 100, -500)).toEqual(legendBoltPath(7, 0, 100, -500));
        // Only the storm has bolts.
        expect(legendRingsAt('sea', 0.05).bolts).toEqual([]);
        expect(legendRingsAt('magma', 0.05).bolts).toEqual([]);
    });

    it('strikes at most three bolts in any second, never a strobe (WCAG 2.3.1)', () => {
        const strikes = LOOKS.storm.bolts.strikes;
        expect(strikes.length).toBeLessThanOrEqual(3);
        expect(strikes[strikes.length - 1][0] - strikes[0][0]).toBeLessThan(1);
    });
});

describe('legendRingFrame', () => {
    it('lays the film frame across the view the camera shows, at any zoom', () => {
        const camera = { width: 1280, height: 720, zoom: 4, worldView: { y: 300 } };
        expect(legendRingFrame(camera, 1)).toEqual({ top: 300, scale: 1280 / 4 / LEGEND_FILM_WIDTH });
        // Pinned to the screen, a zoomed camera still draws about the view's center.
        expect(legendRingFrame(camera, 0)).toEqual({ top: 360 * (1 - 1 / 4), scale: 1280 / 4 / LEGEND_FILM_WIDTH });
        expect(legendRingFrame({ width: 1920, height: 1080 }, 0)).toEqual({ top: 0, scale: 1 });
    });
});

interface FakeGraphics {
    calls: string[];
    active: boolean;
    destroy: ReturnType<typeof vi.fn>;
    [method: string]: unknown;
}

function fakeGraphics(): FakeGraphics {
    const g: FakeGraphics = { calls: [], active: true, destroy: vi.fn(() => void (g.active = false)) };
    const chain = (name: string) => (...args: unknown[]) => {
        g.calls.push(`${name}(${args.join(',')})`);
        return g;
    };
    for (const name of ['setPosition', 'setScale', 'setScrollFactor', 'setDepth', 'setBlendMode', 'clear', 'fillStyle', 'fillCircle', 'lineStyle', 'strokeEllipse', 'beginPath', 'moveTo', 'lineTo', 'strokePath']) {
        g[name] = chain(name);
    }
    return g;
}

function fakeScene() {
    const graphics: FakeGraphics[] = [];
    const counters: { duration: number; onUpdate: (counter: { getValue(): number }) => void; onComplete: () => void }[] = [];
    const delayed: { ms: number; fn: () => void }[] = [];
    const scene = {
        add: {
            graphics: () => {
                const g = fakeGraphics();
                graphics.push(g);
                return g;
            },
        },
        tweens: {
            addCounter: vi.fn((config: (typeof counters)[number]) => {
                counters.push(config);
                return { stop: vi.fn() };
            }),
        },
        time: {
            delayedCall: vi.fn((ms: number, fn: () => void) => {
                delayed.push({ ms, fn });
                return { remove: vi.fn() };
            }),
        },
    };
    return { scene: scene as unknown as LegendRingScene, graphics, counters, delayed };
}

const FRAME = { top: 0, scale: 0.25 };

describe('playLegendRings', () => {
    it('plays a look out from the guardian over its duration, additive and behind it, then takes it down', async () => {
        const { scene, graphics, counters } = fakeScene();
        const handle = playLegendRings(scene, 'sea', { x: 120, y: 80 }, { frame: FRAME, depth: 9.5, scrollFactor: 1, reducedMotion: false });
        expect(graphics).toHaveLength(1);
        const g = graphics[0];
        expect(g.calls).toEqual(expect.arrayContaining(['setPosition(120,80)', 'setScale(0.25)', 'setScrollFactor(1)', 'setDepth(9.5)', 'setBlendMode(ADD)']));
        expect(counters[0].duration).toBe(legendRingsDurationMs('sea', false));
        g.calls.length = 0;
        counters[0].onUpdate({ getValue: () => 300 });
        expect(g.calls.filter(call => call.startsWith('strokeEllipse'))).toHaveLength(legendRingsAt('sea', 0.3).rings.length);
        counters[0].onComplete();
        await handle.done;
        expect(g.destroy).toHaveBeenCalled();
    });

    it('holds one still frame under Reduce motion, then takes it down', async () => {
        const { scene, graphics, counters, delayed } = fakeScene();
        const handle = playLegendRings(scene, 'magma', { x: 0, y: 0 }, { frame: FRAME, depth: 9.5, scrollFactor: 1, reducedMotion: true });
        expect(scene.tweens.addCounter).not.toHaveBeenCalled();
        expect(counters).toEqual([]);
        expect(delayed[0].ms).toBe(BALANCE.legendRings.stillMs);
        expect(graphics[0].calls.filter(call => call.startsWith('strokeEllipse'))).toHaveLength(legendRingsAt('magma', LOOKS.magma.stillAtS).rings.length);
        delayed[0].fn();
        await handle.done;
        expect(graphics[0].destroy).toHaveBeenCalled();
    });

    it('draws a storm\'s bolts as a halo under a core', () => {
        const { scene, graphics } = fakeScene();
        playLegendRings(scene, 'storm', { x: 0, y: 400 }, { frame: { top: 0, scale: 1 }, depth: 9.5, scrollFactor: 1, reducedMotion: true });
        const strokes = graphics[0].calls.filter(call => call.startsWith('lineStyle'));
        expect(strokes[0]).toMatch(/^lineStyle\(26,/);
        expect(strokes[1]).toMatch(/^lineStyle\(9,/);
    });

    it('stops early on request, and on a scene that cannot draw plays nothing', async () => {
        const { scene, graphics } = fakeScene();
        const handle = playLegendRings(scene, 'storm', { x: 0, y: 0 }, { frame: FRAME, depth: 9.5, scrollFactor: 0, reducedMotion: false });
        handle.stop();
        await handle.done;
        expect(graphics[0].destroy).toHaveBeenCalled();
        await expect(playLegendRings({} as LegendRingScene, 'sea', { x: 0, y: 0 }, { frame: FRAME, depth: 0, scrollFactor: 1, reducedMotion: false }).done).resolves.toBeUndefined();
    });
});
