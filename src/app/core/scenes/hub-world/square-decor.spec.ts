import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { SQUARE_V2_SCALE } from '../../../shared/config/square-painting.config';
import { DISTRICT_DEPTHS, districtActorDepth } from '../district/district-plumbing';
import { ambientPropDepth } from './hub-ambient-props';
import {
    SQUARE_DECOR_DEPTHS,
    cloudDriftFrom,
    cloudShadowAlpha,
    decorDepth,
    decorGlowDepth,
    decorGlowWorld,
    decorPhaseFrame,
    decorWorldPoint,
    lampFlicker,
    lampGlowAlpha,
    parseSquareDecorManifest,
    sessionCloudDrift,
} from './square-decor';
import type { SquareDecorManifest, SquareDecorSprite } from './square-decor';

/**
 * The repaint's decor manifest and where its sprites draw (owner
 * 2026-10-20). The operator writes the file by hand, so the parser is held
 * to the published contract row by row; the mounting is
 * `square-decor-layer.spec.ts`.
 */

const LAMP = {
    id: 'lamp-post', sheet: 'feature/hub-world/decor/lamp-post.png',
    frame: [24, 60], frames: 4, fps: 6, layer: 'below', anchor: [0.5, 1],
};
const FLOWER = {
    id: 'flower-red', sheet: 'feature/hub-world/decor/flower-red.png',
    frame: [24, 24], frames: 6, fps: 4, layer: 'below', anchor: [0.5, 1],
};
const LANTERN = {
    id: 'eave-lantern', sheet: 'feature/hub-world/decor/eave-lantern.png',
    frame: [12, 18], frames: 2, fps: 3, layer: 'above', anchor: [0.5, 0],
};

function parsed(raw: unknown): SquareDecorManifest {
    const { manifest } = parseSquareDecorManifest(raw);
    if (!manifest) throw new Error('expected a manifest');
    return manifest;
}

function sprite(manifest: SquareDecorManifest, id: string): SquareDecorSprite {
    const found = manifest.sprites.find(row => row.id === id);
    if (!found) throw new Error(`no sprite ${id}`);
    return found;
}

