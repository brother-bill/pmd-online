import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { campBiome } from '../../config/camp-biome.config';
import { campPickupsFor } from '../../../../shared/config/camp/camp-pickups.config';
import { CAMP_SCENERY, campSceneryFor, SCENERY_FOOTPRINT, SOLID_OVERHANG_PX, type CampSceneryPiece } from '../../config/camp-scenery.config';
import { FRIEND_PLOT_SIGNS } from '../../config/friend-plots';
import { CAMP_SCENERY_KINDS, MODEL_REGISTRY, type SceneryKind } from '../../../../shared/config/model-registry';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { MODEL_FILE } from '../../../../shared/lib/three/pmd-model-library';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson, terrainObstacles } from '../../../../../testing/home-zone-maps';
import { campSolidBoxes, reachGrid } from '../../../../../testing/station-reach';
import type { Camp3dModelSource } from './camp-3d-props';
import { CampScenery, campSceneryPlacements, footprintPoints, sceneryShown, type SceneryPlacement } from './camp-3d-scenery';
import { campYardSquare, decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';

/**
 * The camps' authored landscaping (#3519, doc 67 §14): each camp's list
 * against its real ground, then the pieces as the scene stands them.
 *
 * The pieces are not solid (doc 67 §5.1): the 3D view draws the 2D walker,
 * and a solid piece would need a 2D box the narrow banks have no room for.
 * So every footprint stays where no walker can stand: this spec floods each
 * camp from its arrival point, the house's boxes in, and holds each
 * footprint `WALKER_CLEAR_PX` (half a sprite) clear of every cell the walker
 * reaches. That alone keeps them off the yard, the signs, the pickups and
 * every route; the other checks say so in their own words.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

/** Half a walker's sprite, px: a footprint this close to where the walker's feet go would show him standing in it. */
const WALKER_CLEAR_PX = 16;

/** Past the path's inner half-width by this much, world units: off its bare dirt (`CampWorld.dirtWeight` fades out by 1.15). */
const PATH_DIRT_PAD = 0.6;

/** Past a decal's flat ground, world units: the ground under a walk-over piece is flat to this. */
const DECAL_FLAT = 0.03;

/** A walk-over decal's highest point over the ground the walker stands on, world units (≈ 4 px of sprite). */
const DECAL_MAX_RISE = 0.13;

const CAMPS_WITH_SCENERY = Object.keys(CAMP_SCENERY) as (keyof typeof CAMP_SCENERY & string)[];

it('authors scenery for all seven camps, each with a heightmap', () => {
    expect(CAMPS_WITH_SCENERY.sort()).toEqual(['canyon', 'cavestop', 'cliff', 'forest', 'garden', 'snow', 'spring']);
    for (const camp of CAMPS_WITH_SCENERY) expect(existsSync(join(APP_ROOT, `public/maps/heightmaps/${camp}.png`)), camp).toBe(true);
});

describe.each(CAMPS_WITH_SCENERY)('the %s\'s authored scenery', camp => {
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${camp}.png`)));
    const map = readDistrictMap(terrainMapJson(camp));
    const point = (name: string) => {
        const anchor = map.anchors.get(name);
        if (!anchor) throw new Error(`${camp}.json has no ${name} point`);
        return anchor;
    };
    const door = point('house');
    const yardSquare = campYardSquare(door);
    const tiles = yardSquare.w / CELL_PX;
    const world = campWorld(field, {
        yard: { id: EXTERIOR_ID, w: tiles, h: tiles, placed: [] },
        yardOrigin: { x: yardSquare.x, y: yardSquare.y },
    }, campBiome(camp).world);
    const pieces = campSceneryFor(camp);
    const placements = campSceneryPlacements(pieces, world);
    const px = (value: number) => value / field.worldPerPx;
    /** A placement's footprint in painting px, sampled densely enough for a 2 px grid. */
    const footprintPx = (p: SceneryPlacement) => footprintPoints(p, 1, 6).map(at => ({ x: px(at.x), y: px(at.z) }));
    const decal = (p: SceneryPlacement) => SCENERY_FOOTPRINT[p.kind].walkOver !== undefined;

    it('is authored with unique ids, only the camp\'s own kinds, and a small hero set', () => {
        expect(pieces.length).toBeGreaterThan(0);
        expect(new Set(pieces.map(piece => piece.id)).size).toBe(pieces.length);
        const own: readonly string[] = CAMP_SCENERY_KINDS[camp];
        expect(pieces.filter(piece => !own.includes(piece.kind)).map(piece => piece.id)).toEqual([]);
        // The frame of the set, not the bulk of it: Low draws heroes and dressing, so both stay few.
        expect(pieces.filter(piece => piece.rank === 'hero').length).toBeLessThanOrEqual(16);
        expect(pieces.filter(piece => piece.rank !== 'detail').length).toBeLessThanOrEqual(24);
        if (camp === 'forest') {
            // The pilot stands every kind it made, and at least eight heroes.
            const kinds = new Set(pieces.map(piece => piece.kind));
            expect(own.filter(kind => !kinds.has(kind as SceneryKind))).toEqual([]);
            expect(pieces.filter(piece => piece.rank === 'hero').length).toBeGreaterThanOrEqual(8);
        }
    });

    it('keeps every footprint off the ground a walker reaches, the house boxes in (a solid piece on its box, a decal excepted)', () => {
        const grid = reachGrid(terrainObstacles(camp), point('spawn'), undefined, campSolidBoxes(camp, door));
        // The flood's open cells are body centres; a footprint must stay clear of each by half a sprite.
        const reach = Math.ceil(WALKER_CLEAR_PX / grid.step);
        const touched = (x: number, y: number): boolean => {
            const cx = Math.floor(x / grid.step);
            const cy = Math.floor(y / grid.step);
            for (let gy = cy - reach; gy <= cy + reach; gy++) {
                for (let gx = cx - reach; gx <= cx + reach; gx++) {
                    if (gx < 0 || gy < 0 || gx >= grid.cols || gy >= grid.rows) continue;
                    if (grid.open[gy * grid.cols + gx]) return true;
                }
            }
            return false;
        };
        let opened = 0;
        for (const cell of grid.open) opened += cell;
        // A broken flood cannot pass empty.
        expect(opened).toBeGreaterThan(3_000);
        const bad = placements.filter(p => !p.solid && !decal(p) && footprintPx(p).some(at => touched(at.x, at.y))).map(p => p.id);
        expect(bad).toEqual([]);
    });

    it('stands a solid piece on its own map box: its ground contact inside it, and the box one of the map\'s colliders', () => {
        const boxes = terrainObstacles(camp).colliders.flatMap(c => (c.kind === 'rect' ? [c] : []));
        for (const p of placements.filter(p => p.solid)) {
            const box = p.solid!;
            expect(boxes.some(c => c.x === box.x && c.y === box.y && c.w === box.w && c.h === box.h), p.id).toBe(true);
            // Its ground contact (`base`): a rock's whole foot, a dead tree's trunk and roots under its branches.
            const contact = footprintPoints(p, SCENERY_FOOTPRINT[p.kind].base, 6).map(at => ({ x: px(at.x), y: px(at.z) }));
            const out = contact.filter(at => at.x < box.x - SOLID_OVERHANG_PX || at.x > box.x + box.w + SOLID_OVERHANG_PX
                || at.y < box.y - SOLID_OVERHANG_PX || at.y > box.y + box.h + SOLID_OVERHANG_PX);
            expect(out, p.id).toEqual([]);
        }
    });

    it('lays a walk-over decal flat on flat ground, its face under the walker\'s feet and its top no step (a bridge\'s rails outside its deck)', () => {
        for (const p of placements.filter(decal)) {
            // The ground the walker stands on: a bridge's river runs on under it, cut by the world.
            const ground = footprintPoints(p, 1, 6).map(at => world.walkHeightAt(at.x, at.z));
            expect(Math.max(...ground) - Math.min(...ground), p.id).toBeLessThanOrEqual(DECAL_FLAT);
            const { deck } = SCENERY_FOOTPRINT[p.kind].walkOver!;
            if (deck === undefined) expect(p.y + p.height - Math.max(...ground), p.id).toBeLessThanOrEqual(DECAL_MAX_RISE);
            expect(p.y + p.height * SCENERY_FOOTPRINT[p.kind].walkOver!.surface, p.id).toBeCloseTo(Math.max(...ground) + CAMP_3D.scenery.decalLift, 9);
        }
    });

    it('stays off the yard square, the signs, the door, the spawn and the pickups (a painted solid prop where the painting has it)', () => {
        const inYard = (at: { x: number; y: number }) =>
            at.x >= yardSquare.x && at.x <= yardSquare.x + yardSquare.w && at.y >= yardSquare.y && at.y <= yardSquare.y + yardSquare.h;
        const marks = [point('spawn'), door, point('sign'), ...FRIEND_PLOT_SIGNS[camp], ...campPickupsFor(camp)];
        for (const p of placements) {
            const foot = footprintPx(p);
            // A solid piece is the painting's own lump on the 2D map's own box: the 2D camp already has it
            // there, and the yard refuses a cell on a map box (`blockedYardCells`), so no yard piece meets it.
            if (p.solid) continue;
            expect(foot.some(inYard), p.id).toBe(false);
            for (const mark of marks) {
                const nearest = Math.min(...foot.map(at => Math.hypot(at.x - mark.x, at.y - mark.y)));
                expect(nearest, `${p.id} by (${mark.x},${mark.y})`).toBeGreaterThanOrEqual(BALANCE.walkUpPromptRadiusPx);
            }
        }
    });

    it('stays off the 3D world\'s path dirt and out of the water (a bridge over it), near the camp', () => {
        const { path } = CAMP_3D.world;
        for (const p of placements) {
            const bridge = SCENERY_FOOTPRINT[p.kind].walkOver?.deck !== undefined;
            for (const at of footprintPoints(p)) {
                expect(world.pathDistance(at.x, at.z), p.id).toBeGreaterThan(path.innerHalfWidth + PATH_DIRT_PAD);
                if (!bridge) expect(world.pondField(at.x, at.z), p.id).toBeGreaterThan(1.12);
            }
            // Hero dressing round the clearing, never lost in the far woods.
            expect(world.campDistance(p.x, p.z), p.id).toBeLessThan(2);
        }
    });

    it('keeps the walker on a bridge\'s deck: every body it holds over the river between its rails', () => {
        const grid = reachGrid(terrainObstacles(camp), point('spawn'), undefined, campSolidBoxes(camp, door));
        for (const p of placements.filter(p => SCENERY_FOOTPRINT[p.kind].walkOver?.deck !== undefined)) {
            const deckHalf = px(p.hz * SCENERY_FOOTPRINT[p.kind].walkOver!.deck!);
            let onIt = 0;
            for (let gy = 0; gy < grid.rows; gy++) {
                for (let gx = 0; gx < grid.cols; gx++) {
                    if (!grid.open[gy * grid.cols + gx]) continue;
                    const dx = (gx + 0.5) * grid.step - px(p.x);
                    const dy = (gy + 0.5) * grid.step - px(p.z);
                    // Into the bridge's own frame: along its span, and across it.
                    const along = dx * Math.cos(p.yaw) - dy * Math.sin(p.yaw);
                    const across = dx * Math.sin(p.yaw) + dy * Math.cos(p.yaw);
                    if (Math.abs(along) > px(p.hx) || Math.abs(across) > px(p.hz)) continue;
                    // Over the river: where the bridge is all that holds the walker up.
                    const wpp = field.worldPerPx;
                    if (world.riverCutAt((gx + 0.5) * grid.step * wpp, (gy + 0.5) * grid.step * wpp) <= 0) continue;
                    onIt++;
                    // The body's half (8 px) inside the deck's band, never on a rail.
                    expect(Math.abs(across) + 8, `${p.id} (${(gx + 0.5) * grid.step},${(gy + 0.5) * grid.step})`).toBeLessThanOrEqual(deckHalf + 0.5);
                }
            }
            expect(onIt, p.id).toBeGreaterThan(0);
        }
    });

    it('never stands two pieces in each other', () => {
        const inside = (at: { x: number; z: number }, p: SceneryPlacement) => {
            const dx = at.x - p.x;
            const dz = at.z - p.z;
            // Back into the piece's own frame (the inverse of `footprintPoints`' turn).
            const lx = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
            const lz = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
            // Touching is not standing in: a run's panels (`sceneryPanels`) and two runs laid end to end share an edge.
            const touch = 1e-9;
            return Math.abs(lx) < p.hx - touch && Math.abs(lz) < p.hz - touch;
        };
        const clashes: string[] = [];
        for (const a of placements) {
            for (const b of placements) {
                if (a !== b && footprintPoints(a, 1, 4).some(at => inside(at, b))) clashes.push(`${a.id}/${b.id}`);
            }
        }
        expect(clashes).toEqual([]);
    });

    it('stands each piece on its ground: sunk a little under the lowest point of its base, never floating', () => {
        const { sink } = CAMP_3D.scenery;
        for (const p of placements.filter(p => !decal(p))) {
            const base = footprintPoints(p, SCENERY_FOOTPRINT[p.kind].base).map(at => world.heightAt(at.x, at.z));
            const lowest = Math.min(...base);
            expect(p.y, p.id).toBeLessThan(lowest);
            expect(lowest - p.y, p.id).toBeLessThanOrEqual(sink.max + 1e-9);
            expect(p.height, p.id).toBeCloseTo(2 * MODEL_REGISTRY[p.slot].yOffset * p.scale, 9);
        }
    });
});

describe('campSceneryPlacements', () => {
    const world = campWorld(campTestField(), { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN });
    const piece = (over: Partial<CampSceneryPiece> = {}): CampSceneryPiece => ({ id: 'p', kind: 'log_fallen', x: 128, y: 128, yaw: 90, rank: 'hero', ...over });

    it('maps painting px to world units, turns by yaw in degrees and sizes by the slot and the piece', () => {
        const [p] = campSceneryPlacements([piece({ scale: 0.5 })], world);
        const row = MODEL_REGISTRY.scenery_log_fallen;
        expect(p.x).toBeCloseTo(128 * world.field.worldPerPx);
        expect(p.z).toBeCloseTo(128 * world.field.worldPerPx);
        expect(p.yaw).toBeCloseTo(Math.PI / 2);
        expect(p.hx).toBeCloseTo(SCENERY_FOOTPRINT.log_fallen.hx * row.scale * 0.5);
        expect(p.slot).toBe('scenery_log_fallen');
    });

    it('turns a footprint as three.js turns the model: a quarter turn lays its width along z', () => {
        const [p] = campSceneryPlacements([piece()], world);
        const along = footprintPoints(p).map(at => at.z - p.z);
        const across = footprintPoints(p).map(at => at.x - p.x);
        expect(Math.max(...along)).toBeCloseTo(p.hx, 6);
        expect(Math.max(...across)).toBeCloseTo(p.hz, 6);
    });

    it('stands on the lowest ground under its base on a slope', () => {
        // The test field climbs east past px 212.
        const [p] = campSceneryPlacements([piece({ x: 260, yaw: 0, kind: 'boulder' })], world);
        const west = world.heightAt(p.x - p.hx, p.z);
        const east = world.heightAt(p.x + p.hx, p.z);
        expect(east).toBeGreaterThan(west);
        expect(p.y).toBeLessThan(west);
    });
});

describe('sceneryShown', () => {
    it('draws nothing on the software row, the heroes and dressing from Low and the detail where the grass grows', () => {
        const rows = ['software', 'low', 'medium', 'high', 'ultra'] as const;
        const shown = (rank: 'hero' | 'dressing' | 'detail') => rows.map(row => sceneryShown(rank, graphicsPreset(row)));
        expect(shown('hero')).toEqual([false, true, true, true, true]);
        expect(shown('dressing')).toEqual([false, true, true, true, true]);
        expect(shown('detail')).toEqual([false, false, true, true, true]);
    });
});

/** One instance's matrix. */
function instance(mesh: THREE.InstancedMesh, index: number): THREE.Matrix4 {
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(index, matrix);
    return matrix;
}

describe('CampScenery', () => {
    const world = campWorld(campTestField(), { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN });
    const placements = campSceneryPlacements([
        { id: 'log', kind: 'log_fallen', x: 120, y: 120, yaw: 0, rank: 'hero' },
        { id: 'fern', kind: 'fern', x: 180, y: 180, yaw: 0, rank: 'detail' },
    ], world);
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));

    /** A source that hands back a model for `shipped` slots, as the library does for a shipped row. */
    function source(shipped: readonly string[], file = 'a') {
        const asked: string[] = [];
        const models: Camp3dModelSource = {
            load: (id, placeholder) => {
                asked.push(id);
                if (!shipped.includes(id)) return Promise.resolve(placeholder);
                const model = new THREE.Group();
                model.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
                model.userData[MODEL_FILE] = `${id}.${file}`;
                return Promise.resolve(model);
            },
        };
        return { models, asked };
    }

    it('draws nothing and takes no ground while every slot is a placeholder', async () => {
        const { models, asked } = source([]);
        let changes = 0;
        const scenery = new CampScenery(placements, models, () => changes++);
        scenery.applyGraphics(graphicsPreset('high'));
        await settle();
        expect(asked).toEqual(['scenery_log_fallen', 'scenery_fern']);
        let meshes = 0;
        scenery.group.traverse(child => { if ((child as THREE.Mesh).isMesh) meshes++; });
        expect(meshes).toBe(0);
        expect(scenery.keepOut()).toEqual([]);
        expect(scenery.bounds()).toEqual([]);
        expect(changes).toBe(0);
        expect(scenery.counts()).toEqual({ placed: 2, shown: 2, models: 0, kinds: 0 });
    });

    it('stands a shipped model in its piece, takes its ground and tells the scene', async () => {
        const { models } = source(['scenery_log_fallen']);
        let changes = 0;
        const scenery = new CampScenery(placements, models, () => changes++);
        scenery.applyGraphics(graphicsPreset('high'));
        await settle();
        expect(changes).toBe(1);
        expect(scenery.counts()).toMatchObject({ models: 1, kinds: 1 });
        const [log] = placements;
        const [circle] = scenery.keepOut();
        expect(circle.x).toBeCloseTo(log.x);
        expect(circle.r).toBeCloseTo(Math.hypot(log.hx, log.hz) + CAMP_3D.scenery.keepOutPad);
        const mesh = scenery.group.getObjectByName('camp-3d-model:scenery_log_fallen') as THREE.InstancedMesh;
        expect(mesh.isInstancedMesh).toBe(true);
        expect([mesh.count, mesh.castShadow, mesh.receiveShadow]).toEqual([1, true, true]);
        const at = new THREE.Vector3().setFromMatrixPosition(instance(mesh, 0));
        expect(at.toArray().map(n => +n.toFixed(5))).toEqual([log.x, log.y, log.z].map(n => +n.toFixed(5)));
        expect(scenery.bounds()[0].y1).toBeCloseTo(log.y + log.height);
    });

    it('draws every piece of a kind as one instanced mesh a model mesh: one load, its pieces placed, turned and scaled', async () => {
        const rocks = campSceneryPlacements([
            { id: 'rock-a', kind: 'rock_mossy_a', x: 120, y: 120, yaw: 0, rank: 'hero' },
            { id: 'rock-b', kind: 'rock_mossy_a', x: 200, y: 140, yaw: 90, scale: 0.5, rank: 'dressing' },
            { id: 'rock-c', kind: 'rock_mossy_a', x: 160, y: 220, yaw: 0, rank: 'detail' },
        ], world);
        const asked: string[] = [];
        const geometry = new THREE.BoxGeometry();
        const material = new THREE.MeshStandardMaterial();
        const models: Camp3dModelSource = {
            load: id => {
                asked.push(id);
                // Two meshes, the second lifted inside the file, as a library clone stands its scene scaled and lifted.
                const model = new THREE.Group();
                const scene = new THREE.Group();
                scene.scale.setScalar(2);
                const lifted = new THREE.Mesh(geometry, material);
                lifted.position.y = 0.5;
                scene.add(new THREE.Mesh(geometry, material), lifted);
                model.add(scene);
                model.userData[MODEL_FILE] = id;
                return Promise.resolve(model);
            },
        };
        const scenery = new CampScenery(rocks, models);
        scenery.applyGraphics(graphicsPreset('high'));
        await settle();
        expect(asked).toEqual(['scenery_rock_mossy_a']);
        const meshes: THREE.InstancedMesh[] = [];
        scenery.group.traverse(child => { if ((child as THREE.InstancedMesh).isInstancedMesh) meshes.push(child as THREE.InstancedMesh); });
        expect(meshes.map(mesh => mesh.count)).toEqual([3, 3]);
        // The library's geometry and material, never a copy.
        expect(meshes.every(mesh => mesh.geometry === geometry && mesh.material === material)).toBe(true);
        expect(scenery.counts()).toEqual({ placed: 3, shown: 3, models: 3, kinds: 1 });
        // The second rock: a quarter turn, half the size, and the lifted mesh 0.5 × 2 × 0.5 over its centre.
        const b = rocks[1];
        const position = new THREE.Vector3();
        const turn = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        instance(meshes[1], 1).decompose(position, turn, scale);
        expect(position.x).toBeCloseTo(b.x);
        expect(position.y).toBeCloseTo(b.y + 0.5);
        expect(position.z).toBeCloseTo(b.z);
        expect(scale.x).toBeCloseTo(1);
        expect(new THREE.Euler().setFromQuaternion(turn).y).toBeCloseTo(Math.PI / 2);
        // Low hides the detail rock: it leaves the instances, and the rest close up.
        scenery.applyGraphics(graphicsPreset('low'));
        expect(meshes.map(mesh => mesh.count)).toEqual([2, 2]);
        expect(new THREE.Vector3().setFromMatrixPosition(instance(meshes[0], 1)).x).toBeCloseTo(b.x);
        expect(scenery.keepOut()).toHaveLength(2);
        // None shown: the kind draws nothing at all.
        scenery.applyGraphics(graphicsPreset('software'));
        expect(meshes.map(mesh => [mesh.count, mesh.visible])).toEqual([[0, false], [0, false]]);
        expect(asked).toHaveLength(1);
    });

    it('asks only for what a setting shows, and a hidden piece gives its ground back', async () => {
        const { models, asked } = source(['scenery_log_fallen', 'scenery_fern']);
        const scenery = new CampScenery(placements, models);
        // The software row draws none, so it fetches none.
        scenery.applyGraphics(graphicsPreset('software'));
        await settle();
        expect(asked).toEqual([]);
        expect(scenery.counts()).toEqual({ placed: 2, shown: 0, models: 0, kinds: 0 });
        scenery.applyGraphics(graphicsPreset('low'));
        await settle();
        expect(asked).toEqual(['scenery_log_fallen']);
        expect(scenery.counts()).toEqual({ placed: 2, shown: 1, models: 1, kinds: 1 });
        expect(scenery.keepOut()).toHaveLength(1);
        scenery.applyGraphics(graphicsPreset('high'));
        await settle();
        expect(asked).toEqual(['scenery_log_fallen', 'scenery_fern']);
        expect(scenery.keepOut()).toHaveLength(2);
        // Back down: the fern stays loaded but hidden, and its ground goes back to the forest.
        scenery.applyGraphics(graphicsPreset('low'));
        expect(scenery.counts()).toEqual({ placed: 2, shown: 1, models: 2, kinds: 2 });
        expect(scenery.keepOut()).toHaveLength(1);
        await scenery.reloadModels();
        expect(asked).toHaveLength(4);
    });

    it('swaps a reloaded tier\'s file in place, and keeps the one standing when the file is the same', async () => {
        let file = 'phone';
        const shipped = new Set(['scenery_log_fallen']);
        const models: Camp3dModelSource = {
            load: (id, placeholder) => {
                if (!shipped.has(id)) return Promise.resolve(placeholder);
                const model = new THREE.Group();
                model.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
                model.userData[MODEL_FILE] = `${id}.${file}`;
                return Promise.resolve(model);
            },
        };
        const scenery = new CampScenery(placements, models);
        scenery.applyGraphics(graphicsPreset('high'));
        await settle();
        const first = scenery.modelObjects()[0];
        const drawn = scenery.group.getObjectByName('camp-3d-model:scenery_log_fallen') as THREE.InstancedMesh;
        await scenery.reloadModels();
        expect(scenery.modelObjects()[0]).toBe(first);
        expect(scenery.group.getObjectByName('camp-3d-model:scenery_log_fallen')).toBe(drawn);
        file = 'desktop';
        const freed = vi.spyOn(drawn, 'dispose');
        await scenery.reloadModels();
        expect(scenery.modelObjects()[0]).not.toBe(first);
        expect(scenery.modelObjects()).toHaveLength(1);
        // The old instances leave and free their buffer; the new file's stand in the same place.
        expect(drawn.parent).toBeNull();
        expect(freed).toHaveBeenCalled();
        const swapped = scenery.group.getObjectByName('camp-3d-model:scenery_log_fallen') as THREE.InstancedMesh;
        expect(swapped).not.toBe(drawn);
        expect(instance(swapped, 0).equals(instance(drawn, 0))).toBe(true);
    });

    it('ignores a model that lands after dispose', async () => {
        const { models } = source(['scenery_log_fallen']);
        const scenery = new CampScenery(placements, models);
        scenery.applyGraphics(graphicsPreset('high'));
        scenery.dispose();
        await settle();
        expect(scenery.counts().models).toBe(0);
    });

    it('draws a piece the editor sees through in see-through copies of its kind, and makes none until one fades (doc 77 §2.5)', async () => {
        const rocks = campSceneryPlacements([
            { id: 'rock-a', kind: 'rock_mossy_a', x: 120, y: 120, yaw: 0, rank: 'hero' },
            { id: 'rock-b', kind: 'rock_mossy_a', x: 200, y: 140, yaw: 0, rank: 'hero' },
        ], world);
        const material = new THREE.MeshStandardMaterial({ alphaTest: 0.5 });
        const models: Camp3dModelSource = {
            load: () => {
                const model = new THREE.Group();
                model.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
                model.userData[MODEL_FILE] = 'rock';
                return Promise.resolve(model);
            },
        };
        const scenery = new CampScenery(rocks, models);
        scenery.applyGraphics(graphicsPreset('high'));
        await settle();
        const instanced = () => {
            const meshes: THREE.InstancedMesh[] = [];
            scenery.group.traverse(child => { if ((child as THREE.InstancedMesh).isInstancedMesh) meshes.push(child as THREE.InstancedMesh); });
            return meshes;
        };
        // The walk: one mesh, no see-through copy.
        expect(instanced()).toHaveLength(1);
        expect(scenery.hiddenFromAo()).toEqual([]);
        expect(scenery.standingPieces().map(p => p.id)).toEqual(['rock-a', 'rock-b']);

        scenery.setSeeThrough(new Set(['rock-b']));
        const [opaque, faded] = instanced();
        expect([opaque.count, faded.count, faded.visible]).toEqual([1, 1, true]);
        expect(new THREE.Vector3().setFromMatrixPosition(instance(faded, 0)).x).toBeCloseTo(rocks[1].x);
        const copy = faded.material as THREE.MeshStandardMaterial;
        expect(copy).not.toBe(material);
        expect([copy.transparent, copy.depthWrite, copy.opacity]).toEqual([true, false, HOME_3D.seeThrough.opacity]);
        expect(copy.alphaTest).toBeCloseTo(0.5 * HOME_3D.seeThrough.opacity);
        expect(faded.geometry).toBe(opaque.geometry);
        expect(scenery.seenThrough()).toEqual(['rock-b']);
        expect(scenery.hiddenFromAo()).toEqual([faded]);

        scenery.setSeeThrough(new Set());
        expect([opaque.count, faded.count, faded.visible]).toEqual([2, 0, false]);
        expect(scenery.seenThrough()).toEqual([]);
        const freed = vi.spyOn(copy, 'dispose');
        const library = vi.spyOn(material, 'dispose');
        scenery.dispose();
        expect(freed).toHaveBeenCalled();
        // The library's own material is never freed here.
        expect(library).not.toHaveBeenCalled();
    });
});
