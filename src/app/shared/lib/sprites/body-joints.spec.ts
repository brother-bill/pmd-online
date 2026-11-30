import { describe, expect, it } from 'vitest';
import walkOffsets from '../../../../testing/fixtures/sprite-0025-walk-offsets.json';
import hurtOffsets from '../../../../testing/fixtures/sprite-0025-hurt-offsets.json';
import diglettWalk from '../../../../testing/fixtures/sprite-0050-walk-offsets.json';
import { MISSING_SPRITE_DEX_NOS } from '../../config/sprite-coverage';
import { NO_BODY_POINT_DEX_NOS, NO_HAND_POINT_DEX_NOS, SOME_BARE_FRAME_DEX_NOS, SOME_HAND_POINT_DEX_NOS } from '../../config/sprite-joint-coverage';
import type { OffsetData, OffsetFrame } from './accessory-pose';
import {
    BodyJointReader,
    NECK_SHARE,
    frameJointPoints,
    frameToWorld,
    handJointFallback,
    newFrameJointPoints,
    type JointBody,
    type JointSprite,
} from './body-joints';

/**
 * A body's joint points (`body-joints.ts`): read off SpriteCollab's Offsets
 * dots, frame by frame, with their fallbacks, and through the body's own
 * transform. The real sheets are Pikachu's Walk and Hurt and Diglett's Walk
 * (a sheet with no dots at all) off the CDN.
 */

const WALK = walkOffsets as OffsetData;
const HURT = hurtOffsets as OffsetData;
const DIGLETT_WALK = diglettWalk as OffsetData;

/** The centroid of one color's dots, as the reader takes it. */
function centroid(frame: OffsetFrame, color: keyof OffsetFrame): { x: number; y: number } {
    const points = frame[color]!;
    return { x: points.reduce((a, p) => a + p.x, 0) / points.length, y: points.reduce((a, p) => a + p.y, 0) / points.length };
}

describe('frameJointPoints', () => {
    const out = newFrameJointPoints();

    it('reads both hands, left then right, off a real frame', () => {
        const frame = WALK[0].frames[0];
        frameJointPoints(frame, 'hands', 40, 56, out);
        expect(out.source).toBe('hands');
        expect(out.count).toBe(2);
        expect(out.points[0]).toEqual(centroid(frame, 'red'));
        expect(out.points[1]).toEqual(centroid(frame, 'blue'));
    });

    it('takes the one hand a frame marks, and the centroid of a cluster', () => {
        frameJointPoints({ blue: [{ x: 4, y: 8 }, { x: 6, y: 10 }], green: [{ x: 1, y: 1 }] }, 'hands', 10, 10, out);
        expect(out.count).toBe(1);
        expect(out.points[0]).toEqual({ x: 5, y: 9 });
    });

    it('falls back to the body dot, then the frame center', () => {
        frameJointPoints({ green: [{ x: 7, y: 9 }], red: [] }, 'hands', 10, 20, out);
        expect([out.source, out.count, out.points[0]]).toEqual(['body', 1, { x: 7, y: 9 }]);
        frameJointPoints({ green: [], red: [], blue: [], black: [] }, 'hands', 10, 20, out);
        expect([out.source, out.count, out.points[0]]).toEqual(['center', 1, { x: 5, y: 10 }]);
        frameJointPoints(undefined, 'neck', 32, 32, out);
        expect([out.source, out.points[0]]).toEqual(['center', { x: 16, y: 16 }]);
    });

    it('puts the neck between the head and the body, else on the body', () => {
        frameJointPoints({ black: [{ x: 10, y: 0 }], green: [{ x: 10, y: 20 }] }, 'neck', 32, 32, out);
        expect([out.source, out.points[0]]).toEqual(['neck', { x: 10, y: 20 * NECK_SHARE }]);
        frameJointPoints({ green: [{ x: 3, y: 4 }] }, 'neck', 32, 32, out);
        expect([out.source, out.points[0]]).toEqual(['body', { x: 3, y: 4 }]);
    });

    it('refuses a dot that is not a number', () => {
        frameJointPoints({ red: [{ x: Number.NaN, y: 1 }], green: [{ x: 2, y: 2 }] }, 'hands', 10, 10, out);
        expect(out.source).toBe('body');
    });
});

/** A body sprite stand-in: a 40×56 frame drawn from its center, as a PMD sprite is. */
function sprite(over: Partial<JointSprite> = {}): { -readonly [K in keyof JointSprite]: JointSprite[K] } {
    return {
        active: true,
        visible: true,
        x: 100,
        y: 200,
        width: 40,
        height: 56,
        displayOriginX: 20,
        displayOriginY: 28,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        flipX: false,
        flipY: false,
        depth: 5,
        alpha: 1,
        frame: { name: 'Walk-Anim_000_000.png' },
        texture: { key: 'Walk_Anim_0025_0000' },
        ...over,
    };
}

describe('frameToWorld', () => {
    it('is the accessory rig formula: origin, flip, scale and rotation', () => {
        const out = { x: 0, y: 0 };
        expect(frameToWorld(sprite(), { x: 30, y: 28 }, out)).toEqual({ x: 110, y: 200 });
        expect(frameToWorld(sprite({ flipX: true }), { x: 30, y: 28 }, out)).toEqual({ x: 90, y: 200 });
        expect(frameToWorld(sprite({ scaleX: 2, scaleY: 2 }), { x: 30, y: 38 }, out)).toEqual({ x: 120, y: 220 });
        const turned = frameToWorld(sprite({ rotation: Math.PI / 2 }), { x: 30, y: 28 }, out);
        expect(turned.x).toBeCloseTo(100);
        expect(turned.y).toBeCloseTo(210);
    });
});