describe('parseSquareDecorManifest: the published contract', () => {
    it('reads the contract as published', () => {
        const { manifest, problems } = parseSquareDecorManifest({
            cell: 24,
            sprites: [LAMP, FLOWER],
            placements: [{ id: 'lamp-post', x: 600, y: 480 }, { id: 'flower-red', x: 612, y: 500 }],
        });
        expect(problems).toEqual([]);
        expect(manifest?.cell).toBe(24);
        expect(manifest?.sprites.map(row => row.id)).toEqual(['lamp-post', 'flower-red']);
        expect(sprite(manifest!, 'flower-red')).toEqual({
            id: 'flower-red', sheet: FLOWER.sheet, frameWidth: 24, frameHeight: 24, frames: 6, fps: 4,
            layer: 'below', anchorX: 0.5, anchorY: 1,
        });
        expect(manifest?.placements).toEqual([{ id: 'lamp-post', x: 600, y: 480 }, { id: 'flower-red', x: 612, y: 500 }]);
    });

    it('is not a manifest at all: nothing, and one problem saying why', () => {
        for (const raw of [null, 'lamps', [], { sprites: [] }, { placements: [] }, { sprites: {}, placements: [] }]) {
            const { manifest, problems } = parseSquareDecorManifest(raw);
            expect(manifest).toBeNull();
            expect(problems).toHaveLength(1);
        }
    });

    it('drops a malformed sprite with its reason and keeps the rest', () => {
        const bad = [
            { ...LAMP, id: '' },
            { ...LAMP, id: 'a', sheet: 7 },
            { ...LAMP, id: 'b', frame: [24] },
            { ...LAMP, id: 'c', frame: [24.5, 60] },
            { ...LAMP, id: 'd', frames: 0 },
            { ...LAMP, id: 'e', fps: -1 },
            { ...LAMP, id: 'f', layer: 'middle' },
            { ...LAMP, id: 'g', anchor: [0.5, 1.5] },
            'lamp',
        ];
        const { manifest, problems } = parseSquareDecorManifest({ cell: 24, sprites: [...bad, FLOWER], placements: [] });
        expect(manifest?.sprites.map(row => row.id)).toEqual(['flower-red']);
        expect(problems).toHaveLength(bad.length);
        expect(problems.find(line => line.includes('(f)'))).toMatch(/layer/);
    });

    it('a duplicate id keeps the first sprite', () => {
        const { manifest, problems } = parseSquareDecorManifest({
            cell: 24, sprites: [FLOWER, { ...FLOWER, frames: 2 }], placements: [],
        });
        expect(manifest?.sprites).toHaveLength(1);
        expect(sprite(manifest!, 'flower-red').frames).toBe(6);
        expect(problems[0]).toMatch(/duplicate/);
    });

    it('drops a placement that names no sprite, is not numeric, or is off the 1416×1056 painting', () => {
        const { manifest, problems } = parseSquareDecorManifest({
            cell: 24,
            sprites: [FLOWER],
            placements: [
                { id: 'flower-red', x: 0, y: 0 },
                { id: 'flower-red', x: 1416, y: 1056 },
                { id: 'tulip', x: 10, y: 10 },
                { id: 'flower-red', x: '10', y: 10 },
                { id: 'flower-red', x: 1417, y: 10 },
                { id: 'flower-red', x: 10, y: -1 },
            ],
        });
        expect(manifest?.placements).toEqual([{ id: 'flower-red', x: 0, y: 0 }, { id: 'flower-red', x: 1416, y: 1056 }]);
        expect(problems).toHaveLength(4);
    });

    it('an absent anchor is the feet, an absent cell is the repaint grid', () => {
        const { anchor: _anchor, ...noAnchor } = FLOWER;
        const manifest = parsed({ sprites: [noAnchor], placements: [] });
        expect(manifest.cell).toBe(24);
        expect(sprite(manifest, 'flower-red')).toMatchObject({ anchorX: 0.5, anchorY: 1 });
    });

    it('fps 0 and a single frame are still decor (a still sprite)', () => {
        const manifest = parsed({ sprites: [{ ...FLOWER, fps: 0 }, { ...LAMP, frames: 1 }], placements: [] });
        expect(manifest.sprites).toHaveLength(2);
    });
});

describe('parseSquareDecorManifest: which sprites are lamps', () => {
    it('a lamp or lantern by id glows, at the head of its frame and as wide as it', () => {
        const manifest = parsed({ sprites: [LAMP, LANTERN, FLOWER], placements: [] });
        // Anchor at the feet of a 24×60 frame: the head is 0.85 of 60 above them.
        expect(sprite(manifest, 'lamp-post').glow).toEqual({ dx: 0, dy: -51, radius: 24 });
        // Anchor at the top: the head is just below the anchor.
        expect(sprite(manifest, 'eave-lantern').glow?.dy).toBeCloseTo(2.7);
        expect(sprite(manifest, 'flower-red').glow).toBeUndefined();
    });

    it('"light" overrides the id rule either way, and "glow" places the light', () => {
        const manifest = parsed({
            sprites: [
                { ...LAMP, light: false },
                { ...FLOWER, id: 'glowcap', light: true, glow: [2, -10, 16] },
            ],
            placements: [],
        });
        expect(sprite(manifest, 'lamp-post').glow).toBeUndefined();
        expect(sprite(manifest, 'glowcap').glow).toEqual({ dx: 2, dy: -10, radius: 16 });
    });
});

