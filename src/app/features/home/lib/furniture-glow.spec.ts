import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { furnitureBloom } from './furniture-glow';

/**
 * The night glow (crafting v2 follow-ups, then every lit row on
 * 2026-11-18): each piece whose art is a light declares one, and each hands
 * the outdoor lighting's shared bloom its own color, size and lift. Flames
 * flicker (the lighting's pulse, which Reduce Motion holds); lamps,
 * crystals and the statues are steady.
 */

/** Pieces whose art is a flame: a candle, a lantern, a torch, a fire. */
const FLAMES = [
    'campfire', 'campfire_set', 'explorer_campfire_set', 'fireplace', 'beach_tiki_torch', 'candle',
    'lantern_paper', 'lantern_stone', 'iron_lantern', 'festival_lantern_stand', 'guild_lantern',
    'spooky_ghost_lamp', 'spooky_cauldron', 'hearth_hanging_lamp', 'brook_water_heater', 'chart_ship_lantern',
    'ember_sconce',
];

/** Pieces whose light is steady: lamps, crystals, a glowing statue. */
const STEADY = [
    'lamp', 'extra_side_table_lamp', 'pokeball_lamp', 'tech_lava_lamp', 'beach_shell_lamp',
    'cottage_acorn_lamp', 'glass_lamp', 'garden_lantern_post', 'crystal_lamp', 'crystal_glow_shroom',
    'statue_jirachi', 'wonder_tile_plinth', 'brook_sconce', 'burrow_wall_sconce', 'ember_floor_lamp',
];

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

    it('lets the flames flicker and holds the lamps, crystals and statues steady', () => {
        const box = { h: 24, feet: 1 };
        for (const id of FLAMES) expect(furnitureBloom(getFurnitureDef(id)!, box)?.steady, id).toBeUndefined();
        for (const id of STEADY) expect(furnitureBloom(getFurnitureDef(id)!, box)?.steady, id).toBe(true);
    });

    it('keeps a piece that stands on a table to a small pool', () => {
        const surface = LIT.map(id => getFurnitureDef(id)!).filter(def => def.layer === 'surface');
        expect(surface.map(def => def.id).sort()).toEqual(['candle', 'crystal_lamp']);
        const standing = LIT.map(id => getFurnitureDef(id)!).filter(def => def.layer !== 'surface');
        const smallestStanding = Math.min(...standing.map(def => def.emissive!.radius));
        for (const def of surface) expect(def.emissive!.radius, def.id).toBeLessThanOrEqual(smallestStanding);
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
        // A torch burns at its tip, a cauldron's fire under its pot.
        expect(getFurnitureDef('beach_tiki_torch')!.emissive!.lift!).toBeGreaterThan(0.75);
        expect(getFurnitureDef('spooky_cauldron')!.emissive!.lift!).toBeLessThan(0.25);
        // The campfire throws more light than the lantern.
        expect(def.emissive!.radius).toBeGreaterThan(getFurnitureDef('guild_lantern')!.emissive!.radius);
    });

    it('lights the camp dressing\'s campfire, which the 3D view sets a fire on', () => {
        expect(getFurnitureDef('campfire')!.emissive?.flicker).toBe(true);
    });

    it('gives nothing to a piece that does not glow', () => {
        expect(furnitureBloom(getFurnitureDef('chest')!, { h: 16, feet: 0 })).toBeUndefined();
        // A fireplace with an empty grate and a stove's shut firebox are not lights.
        expect(getFurnitureDef('extra_fireplace_small')!.emissive).toBeUndefined();
        expect(getFurnitureDef('kitchen_stove_small')!.emissive).toBeUndefined();
    });
});
