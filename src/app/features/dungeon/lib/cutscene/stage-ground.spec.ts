import { describe, expect, it } from 'vitest';
import { stageGround } from './stage-ground';
import type { GroundCollider, GroundPoint } from './stage-ground';

/**
 * `StageGround` on hand-drawn maps, where the answer is obvious by eye. The
 * real maps, and every square scene walked over them, are
 * `hub-cutscene-ground.spec.ts`.
 *
 * A sprite position's feet box is 16×16 with its top at the sprite's y
 * (`walker-body.ts`), plus 2px of slack a side.
 */

/** A 200×200 field with a wall across the middle, x 40..160, y 90..110. */
const WALL: GroundCollider = { kind: 'rect', x: 40, y: 90, w: 120, h: 20 };
const field = (colliders: GroundCollider[] = [WALL], home: GroundPoint = { x: 100, y: 30 }) =>
    stageGround({ width: 200, height: 200, colliders, home });

/** Every leg of a route is clear end to end. */
function legsClear(ground: ReturnType<typeof field>, from: GroundPoint, legs: GroundPoint[]): boolean {
    let at = from;
    for (const leg of legs) {
        if (!ground.lineClear(at, leg)) return false;
        at = leg;
    }
    return true;
}

describe('stageGround', () => {
    it('stands a body clear of the wall, and not on it or off the map', () => {
        const ground = field();
        expect(ground.standable({ x: 100, y: 30 })).toBe(true);
        expect(ground.standable({ x: 100, y: 90 })).toBe(false);
        // The feet box hangs 16px below the sprite: y 74 puts it into the wall's top.
        expect(ground.standable({ x: 100, y: 74 })).toBe(false);
        expect(ground.standable({ x: 4, y: 30 })).toBe(false);
    });

    it('moves a spot in the wall to the nearest one beside it', () => {
        const ground = field();
        const spot = ground.nearest({ x: 100, y: 96 });
        expect(ground.standable(spot)).toBe(true);
        expect(Math.abs(spot.x - 100)).toBeLessThanOrEqual(4);
        // Out of the wall's bottom (y 110 + slack) or top (90 - 16 - slack), whichever is nearer.
        expect([72, 112]).toContain(spot.y);
    });

    it('walks round the wall rather than through it, and straight when nothing is in the way', () => {
        const ground = field();
        const from = { x: 100, y: 30 };
        const to = { x: 100, y: 170 };
        expect(ground.lineClear(from, to)).toBe(false);
        const legs = ground.route(from, to);
        expect(legs.length).toBeGreaterThan(1);
        expect(legs.at(-1)).toEqual(to);
        expect(legsClear(ground, from, legs)).toBe(true);

        expect(ground.route(from, { x: 150, y: 50 })).toEqual([{ x: 150, y: 50 }]);
    });

    it('keeps to the ground joined to home: a sealed pocket is not a spot', () => {
        // A box, x 120..180 y 120..180, walled on all four sides.
        const box: GroundCollider[] = [
            { kind: 'rect', x: 120, y: 120, w: 60, h: 4 },
            { kind: 'rect', x: 120, y: 176, w: 60, h: 4 },
            { kind: 'rect', x: 120, y: 120, w: 4, h: 60 },
            { kind: 'rect', x: 176, y: 120, w: 4, h: 60 },
        ];
        const ground = field(box);
        const inside = { x: 150, y: 140 };
        expect(ground.standable(inside)).toBe(false);
        const spot = ground.nearest(inside);
        expect(spot.x < 120 || spot.x > 180 || spot.y < 120 || spot.y > 180).toBe(true);
    });

    it('steps straight off a spot it cannot stand on, then routes', () => {
        const ground = field();
        const post = { x: 100, y: 96 };
        const legs = ground.route(post, { x: 100, y: 170 });
        expect(legs[0]).toEqual(ground.nearest(post));
        expect(legsClear(ground, legs[0], legs.slice(1))).toBe(true);
    });

    it('meets a circle by its circle, as Arcade does', () => {
        const pond = stageGround({ width: 200, height: 200, colliders: [{ kind: 'circle', cx: 100, cy: 100, r: 30 }], home: { x: 20, y: 20 } });
        // The pond's bounding box would block (64, 60); the circle does not reach it.
        expect(pond.standable({ x: 64, y: 60 })).toBe(true);
        expect(pond.standable({ x: 100, y: 80 })).toBe(false);
    });

    it('will not thread a gap the body only fits pixel-perfect', () => {
        // Two walls 16px apart: exactly the walker's width, with no slack.
        const slot: GroundCollider[] = [
            { kind: 'rect', x: 0, y: 90, w: 92, h: 20 },
            { kind: 'rect', x: 108, y: 90, w: 92, h: 20 },
        ];
        const ground = field(slot);
        expect(ground.standable({ x: 100, y: 170 })).toBe(false);
        expect(ground.lineClear({ x: 100, y: 30 }, { x: 100, y: 170 })).toBe(false);
    });
});
