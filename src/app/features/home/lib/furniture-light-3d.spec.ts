import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { FURNITURE_REGISTRY } from '../../../shared/config/furniture-registry';
import {
    furnitureLightFalloff,
    furnitureLightFlicker,
    furnitureLightStrength,
    furniturePointLight,
    pickNearestLights,
} from './furniture-light-3d';

/**
 * A piece's night light in 3D (the home room 3D light ticket): the row's
 * `emissive` as a point light, the hour's strength, a flame's flicker that
 * Reduce Motion holds, and the nearest-first pick of the few lights a frame
 * can afford. Pure: the home room's lamps and the camp's read the same.
 */

const WORLD_PER_PX = 0.5 / 16;

describe('furniturePointLight', () => {
    it("reaches the row's radius times reachOfRadius, sits its lift up the piece, and keeps its colour", () => {
        const light = furniturePointLight({ color: 0xffc46a, radius: 22, lift: 0.75, flicker: true }, WORLD_PER_PX, 0.8);
        expect(light.color).toBe(0xffc46a);
        expect(light.distance).toBeCloseTo(22 * WORLD_PER_PX * BALANCE.furnitureLight3d.reachOfRadius, 12);
        expect(light.decay).toBe(BALANCE.furnitureLight3d.decay);
        expect(light.intensity).toBe(BALANCE.furnitureLight3d.intensity);
        expect(light.lift).toBeCloseTo(0.6, 12);
        expect(light.flicker).toBe(true);
    });

    it("takes the 2D glow's default lift without one, and a steady light without `flicker`", () => {
        const light = furniturePointLight({ color: 0xfff0a0, radius: 16 }, WORLD_PER_PX, 1);
        expect(light.lift).toBeCloseTo(BALANCE.furnitureGlow.liftOfArt, 12);
        expect(light.flicker).toBe(false);
        // A flat piece (a floor decal) lights from the floor.
        expect(furniturePointLight({ color: 0xfff0a0, radius: 16 }, WORLD_PER_PX, 0).lift).toBe(0);
    });

    it('gives every emissive row in the registry a light with somewhere to reach', () => {
        const lit = Object.values(FURNITURE_REGISTRY).filter(def => def.emissive);
        expect(lit.length).toBeGreaterThan(0);
        for (const def of lit) {
            const height = (def.art?.h ?? 16) * WORLD_PER_PX;
            const light = furniturePointLight(def.emissive!, WORLD_PER_PX, height);
            expect(light.distance, def.id).toBeGreaterThan(0);
            expect(light.lift, def.id).toBeGreaterThanOrEqual(0);
            expect(light.lift, def.id).toBeLessThanOrEqual(height);
        }
    });
});

describe('furnitureLightStrength', () => {
    it('is the share of the day gone: none at noon, all at midnight', () => {
        expect(furnitureLightStrength(1)).toBe(0);
        expect(furnitureLightStrength(0)).toBe(1);
        expect(furnitureLightStrength(0.25)).toBeCloseTo(0.75, 12);
        expect(furnitureLightStrength(-1)).toBe(1);
        expect(furnitureLightStrength(2)).toBe(0);
        // No clock is noon.
        expect(furnitureLightStrength(Number.NaN)).toBe(0);
    });
});