describe('where the decor draws', () => {
    const manifest = parsed({ sprites: [LAMP, FLOWER, LANTERN], placements: [] });
    const lamp = sprite(manifest, 'lamp-post');
    const lantern = sprite(manifest, 'eave-lantern');

    it('on the repaint a native pixel is a world pixel; presence space is never involved', () => {
        expect(decorWorldPoint({ id: 'lamp-post', x: 600, y: 480 }, SQUARE_V2_SCALE)).toEqual({ x: 600, y: 480 });
        // On the shipped square (the test API's fixture only) it is ÷ 1.5.
        expect(decorWorldPoint({ id: 'lamp-post', x: 600, y: 480 }, 1)).toEqual({ x: 400, y: 320 });
    });

    it('below decor y-sorts by its FEET in the actor band, like the flower beds', () => {
        const placement = { id: 'lamp-post', x: 600, y: 480 };
        expect(decorDepth(lamp, placement, SQUARE_V2_SCALE)).toBe(ambientPropDepth(480));
        // An anchor above the feet sorts by where the frame meets the ground.
        const centred = { ...lamp, anchorY: 0.5 };
        expect(decorDepth(centred, placement, SQUARE_V2_SCALE)).toBe(ambientPropDepth(510));
    });

    it('a walker in front of a lamp post draws over it, one behind it under it', () => {
        const depth = decorDepth(lamp, { id: 'lamp-post', x: 600, y: 480 }, SQUARE_V2_SCALE);
        expect(districtActorDepth(490)).toBeGreaterThan(depth);
        expect(districtActorDepth(470)).toBeLessThan(depth);
    });

    it('above decor is over the above painting and under the signposts', () => {
        const depth = decorDepth(lantern, { id: 'eave-lantern', x: 600, y: 480 }, SQUARE_V2_SCALE);
        expect(depth).toBe(SQUARE_DECOR_DEPTHS.above);
        expect(depth).toBeGreaterThan(DISTRICT_DEPTHS.above);
        expect(depth).toBeLessThan(DISTRICT_DEPTHS.stationLabel);
    });

    it('the cloud shadow is over every standing thing on the 1056px painting and under the above layer', () => {
        const lowest = decorDepth(lamp, { id: 'lamp-post', x: 0, y: 1056 }, SQUARE_V2_SCALE);
        expect(SQUARE_DECOR_DEPTHS.cloudShadow).toBeGreaterThan(lowest);
        expect(SQUARE_DECOR_DEPTHS.cloudShadow).toBeGreaterThan(districtActorDepth(1056));
        expect(SQUARE_DECOR_DEPTHS.cloudShadow).toBeGreaterThan(DISTRICT_DEPTHS.below);
        expect(SQUARE_DECOR_DEPTHS.cloudShadow).toBeLessThan(DISTRICT_DEPTHS.above);
    });

    it('a lamp glow is over the cloud shadow and over its own sprite', () => {
        expect(decorGlowDepth(lamp)).toBeGreaterThan(SQUARE_DECOR_DEPTHS.cloudShadow);
        expect(decorGlowDepth(lamp)).toBeLessThan(DISTRICT_DEPTHS.above);
        expect(decorGlowDepth(lantern)).toBeGreaterThan(SQUARE_DECOR_DEPTHS.above);
        expect(decorGlowDepth(lantern)).toBeLessThan(DISTRICT_DEPTHS.stationLabel);
    });

    it('the glow sits where the lamp says, in world px', () => {
        expect(decorGlowWorld(lamp.glow!, { id: 'lamp-post', x: 600, y: 480 }, SQUARE_V2_SCALE))
            .toEqual({ x: 600, y: 429, radius: 24 });
    });
});

describe('decorPhaseFrame: placements out of step', () => {
    it('starts every loop inside its strip, and a one-frame sprite on frame 0', () => {
        for (let index = 0; index < 50; index++) {
            const frame = decorPhaseFrame(index, 6);
            expect(Number.isInteger(frame)).toBe(true);
            expect(frame).toBeGreaterThanOrEqual(0);
            expect(frame).toBeLessThan(6);
            expect(decorPhaseFrame(index, 1)).toBe(0);
        }
    });

    it('neighbouring placements of the same flower never share a phase', () => {
        for (let index = 0; index < 20; index++) {
            expect(decorPhaseFrame(index, 6)).not.toBe(decorPhaseFrame(index + 1, 6));
        }
    });

    it('spreads a bed across the whole strip', () => {
        const frames = new Set(Array.from({ length: 12 }, (_, index) => decorPhaseFrame(index, 6)));
        expect(frames.size).toBe(6);
    });
});

