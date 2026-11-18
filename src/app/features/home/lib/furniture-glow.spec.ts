import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { furnitureBloom } from './furniture-glow';

/**
 * The night glow (crafting v2 follow-ups): four pieces declare a light, and
 * each hands the outdoor lighting's shared bloom its own color, size and
 * lift. Flames flicker (the lighting's pulse, which Reduce Motion holds);
 * a statue's glow is steady.
 */

const LIT = ['guild_lantern', 'explorer_campfire_set', 'statue_jirachi', 'wonder_tile_plinth'];

describe('furniture night glow', () => {
    it('lights exactly the four pieces the follow-up named', () => {
        const lit = Object.values(FURNITURE_REGISTRY).filter(def => def.emissive).map(def => def.id).sort();
        expect(lit).toEqual([...LIT].sort());
        for (const id of LIT) {
            const def = getFurnitureDef(id)!;
            // Every lit piece is a yard piece: indoors there is no outdoor lighting to follow.
            expect(def.outdoors, id).toBe(true);
            expect(def.emissive!.radius, id).toBeGreaterThan(0);
            expect(def.emissive!.color, id).toBeGreaterThan(0);
            expect(def.emissive!.color, id).toBeLessThanOrEqual(0xffffff);
        }
    });

    it('lets the flames flicker and holds the statues steady', () => {
        const box = { h: 24, feet: 1 };
        expect(furnitureBloom(getFurnitureDef('guild_lantern')!, box)?.steady).toBeUndefined();
        expect(furnitureBloom(getFurnitureDef('explorer_campfire_set')!, box)?.steady).toBeUndefined();
        expect(furnitureBloom(getFurnitureDef('statue_jirachi')!, box)?.steady).toBe(true);
        expect(furnitureBloom(getFurnitureDef('wonder_tile_plinth')!, box)?.steady).toBe(true);
    });

    it('sizes the pool off the radius and lifts it up the drawn piece', () => {
        const def = getFurnitureDef('explorer_campfire_set')!;
        const bloom = furnitureBloom(def, { h: 26, feet: 2 })!;
        expect(bloom.color).toBe(def.emissive!.color);
        expect(bloom.width).toBe(def.emissive!.radius * 2);
        expect(bloom.height).toBeCloseTo(bloom.width * BALANCE.furnitureGlow.heightOfWidth);
        expect(bloom.lift).toBeCloseTo(2 + 26 * def.emissive!.lift!);
        // A statue without its own lift takes the shared one.
        expect(furnitureBloom(getFurnitureDef('statue_jirachi')!, { h: 21, feet: 0 })!.lift)
            .toBeCloseTo(21 * BALANCE.furnitureGlow.liftOfArt);
        // The lantern's light is up on its post; the campfire's is low.
        expect(getFurnitureDef('guild_lantern')!.emissive!.lift!).toBeGreaterThan(def.emissive!.lift!);
        // The campfire throws more light than the lantern.
        expect(def.emissive!.radius).toBeGreaterThan(getFurnitureDef('guild_lantern')!.emissive!.radius);
    });

    it('gives nothing to a piece that does not glow', () => {
        expect(furnitureBloom(getFurnitureDef('chest')!, { h: 16, feet: 0 })).toBeUndefined();
    });
});
