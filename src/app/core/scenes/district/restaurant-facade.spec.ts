import { describe, expect, it } from 'vitest';
import NORTH_OBSTACLES from '../../../../testing/fixtures/north-obstacles.json';
import MAP from '../../../../../public/maps/north.json';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { WALKER_FEET_DY } from './district-plumbing';
import {
    RESTAURANT_FACADE,
    RESTAURANT_FACADE_TEXTURE,
    facadeLayout,
    picnicBaskets,
    smokePuffs,
    standsBehindFacade,
    stillWisp,
} from './restaurant-facade';

/**
 * Spinda's Café from outside (doc 45 §5.2): the front is where the
 * placement said it would be — a 120×80 painting standing on Spinda's post,
 * clear of every townsfolk and prop the map places, with the text, spiral,
 * doorways and smoke over the places the painting drew them — and the
 * moving parts (the smoke, the walk-behind fade) behave.
 */

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;
const marker = (name: string) => {
    const point = FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`north.json has no '${name}' point`);
    return { x: point.x, y: point.y };
};
const ANCHOR = marker('restaurant');
const LAYOUT = facadeLayout(ANCHOR);

interface MapObject {
    name?: string;
    x: number;
    y: number;
}
const layer = (name: string): MapObject[] =>
    ((MAP as { layers: { name: string; objects?: MapObject[] }[] }).layers.find(l => l.name === name)
        ?.objects ?? []);