describe('lamps: fade with the night, flicker once lit', () => {
    const { lampFlickerAmount, lampGlowAlpha: peak, lampFlickerHz } = BALANCE.squareDecor;

    it('the flicker stays inside ±5%', () => {
        let low = Infinity;
        let high = -Infinity;
        for (let ms = 0; ms < 10_000; ms += 7) {
            const value = lampFlicker(ms, 3);
            low = Math.min(low, value);
            high = Math.max(high, value);
        }
        expect(lampFlickerAmount).toBe(0.05);
        expect(low).toBeGreaterThanOrEqual(1 - lampFlickerAmount);
        expect(high).toBeLessThanOrEqual(1 + lampFlickerAmount);
        // …and uses most of it: a flicker, not a flat line.
        expect(high - low).toBeGreaterThan(lampFlickerAmount);
    });

    it('wavers at 2–3 Hz: about that many rises a second', () => {
        let rises = 0;
        let previous = lampFlicker(0, 0);
        let rising = false;
        for (let ms = 5; ms <= 10_000; ms += 5) {
            const value = lampFlicker(ms, 0);
            if (value > previous && !rising) rises++;
            rising = value > previous;
            previous = value;
        }
        expect(rises / 10).toBeGreaterThanOrEqual(lampFlickerHz.low);
        expect(rises / 10).toBeLessThanOrEqual(lampFlickerHz.high + 0.5);
    });

    it('two lamps do not flicker together', () => {
        expect(lampFlicker(400, 0)).not.toBeCloseTo(lampFlicker(400, 1), 3);
    });

    it('dark by day, full at night, flickering only once lit', () => {
        expect(lampGlowAlpha(0, 400, 0, false)).toBe(0);
        expect(lampGlowAlpha(1, 400, 0, false)).toBeCloseTo(peak * lampFlicker(400, 0));
        expect(lampGlowAlpha(0.5, 400, 0, false)).toBeCloseTo(peak * 0.5 * lampFlicker(400, 0));
    });

    it('holds still under reduced motion', () => {
        expect(lampGlowAlpha(1, 400, 0, true)).toBe(peak);
        expect(lampGlowAlpha(1, 900, 2, true)).toBe(peak);
    });
});

describe('cloud shadows', () => {
    const { cloudShadowAlpha: alpha, cloudShadowSpeedPx } = BALANCE.squareDecor;

    it('alpha 0.25 in sunlight, gone by night', () => {
        expect(alpha).toBe(0.25);
        expect(cloudShadowAlpha(0)).toBe(0.25);
        expect(cloudShadowAlpha(1)).toBe(0);
        expect(cloudShadowAlpha(0.5)).toBeCloseTo(0.125);
    });

    it('drifts at 6–10 native px a second, any way the wind blows', () => {
        expect(cloudShadowSpeedPx).toEqual({ min: 6, max: 10 });
        for (const [angle, speed] of [[0, 0], [0.25, 1], [0.6, 0.5], [0.99, 0.2]]) {
            const drift = cloudDriftFrom(angle, speed);
            const pace = Math.hypot(drift.vx, drift.vy);
            expect(pace).toBeGreaterThanOrEqual(6 - 1e-9);
            expect(pace).toBeLessThanOrEqual(10 + 1e-9);
        }
        expect(cloudDriftFrom(0, 0)).toEqual({ vx: 6, vy: 0 });
        expect(cloudDriftFrom(0.25, 1).vy).toBeCloseTo(10);
    });

    it('the direction is fixed for the session', () => {
        expect(sessionCloudDrift()).toBe(sessionCloudDrift());
    });
});
