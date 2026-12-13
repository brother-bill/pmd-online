import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { campBiome } from '../../config/camp-biome.config';
import { CAMP_3D_FALLS, CAMP_FALLS_KIND } from '../../config/camp-3d-water.config';
import { campSceneryFor, SCENERY_FOOTPRINT } from '../../config/camp-scenery.config';
import { CAMP_MODEL_BOUNDS } from '../../config/camp-model-bounds.generated';
import { MODEL_REGISTRY } from '../../../../shared/config/model-registry';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson } from '../../../../../testing/home-zone-maps';
import { CampFalls, campFallSheets, drawnGroundAt } from './camp-3d-falls';
import { buildCampGround } from './camp-3d-ground';
import { CAMP_3D } from '../../config/camp-3d.config';
import type { CampLook } from './camp-3d-look';
import { campSceneryPlacements } from './camp-3d-scenery';
import { campYardSquare, decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';

/**
 * The Spring's falls (`camp-3d-falls.ts`): the sheets worked out on the
 * Spring's real ground over its real ledge, and the two draws they make.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

function springWorld() {
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, 'public/maps/heightmaps/spring.png')));
    const door = readDistrictMap(terrainMapJson('spring')).anchors.get('house')!;
    const square = campYardSquare(door, 'spring');
    const tiles = square.w / CELL_PX;
    const world = campWorld(field, {
        yard: { id: EXTERIOR_ID, w: tiles, h: tiles, placed: [] },
        yardOrigin: { x: square.x, y: square.y },
    }, campBiome('spring').world);
    const ledges = campSceneryPlacements(campSceneryFor('spring'), world).filter(p => p.kind === CAMP_FALLS_KIND);
    return { world, ledges };
}

/** What `setLook` reads of the camp's look. */
function look(nightShare: number, sun = 0xffffff, intensity = 3): CampLook {
    return { nightShare, sun: { color: new THREE.Color(sun), intensity } } as unknown as CampLook;
}

/** The centre line's column of five. */
const MID = 2;

const srgb = (hex: number) => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

/**
 * The ground mesh's own triangles whose footprint (x, z) overlaps the
 * points' box: the same vertices and the same triangulation, so a ray
 * straight down at any of the points meets exactly what it meets on the
 * whole mesh (a triangle it can hit lies over the point, so inside the box),
 * at a fraction of the cost.
 */
function trianglesUnder(mesh: THREE.Mesh, points: readonly { x: number; z: number }[]): THREE.Mesh {
    const x0 = Math.min(...points.map(p => p.x));
    const x1 = Math.max(...points.map(p => p.x));
    const z0 = Math.min(...points.map(p => p.z));
    const z1 = Math.max(...points.map(p => p.z));
    const position = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index!;
    const kept: number[] = [];
    for (let t = 0; t < index.count; t += 3) {
        const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
        const xs = corners.map(v => position.getX(v));
        const zs = corners.map(v => position.getZ(v));
        if (Math.max(...xs) < x0 || Math.min(...xs) > x1 || Math.max(...zs) < z0 || Math.min(...zs) > z1) continue;
        kept.push(...corners);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', position);
    geometry.setIndex(kept);
    const patch = new THREE.Mesh(geometry, mesh.material);
    patch.matrixWorld.copy(mesh.matrixWorld);
    patch.matrixAutoUpdate = false;
    return patch;
}

describe('the falls\' anchors', () => {
    it('lie on the ledge model, inside its unit cube: each fall across its face, the profile curling out and down from the lip', () => {
        const bounds = CAMP_MODEL_BOUNDS[`scenery_${CAMP_FALLS_KIND}`];
        const height = bounds.max[1] - bounds.min[1];
        for (const sheet of CAMP_3D_FALLS.sheets) {
            expect(sheet.x - sheet.half).toBeGreaterThan(bounds.min[0]);
            expect(sheet.x + sheet.half).toBeLessThan(bounds.max[0]);
        }
        // Side by side, never overlapping: three falls, not one sheet.
        const sorted = [...CAMP_3D_FALLS.sheets].sort((a, b) => a.x - b.x);
        for (let i = 1; i < sorted.length; i++) expect(sorted[i].x - sorted[i].half).toBeGreaterThan(sorted[i - 1].x + sorted[i - 1].half);
        const { profile } = CAMP_3D_FALLS;
        for (let i = 1; i < profile.length; i++) {
            expect(profile[i][0], 'down').toBeLessThan(profile[i - 1][0]);
            expect(profile[i][1], 'out').toBeGreaterThan(profile[i - 1][1]);
        }
        // The lip just under the model's top; the face just in front of the model's front, never floating past it.
        expect(profile[0][0]).toBeLessThan(height);
        expect(profile[0][0]).toBeGreaterThan(height * 0.8);
        const face = profile[profile.length - 1][1];
        expect(face).toBeLessThanOrEqual(bounds.max[2]);
        expect(face).toBeGreaterThan(bounds.max[2] * 0.75);
    });
});

describe('the Spring\'s falls on its ground', () => {
    const { world, ledges } = springWorld();
    const pool = world.waters.find(water => water.id === 'spring-pool')!;

    it('stand over the one ledge the Spring has, three sheets', () => {
        expect(ledges.map(p => p.id)).toEqual(['ledge']);
        expect(campFallSheets(ledges[0], world)).toHaveLength(CAMP_3D_FALLS.sheets.length);
    });

    it('start at the lip, fall down the face, and run down the bank into the pool, ending under its water line', () => {
        const ledge = ledges[0];
        const size = MODEL_REGISTRY[ledge.slot].scale * ledge.scale;
        const halfDepth = SCENERY_FOOTPRINT[CAMP_FALLS_KIND].hz * size;
        for (const fall of campFallSheets(ledge, world)) {
            const top = fall.rows[0];
            for (const point of top) expect(point.y).toBeCloseTo(ledge.y + CAMP_3D_FALLS.profile[0][0] * size, 6);
            // Across the ledge's own width, on its face, out of the model's back.
            for (const row of fall.rows) for (const point of row) expect(Math.abs(point.x - ledge.x)).toBeLessThan(ledge.hx);
            expect(top[MID].z).toBeGreaterThan(ledge.z);
            expect(top[MID].z).toBeLessThan(ledge.z + halfDepth);
            // The foot: in the pool, on its water.
            const { foot } = fall;
            expect(foot.x).toBeGreaterThan(pool.rect.x);
            expect(foot.x).toBeLessThan(pool.rect.x + pool.rect.w);
            expect(foot.z).toBeGreaterThan(pool.rect.z);
            expect(foot.z).toBeLessThan(pool.rect.z + pool.rect.h);
            expect(foot.y).toBe(pool.waterY);
            expect(world.heightAt(foot.x, foot.z)).toBeLessThan(pool.waterY);
            // A bank of a world unit or so, not the whole pool: the fall comes in at the near shore.
            expect(foot.z - top[MID].z).toBeLessThan(CAMP_3D_FALLS.run);
            const last = fall.rows[fall.rows.length - 1];
            expect(last[MID].y).toBeCloseTo(pool.waterY - CAMP_3D_FALLS.under, 6);
            expect(fall.above[fall.above.length - 1][MID]).toBeLessThan(0);
            expect(fall.above[0][MID]).toBeGreaterThan(2);
        }
    });

    it('lies inside the lawn\'s keep-out box at the ledge\'s foot (`Camp3dScene`: no blade stands over a sheet), the ledge square to it', () => {
        const ledge = ledges[0];
        // The scene's box is axis-aligned: a turned ledge would need a turned box.
        expect(ledge.yaw).toBe(0);
        for (const fall of campFallSheets(ledge, world)) {
            for (const row of fall.rows.slice(CAMP_3D_FALLS.profile.length)) {
                for (const point of row.filter(p => p.y > pool.waterY)) {
                    expect(Math.abs(point.x - ledge.x)).toBeLessThan(ledge.hx * 0.75);
                    expect(point.z).toBeGreaterThan(ledge.z);
                    expect(point.z).toBeLessThan(ledge.z + ledge.hz * 1.3);
                }
            }
        }
    });

    it('lies over the ground as it is DRAWN, never through it: a ray down from every point above the water meets the ground mesh under it', () => {
        const points = campFallSheets(ledges[0], world).flatMap(fall => fall.rows.slice(CAMP_3D_FALLS.profile.length).flatMap(row => row.filter(p => p.y > pool.waterY)));
        const ground = buildCampGround(world, { size: CAMP_3D.world.size, coarseStep: CAMP_3D.world.coarseStep });
        ground.mesh.updateMatrixWorld(true);
        const under = trianglesUnder(ground.mesh, points);
        // A patch of the ground, not all of it: the whole mesh cost ~10 ms a ray (#4891's sibling).
        expect(under.geometry.index!.count).toBeLessThan(ground.mesh.geometry.index!.count / 50);
        const ray = new THREE.Raycaster();
        const down = new THREE.Vector3(0, -1, 0);
        const castDown = (mesh: THREE.Mesh, point: { x: number; y: number; z: number }) => {
            ray.set(new THREE.Vector3(point.x, point.y + 5, point.z), down);
            return ray.intersectObject(mesh)[0];
        };
        for (const point of points) {
            const hit = castDown(under, point);
            expect(hit, `${point.x},${point.z}`).toBeDefined();
            expect(point.y - hit.point.y, `${point.x},${point.z}`).toBeGreaterThan(CAMP_3D_FALLS.lift * 0.9);
            // …and the reading the sheet takes is that mesh's own.
            expect(drawnGroundAt(world, point.x, point.z)).toBeCloseTo(hit.point.y, 4);
        }
        // The patch meets the same ground the whole mesh does: a few rays cast against both.
        for (const point of [points[0], points[points.length >> 1], points[points.length - 1]]) {
            expect(castDown(ground.mesh, point).point).toEqual(castDown(under, point).point);
        }
        expect(points.length).toBeGreaterThan(60);
        under.geometry.dispose();
        ground.dispose();
    });

    it('never dips into the ground it runs down, and only ever flows on, never back', () => {
        for (const fall of campFallSheets(ledges[0], world)) {
            const bank = fall.rows.slice(CAMP_3D_FALLS.profile.length);
            expect(bank.length).toBeGreaterThan(3);
            for (const row of bank) {
                for (const point of row) {
                    const floor = pool.waterY - CAMP_3D_FALLS.under;
                    expect(point.y).toBeGreaterThanOrEqual(Math.min(world.heightAt(point.x, point.z) + CAMP_3D_FALLS.lift, Math.max(floor, world.heightAt(point.x, point.z))) - 1e-6);
                }
            }
            for (let i = 1; i < fall.along.length; i++) expect(fall.along[i]).toBeGreaterThan(fall.along[i - 1]);
            for (let i = 1; i < fall.rows.length; i++) expect(fall.rows[i][MID].y).toBeLessThanOrEqual(fall.rows[i - 1][MID].y + 1e-6);
        }
    });
});

describe('CampFalls', () => {
    const { world, ledges } = springWorld();
    const water = campBiome('spring').water;

    it('is two draws for every fall: the sheet and the foot, neither casting a shadow, both blended out of the depth buffer', () => {
        const falls = new CampFalls(ledges, world, water);
        const meshes: THREE.Mesh[] = [];
        falls.group.traverse(object => {
            if (object instanceof THREE.Mesh) meshes.push(object);
        });
        expect(meshes.map(mesh => mesh.name)).toEqual(['camp-3d-falls:sheet', 'camp-3d-falls:foot']);
        expect(falls.meshes).toEqual(meshes);
        for (const mesh of meshes) {
            const material = mesh.material as THREE.ShaderMaterial;
            expect([mesh.castShadow, mesh.receiveShadow, mesh.userData['castsNoShadow']]).toEqual([false, false, true]);
            expect([material.transparent, material.depthWrite, material.fog]).toEqual([true, false, true]);
            expect(mesh.renderOrder).toBe(CAMP_3D_FALLS.renderOrder);
        }
        // Three falls of five columns; a foam patch and the mist cards over each foot.
        expect(falls.falls).toHaveLength(3);
        expect(falls.foot.geometry.getAttribute('position').count).toBe(3 * 4 * (1 + CAMP_3D_FALLS.mist.puffs));
        const sheetPoints = falls.falls.reduce((sum, fall) => sum + fall.rows.length * 5, 0);
        expect(falls.sheet.geometry.getAttribute('position').count).toBe(sheetPoints);
        falls.dispose();
    });

    it('runs on the scene\'s clock, both draws on one uniform: 0 holds the sheet and the mist still', () => {
        const falls = new CampFalls(ledges, world, water);
        falls.setTime(12.5);
        for (const mesh of falls.meshes) expect((mesh.material as THREE.ShaderMaterial).uniforms['uTime'].value).toBe(12.5);
        falls.setTime(0);
        for (const mesh of falls.meshes) expect((mesh.material as THREE.ShaderMaterial).uniforms['uTime'].value).toBe(0);
        falls.dispose();
    });

    it('takes the pool\'s colours, the night\'s by the night\'s share, and its crests the light\'s', () => {
        const falls = new CampFalls(ledges, world, water);
        const u = falls.sheet.material.uniforms;
        falls.setLook(look(0, 0xffcc88, 1.5));
        expect((u['uShallow'].value as THREE.Color).getHex()).toBe(srgb(water.shallow).getHex());
        expect((u['uDeep'].value as THREE.Color).getHex()).toBe(srgb(water.deep).getHex());
        expect((u['uFoam'].value as THREE.Color).getHex()).toBe(srgb(water.foam).getHex());
        const light = u['uLight'].value as THREE.Color;
        expect(light.r).toBeGreaterThan(light.b);
        falls.setLook(look(1));
        expect((u['uShallow'].value as THREE.Color).getHex()).toBe(srgb(water.nightShallow).getHex());
        expect((u['uDeep'].value as THREE.Color).getHex()).toBe(srgb(water.nightDeep).getHex());
        expect((u['uFoam'].value as THREE.Color).getHex()).toBe(srgb(water.nightFoam).getHex());
        // The foot's foam is the sheet's; the mist is whiter than it by day.
        const foot = falls.foot.material.uniforms;
        expect(foot['uFoam'].value).toBe(u['uFoam'].value);
        falls.setLook(look(0));
        const mist = foot['uMist'].value as THREE.Color;
        const foam = foot['uFoam'].value as THREE.Color;
        expect(mist.r + mist.g + mist.b).toBeGreaterThan(foam.r + foam.g + foam.b);
        falls.dispose();
    });

    it('frees both draws and leaves the scene on dispose', () => {
        const falls = new CampFalls(ledges, world, water);
        const parent = new THREE.Group();
        parent.add(falls.group);
        falls.dispose();
        expect(parent.children).toEqual([]);
    });
});