describe('BodyJointReader', () => {
    const offsetsFor = (sheets: Record<string, OffsetData | undefined>) => (animation: string) => sheets[animation];

    it('follows the hands through every Walk and Hurt frame in all eight directions', () => {
        const body = sprite();
        const reader = new BodyJointReader({ sprite: body, offsets: offsetsFor({ Walk: WALK, Hurt: HURT }) }, 'hands');
        let frames = 0;
        for (const [animation, sheet] of [['Walk', WALK], ['Hurt', HURT]] as const) {
            expect(sheet.map(row => row.direction).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
            for (const row of sheet) {
                row.frames.forEach((frame, index) => {
                    body.frame = { name: `${animation}-Anim_00${row.direction}_00${index}.png` };
                    expect(reader.read()).toBe(true);
                    expect(reader.source).toBe('hands');
                    const left = centroid(frame, 'red');
                    expect(reader.world[0]).toEqual({ x: 100 + left.x - 20, y: 200 + left.y - 28 });
                    frames++;
                });
            }
        }
        expect(frames).toBe(WALK.reduce((n, row) => n + row.frames.length, 0) + HURT.reduce((n, row) => n + row.frames.length, 0));
    });

    it('moves with the body between frames, without re-reading its dots', () => {
        const body = sprite();
        let asked = 0;
        const reader = new BodyJointReader({ sprite: body, offsets: () => (asked++, WALK) }, 'hands');
        reader.read();
        const before = { ...reader.world[0] };
        body.x += 24;
        reader.read();
        expect(reader.world[0]).toEqual({ x: before.x + 24, y: before.y });
        // Offsets are asked each frame (one may arrive late), the dots parsed only on a change.
        expect(asked).toBe(2);
    });

    it('reads a body whose offsets have not arrived as its center, then its hands once they do', () => {
        const body = sprite();
        const loaded: { sheet?: OffsetData } = {};
        const reader = new BodyJointReader({ sprite: body, offsets: () => loaded.sheet }, 'hands');
        reader.read();
        expect([reader.source, reader.count, reader.world[0]]).toEqual(['center', 1, { x: 100, y: 200 }]);
        loaded.sheet = WALK;
        reader.read();
        expect([reader.source, reader.count]).toEqual(['hands', 2]);
    });

    it("binds Diglett's Walk, a sheet with no dots, to the frame's center", () => {
        const body = sprite({ frame: { name: 'Walk-Anim_002_001.png' } });
        const reader = new BodyJointReader({ sprite: body, offsets: () => DIGLETT_WALK }, 'hands');
        reader.read();
        expect([reader.source, reader.count]).toEqual(['center', 1]);
    });

    it('reads nothing once the body is gone', () => {
        const body = sprite();
        const reader = new BodyJointReader({ sprite: body, offsets: () => WALK } satisfies JointBody, 'neck');
        expect(reader.read()).toBe(true);
        body.active = false;
        expect(reader.read()).toBe(false);
        expect(reader.count).toBe(0);
    });
});

/**
 * Every species resolves a chain's anchor (owner 2026-11-29: "our partner
 * pokemon can be any pokemon"). The CDN sweep (`pnpm run sync:sprite-joints`)
 * found hand dots on every species; these are the ones that fall back on
 * some frames, by name, so a sweep that changes the list fails here.
 */
describe('every species resolves a hand anchor', () => {
    /** Hands where a frame has them, the body dot where it has none. */
    const FALLS_BACK_TO_BODY = { 803: 'Poipole' };
    /** Frames with no dot at all (Diglett's whole Walk), which bind to the frame's center. */
    const FALLS_BACK_TO_CENTER = { 50: 'Diglett', 51: 'Dugtrio', 769: 'Sandygast', 791: 'Solgaleo', 960: 'Wiglett' };

    it('resolves dex 1 to 1025, and lists who falls back', () => {
        const fallbacks: Record<string, number[]> = { none: [], body: [], center: [] };
        for (let dex = 1; dex <= 1025; dex++) fallbacks[handJointFallback(dex)].push(dex);
        expect(fallbacks['none'].length + fallbacks['body'].length + fallbacks['center'].length).toBe(1025);
        expect(fallbacks['body']).toEqual(Object.keys(FALLS_BACK_TO_BODY).map(Number));
        expect(fallbacks['center']).toEqual(Object.keys(FALLS_BACK_TO_CENTER).map(Number));
    });

    it('stands a species with no sprite as the Substitute, which has its hands', () => {
        expect(MISSING_SPRITE_DEX_NOS.size).toBeGreaterThan(0);
        for (const dex of MISSING_SPRITE_DEX_NOS) expect(handJointFallback(dex)).toBe('none');
        expect(handJointFallback(0)).toBe('none');
    });

    it('found no species without a hand, a body or a head dot on every frame', () => {
        expect([...NO_HAND_POINT_DEX_NOS, ...NO_BODY_POINT_DEX_NOS]).toEqual([]);
        expect([...SOME_HAND_POINT_DEX_NOS]).toEqual([50, 51, 769, 791, 803, 960]);
        expect([...SOME_BARE_FRAME_DEX_NOS]).toEqual([50, 51, 769, 791, 960]);
    });
});