describe('Spinda’s Café facade (doc 45 §5.2)', () => {
    it('letters the name on the board right of the spiral, never past its edge (R18)', () => {
        const half = RESTAURANT_FACADE.signTextMaxWidth / 2;
        const { sign, signText, spiral } = LAYOUT;
        expect(signText.x - half).toBeGreaterThanOrEqual(spiral.x + RESTAURANT_FACADE.spiralRadius);
        expect(signText.x + half).toBeLessThanOrEqual(sign.x + sign.w);
    });

    it('sits the painting’s own features where the painting drew them (facade-v1, #873)', () => {
        const x = (p: { x: number }) => p.x - ANCHOR.x;
        const dy = (p: { y: number }) => p.y - LAYOUT.baseY;
        // The painting (origin 0.5, 1 at anchor.x, baseY) covers exactly the eaves and the chimney's cap.
        expect(LAYOUT.roof.eavesLeft).toBe(ANCHOR.x - RESTAURANT_FACADE_TEXTURE.width / 2);
        expect(LAYOUT.roof.eavesRight).toBe(ANCHOR.x + RESTAURANT_FACADE_TEXTURE.width / 2);
        expect(dy(LAYOUT.chimney)).toBe(-RESTAURANT_FACADE_TEXTURE.height);
        // The name on the blank board, the special on the chalkboard, smoke out of the stone chimney.
        expect(dy(LAYOUT.signText)).toBe(-50);
        expect({ x: x(LAYOUT.chalkText), y: dy(LAYOUT.chalkText) }).toEqual({ x: -20, y: -20 });
        expect(RESTAURANT_FACADE.chalkTextMaxWidth).toBe(20);
        expect({ x: x(LAYOUT.flue), y: dy(LAYOUT.flue) }).toEqual({ x: 42, y: -80 });
        expect(LAYOUT.chimney.w).toBe(10);
        // The two painted doorways sit inside the doors the stations stand at.
        const [first, second] = LAYOUT.doorways;
        expect(first.x).toBeGreaterThanOrEqual(LAYOUT.door.x);
        expect(first.x + first.w).toBeLessThanOrEqual(LAYOUT.door.x + LAYOUT.door.w);
        expect(second.x).toBeGreaterThanOrEqual(LAYOUT.cafe3dDoor.x);
        expect(second.x + second.w).toBeLessThanOrEqual(LAYOUT.cafe3dDoor.x + LAYOUT.cafe3dDoor.w);
        expect(first.y + first.h).toBeLessThan(LAYOUT.baseY);
    });

    it('is a two-door front standing on Spinda’s post, with the 3D door to its right', () => {
        const width = LAYOUT.roof.eavesRight - LAYOUT.roof.eavesLeft;
        const height = LAYOUT.baseY - LAYOUT.roof.ridgeY;
        expect(width).toBeGreaterThanOrEqual(96);
        expect(width).toBeLessThanOrEqual(128);
        expect(height).toBeGreaterThanOrEqual(56);
        expect(height).toBeLessThanOrEqual(80);
        expect(LAYOUT.door.x + LAYOUT.door.w / 2).toBe(ANCHOR.x);
        expect(LAYOUT.door.y + LAYOUT.door.h).toBe(LAYOUT.baseY);
        expect(LAYOUT.cafe3dDoor.x).toBeGreaterThan(LAYOUT.door.x + LAYOUT.door.w);
        expect(LAYOUT.cafe3dDoor.y + LAYOUT.cafe3dDoor.h).toBe(LAYOUT.baseY);
    });

    it('stands on nobody: no townsfolk, decoration or other marker inside the building', () => {
        const inside = (p: MapObject) =>
            p.x > LAYOUT.roof.eavesLeft - 4 &&
            p.x < LAYOUT.roof.eavesRight + 4 &&
            p.y > LAYOUT.roof.ridgeY &&
            p.y < LAYOUT.baseY + 8;
        const others = [
            ...layer('NPCs'),
            ...layer('Decorations'),
            ...layer('Stations').filter(p => p.name !== 'restaurant' && p.name !== 'restaurant-3d'),
        ];
        expect(others.filter(inside).map(p => `${p.name}@${p.x},${p.y}`)).toEqual([]);
    });

    it('lands a player leaving the café in front of it, so they draw over it', () => {
        const back = marker('restaurant-door');
        expect(standsBehindFacade(back, LAYOUT, WALKER_FEET_DY)).toBe(false);
        expect(back.y + WALKER_FEET_DY).toBeGreaterThan(LAYOUT.baseY);
    });

    it('fades for a walker behind the building and not for one beside or in front of it', () => {
        expect(standsBehindFacade({ x: ANCHOR.x, y: LAYOUT.baseY - 40 }, LAYOUT, WALKER_FEET_DY)).toBe(true);
        expect(standsBehindFacade({ x: ANCHOR.x, y: LAYOUT.baseY + 4 }, LAYOUT, WALKER_FEET_DY)).toBe(false);
        expect(
            standsBehindFacade({ x: LAYOUT.roof.eavesLeft - 10, y: LAYOUT.baseY - 40 }, LAYOUT, WALKER_FEET_DY),
        ).toBe(false);
        expect(standsBehindFacade(null, LAYOUT, WALKER_FEET_DY)).toBe(false);
    });

    it('puffs smoke that rises and fades out from the flue, one puff per period', () => {
        const at0 = smokePuffs(LAYOUT.flue, 0);
        expect(at0).toHaveLength(RESTAURANT_FACADE.smokePuffs);
        for (const puff of at0) {
            expect(puff.y).toBeLessThan(LAYOUT.flue.y);
            expect(puff.alpha).toBeGreaterThan(0);
            expect(puff.alpha).toBeLessThanOrEqual(RESTAURANT_FACADE.smokeAlpha);
        }
        // Periodic: the sky a period later is the sky now.
        expect(smokePuffs(LAYOUT.flue, RESTAURANT_FACADE.smokePeriodMs)).toEqual(at0);
        // Everything stays inside the bounds the cull tests.
        const b = LAYOUT.bounds;
        for (let t = 0; t < RESTAURANT_FACADE.smokePeriodMs; t += 100) {
            for (const puff of smokePuffs(LAYOUT.flue, t)) {
                expect(puff.y - puff.r).toBeGreaterThanOrEqual(b.y);
                expect(puff.x + puff.r).toBeLessThanOrEqual(b.x + b.w);
            }
        }
    });

    it('parks the chimney under reduced motion: one still wisp, the same every frame', () => {
        expect(stillWisp(LAYOUT.flue)).toEqual(stillWisp(LAYOUT.flue));
        expect(stillWisp(LAYOUT.flue).length).toBeGreaterThan(0);
    });

    it('puts a berry basket on each of the picnic ground’s two stump tables', () => {
        const tables = (FIXTURE.stations ?? []).filter(s => s.name === 'stump_table');
        expect(tables).toHaveLength(2);
        const baskets = picnicBaskets(tables);
        expect(baskets.map(b => b.name)).toEqual(['Berry_Basket_Red', 'Berry_Basket_Blue']);
        baskets.forEach((basket, i) => {
            expect(Math.hypot(basket.x - tables[i].x, basket.y - tables[i].y)).toBeLessThan(12);
        });
    });
});
