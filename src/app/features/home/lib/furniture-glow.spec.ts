import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { furnitureBloom } from './furniture-glow';

/**
 * The night glow (crafting v2 follow-ups, then every lit row on
 * 2026-11-18): each piece whose art is a light declares one, and each hands
 * the outdoor lighting's shared bloom its own color, size and lift. Flames
 * flicker (the lighting's pulse, which Reduce Motion holds); a lamp is
 * steady.
 */

/** Pieces whose art is a flame: a candle, a lantern, a fire. */
const FLAMES = ['campfire', 'candle', 'lantern_paper', 'lantern_stone'];

/** Pieces whose light is steady. */
const STEADY = ['lamp'];

const LIT = [...FLAMES, ...STEADY];

describe('furniture night glow', () => {
    it('lights exactly the pieces whose art is a light', () => {
        const lit = Object.values(FURNITURE_REGISTRY).filter(def => def.emissive).map(def => def.id).sort();
        expect(lit).toEqual([...LIT].sort());
        for (const id of LIT) {
            const light = getFurnitureDef(id)!.emissive!;
            expect(light.radius, id).toBeGreaterThan(0);
            expect(light.color, id).toBeGreaterThan(0);
            expect(light.color, id).toBeLessThanOrEqual(0xffffff);
            if (light.lift !== undefined) {
                expect(light.lift, id).toBeGreaterThan(0);
                expect(light.lift, id).toBeLessThanOrEqual(1);
            }
        }
    });

    it('lets the flames flicker and holds the lamp steady', () => {
        const box = { h: 24, feet: 1 };
        for (const id of FLAMES) expect(furnitureBloom(getFurnitureDef(id)!, box)?.steady, id).toBeUndefined();
        for (const id of STEADY) expect(furnitureBloom(getFurnitureDef(id)!, box)?.steady, id).toBe(true);
    });

    it('keeps a piece that stands on a table to a small pool', () => {
        const surface = LIT.map(id => getFurnitureDef(id)!).filter(def => def.layer === 'surface');
        expect(surface.map(def => def.id).sort()).toEqual(['candle']);
        const standing = LIT.map(id => getFurnitureDef(id)!).filter(def => def.layer !== 'surface');
        const smallestStanding = Math.min(...standing.map(def => def.emissive!.radius));
        for (const def of surface) expect(def.emissive!.radius, def.id).toBeLessThanOrEqual(smallestStanding);
    });

    it('sizes the pool off the radius and lifts it up the drawn piece', () => {
        const def = getFurnitureDef('campfire')!;
        const bloom = furnitureBloom(def, { h: 26, feet: 2 })!;
        expect(bloom.color).toBe(def.emissive!.color);
        expect(bloom.width).toBe(def.emissive!.radius * 2);
        expect(bloom.height).toBeCloseTo(bloom.width * BALANCE.furnitureGlow.heightOfWidth);
        expect(bloom.lift).toBeCloseTo(2 + 26 * def.emissive!.lift!);
        // A piece without a lift of its own takes the shared one.
        const { lift: _lift, ...level } = def.emissive!;
        expect(furnitureBloom({ ...def, emissive: level }, { h: 21, feet: 0 })!.lift).toBeCloseTo(21 * BALANCE.furnitureGlow.liftOfArt);
        // The lantern's light is up in its paper; the campfire's is low, and throws more.
        const lantern = getFurnitureDef('lantern_paper')!.emissive!;
        expect(lantern.lift!).toBeGreaterThan(def.emissive!.lift!);
        expect(def.emissive!.radius).toBeGreaterThan(lantern.radius);
    });

    it('lights the camp dressing\'s campfire, which the 3D view sets a fire on', () => {
        expect(getFurnitureDef('campfire')!.emissive?.flicker).toBe(true);
    });

    it('gives nothing to a piece that does not glow', () => {
        expect(furnitureBloom(getFurnitureDef('crate')!, { h: 16, feet: 0 })).toBeUndefined();
    });
});