describe('furnitureLightFlicker', () => {
    const flame = { flicker: true };

    it('moves a flame within flickerAmount, two lamps out of step', () => {
        const amount = BALANCE.furnitureLight3d.flickerAmount;
        const a: number[] = [];
        const b: number[] = [];
        for (let ms = 0; ms < 10_000; ms += 250) {
            a.push(furnitureLightFlicker(flame, 'lamp-a', ms, false));
            b.push(furnitureLightFlicker(flame, 'lamp-b', ms, false));
        }
        for (const level of [...a, ...b]) {
            expect(level).toBeGreaterThanOrEqual(1 - amount - 1e-9);
            expect(level).toBeLessThanOrEqual(1 + amount + 1e-9);
        }
        expect(new Set(a).size).toBeGreaterThan(1);
        expect(a).not.toEqual(b);
        // The same lamp at the same instant is the same on every client.
        expect(furnitureLightFlicker(flame, 'lamp-a', 1234, false)).toBe(furnitureLightFlicker(flame, 'lamp-a', 1234, false));
    });

    it('holds steady under Reduce Motion, and for a light that is not a flame', () => {
        for (let ms = 0; ms < 5_000; ms += 333) {
            expect(furnitureLightFlicker(flame, 'lamp-a', ms, true)).toBe(1);
            expect(furnitureLightFlicker({ flicker: false }, 'lamp-a', ms, false)).toBe(1);
        }
    });
});

describe('furnitureLightFalloff', () => {
    it('is whole at the piece, eases out, and is gone at its reach and past it', () => {
        expect(furnitureLightFalloff(0, 2)).toBe(1);
        expect(furnitureLightFalloff(1, 2)).toBeCloseTo(0.25, 12);
        expect(furnitureLightFalloff(-1, 2)).toBeCloseTo(0.25, 12);
        expect(furnitureLightFalloff(2, 2)).toBe(0);
        expect(furnitureLightFalloff(9, 2)).toBe(0);
        // Nearer is always at least as much.
        let last = 1;
        for (let d = 0; d <= 2; d += 0.125) {
            const share = furnitureLightFalloff(d, 2);
            expect(share).toBeLessThanOrEqual(last);
            last = share;
        }
    });

    it('gives nothing for no reach or a distance that is not a number', () => {
        expect(furnitureLightFalloff(0, 0)).toBe(0);
        expect(furnitureLightFalloff(0, -1)).toBe(0);
        expect(furnitureLightFalloff(0, Number.NaN)).toBe(0);
        expect(furnitureLightFalloff(Number.NaN, 2)).toBe(0);
        expect(furnitureLightFalloff(Number.POSITIVE_INFINITY, 2)).toBe(0);
    });
});

describe('pickNearestLights', () => {
    const spots = [
        { id: 'far', x: 10, z: 0 },
        { id: 'near', x: 1, z: 0 },
        { id: 'mid-b', x: 0, z: 3 },
        { id: 'mid-a', x: 3, z: 0 },
        { id: 'next', x: 2, z: 0 },
    ];

    it('keeps at most `max`, nearest the focus first, ties by id', () => {
        expect(pickNearestLights(spots, { x: 0, z: 0 }, 3).map(spot => spot.id)).toEqual(['near', 'next', 'mid-a']);
        expect(pickNearestLights(spots, { x: 0, z: 0 }, 4).map(spot => spot.id)).toEqual(['near', 'next', 'mid-a', 'mid-b']);
        expect(pickNearestLights(spots, { x: 10, z: 0 }, 1).map(spot => spot.id)).toEqual(['far']);
    });

    it('answers the same for any order of the room', () => {
        const forward = pickNearestLights(spots, { x: 0, z: 0 }, 4).map(spot => spot.id);
        const backward = pickNearestLights([...spots].reverse(), { x: 0, z: 0 }, 4).map(spot => spot.id);
        expect(backward).toEqual(forward);
    });

    it('fills a scratch list in place, and picks nothing for none or a non-finite spot', () => {
        const out = [spots[0]];
        expect(pickNearestLights(spots, { x: 0, z: 0 }, 2, out)).toBe(out);
        expect(out.map(spot => spot.id)).toEqual(['near', 'next']);
        expect(pickNearestLights(spots, { x: 0, z: 0 }, 0)).toEqual([]);
        expect(pickNearestLights([{ id: 'nan', x: Number.NaN, z: 0 }], { x: 0, z: 0 }, 2)).toEqual([]);
        expect(pickNearestLights(spots, { x: 0, z: 0 }, spots.length + 5)).toHaveLength(spots.length);
    });
});
