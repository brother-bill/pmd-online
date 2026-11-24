import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { graphicsPreset, GRAPHICS_PRESET_ORDER } from '../../../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { orbitPosition } from '../../../../shared/lib/three/orbit-placement';
import { readGrayPng } from '../../../../../testing/gray-png';
import { armInterval, clearArm, insideAnyBound, insideBound, type FoliageBound } from './camp-3d-camera-clear';
import { CampFoliage, FULL_FOLIAGE } from './camp-3d-foliage';
import { foliageUniforms } from './camp-3d-materials';
import { decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';
import { CAMP_CROWNS } from './camp-3d-crowns';

/**
 * The camp camera never stands inside a plant (owner playtest 2026-11-04:
 * a turn right from the east road put the lens in a conifer and the frame
 * went flat green). `clearArm` shortens the arm; these walk every yaw the
 * stage-set camera can show (its stops and the turns between them) and
 * every zoom it allows, from the Forest camp's real arrival point, over the
 * real heightmap and the forest as each video preset draws it.
 */

const APP_ROOT = ['.', 'apps/pmd-online'].find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

/** The Forest camp's arrival point: its map's `spawn` station, by the east road. */
function forestSpawn(): { x: number; y: number } {
    const map = JSON.parse(readFileSync(join(APP_ROOT, 'public/maps/forest.json'), 'utf8')) as {
        layers: { type: string; objects?: { name?: string; x: number; y: number }[] }[];
    };
    const spawn = map.layers.flatMap(layer => layer.objects ?? []).find(object => object.name === 'spawn');
    if (!spawn) throw new Error('forest.json has no spawn station');
    return { x: spawn.x, y: spawn.y };
}

const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, 'public/maps/heightmaps/forest.png')));
// The yard as the tier-0 Forest camp lays it (`plotBase().yard` in the game).
const world = campWorld(field, { yard: { id: EXTERIOR_ID, w: 5, h: 5, placed: [] }, yardOrigin: { x: 188, y: 164 } });
const foliage = new CampFoliage(world, foliageUniforms(), FULL_FOLIAGE, undefined, undefined, { crowns: CAMP_CROWNS });

const spawn = forestSpawn();
const feet = field.toWorld(spawn.x, spawn.y);
const pivot = new THREE.Vector3(feet.x, world.heightAt(feet.x, feet.z) + CAMP_3D.view.pivotRise, feet.z);

const { camera } = CAMP_3D;
const { arm } = CAMP_3D.cameraClear;
/** Every azimuth a turn passes through, stop to stop, at 0.02 rad. */
const YAWS = Array.from(
    { length: Math.round((camera.stops[camera.stops.length - 1] - camera.stops[0]) / 0.02) + 1 },
    (_, i) => camera.stops[0] + i * 0.02,
);
/** Every zoom, min to max, at a quarter unit. */
const ZOOMS = Array.from(
    { length: Math.round((camera.maxDistance - camera.minDistance) / 0.25) + 1 },
    (_, i) => camera.minDistance + i * 0.25,
);

function lensFor(az: number, dist: number): THREE.Vector3 {
    return orbitPosition({ az, polar: camera.pitch, dist }, pivot, new THREE.Vector3());
}

describe('clearArm, from the Forest camp\'s arrival point', () => {
    it('the arrival point is the east road\'s, standing clear of every plant', () => {
        expect(spawn.x).toBeGreaterThan(field.widthPx / 2);
        foliage.applyGraphics(graphicsPreset('ultra'));
        expect(insideAnyBound(pivot, foliage.solidBounds)).toBe(false);
    });

    it('without it, some yaw and zoom from there would put the lens inside a plant (the bug)', () => {
        foliage.applyGraphics(graphicsPreset('medium'));
        const bounds = foliage.solidBounds;
        const inside = YAWS.some(az => ZOOMS.some(dist => insideAnyBound(lensFor(az, dist), bounds)));
        expect(inside).toBe(true);
    });

    it.each(GRAPHICS_PRESET_ORDER)('at %s, no allowed yaw or zoom leaves the lens inside a plant, or nearer one than the margin', preset => {
        foliage.applyGraphics(graphicsPreset(preset));
        const bounds = foliage.solidBounds;
        expect(bounds.length).toBeGreaterThan(0);
        const offenders: string[] = [];
        for (const az of YAWS) {
            for (const dist of ZOOMS) {
                const lens = lensFor(az, dist);
                const t = clearArm(pivot, lens, bounds, arm);
                const at = lens.sub(pivot).multiplyScalar(t).add(pivot);
                // Clear by the margin (a hair under it, for the float on the boundary).
                if (insideAnyBound(at, bounds, arm.margin * 0.98)) offenders.push(`az ${az.toFixed(2)} dist ${dist}`);
            }
        }
        expect(offenders).toEqual([]);
    });
});

describe('clearArm', () => {
    const pivot0 = { x: 0, y: 1, z: 0 };
    const lens0 = { x: 0, y: 5, z: 10 };
    const clearance = { margin: 0.5, minLength: 1 };
    const tree = (z: number, r = 1): FoliageBound => ({ x: 0, z, r, y0: 0, y1: 8 });

    it('keeps the whole arm when nothing is on it', () => {
        expect(clearArm(pivot0, lens0, [{ x: 30, z: 0, r: 2, y0: 0, y1: 9 }], clearance)).toBe(1);
    });

    it('pulls a lens inside a tree in to the near side of it, by the margin', () => {
        const t = clearArm(pivot0, lens0, [tree(10)], clearance);
        const at = { x: 0, y: 1 + 4 * t, z: 10 * t };
        expect(insideBound(at, tree(10), clearance.margin * 0.999)).toBe(false);
        expect(t).toBeCloseTo((10 - 1.5) / 10, 6);
    });

    it('keeps the lens out in a gap: the nearer tree is the fade\'s', () => {
        expect(clearArm(pivot0, lens0, [tree(5)], clearance)).toBe(1);
    });

    it('steps past back-to-back trees, and never under the minimum length', () => {
        const t = clearArm(pivot0, lens0, [tree(10), tree(7.6)], clearance);
        expect(t).toBeCloseTo((7.6 - 1.5) / 10, 6);
        const boxed = clearArm(pivot0, lens0, [{ x: 0, z: 0, r: 20, y0: -5, y1: 20 }], clearance);
        expect(boxed * Math.hypot(4, 10)).toBeCloseTo(1, 6);
    });

    it('armInterval misses a bound above or beside the arm', () => {
        expect(armInterval(pivot0, lens0, { x: 0, z: 5, r: 1, y0: 9, y1: 12 }, 0)).toBeNull();
        expect(armInterval(pivot0, lens0, { x: 5, z: 5, r: 1, y0: 0, y1: 12 }, 0)).toBeNull();
    });
});
