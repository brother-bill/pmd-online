import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { campBiome } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { campSceneryFor } from '../../config/camp-scenery.config';
import { YARD_PLOTS, campYardLimit, yardHolds } from '../../../../shared/config/home/yard-plots.config';
import type { CampId } from '../../../../shared/config/camp-id';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { cellKey, EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { CAMP_3D_TERRAINS } from '../../../../shared/config/camp-3d-pilot.config';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson } from '../../../../../testing/home-zone-maps';
import { HOUSES } from '../../../../shared/config/home/house-registry';
import { blockedYardCells, yardOrigin } from '../../scenes/base-ground';
import type { Camp3dModelSource } from './camp-3d-props';
import { CampFoliage } from './camp-3d-foliage';
import { scatterCampBlades } from './camp-3d-blade-grass';
import { grassGround } from './camp-3d-grass';
import { foliageUniforms } from './camp-3d-materials';
import { CampScenery, campSceneryPlacements } from './camp-3d-scenery';
import { campYardSquare, decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';
import { CAMP_CROWNS } from './camp-3d-crowns';

/**
 * Every yard size on every camp (#4606, the 3D yard ticket): the camp's
 * grass, its forest and ground cover and the scenery's keep-outs all read
 * the yard from `facts.yard` (`campWorld`'s `yard`), so a bought 13×9 strip
 * or the camp's top size is bare, clear and level exactly where it lies, on
 * each committed camp's own ground and painting. The top size is the camp's
 * own (`campYardLimit`, #6142): 19×19 on Forest, Snow, Cliff, Canyon and
 * Cave Stop, whose 17×17 and 19×19 are checked too, 17×17 on the Spring,
 * and 15×15 on the Garden.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/heightmaps')))!;

/** The sizes checked: the long strip and the 15×15 (#4606), and the 17×17 and 19×19 past it (#6142). */
const SIZES = YARD_PLOTS.filter(plot => plot.id === 'farm-strip' || plot.id === 'full' || plot.id === 'broad' || plot.id === 'grand');
/** The camps whose ground holds the 19×19 (#6142); the Spring stops at 17×17, the Garden at 15×15. */
const GRAND_CAMPS: readonly CampId[] = ['forest', 'snow', 'cliff', 'canyon', 'cavestop'];
const BROAD_CAMPS: readonly CampId[] = ['spring'];
/** The sizes this camp sells: each of `SIZES` its limit holds. */
const sizesOn = (camp: CampId) => SIZES.filter(size => yardHolds(campYardLimit(camp), size));
/** A tenth of the blade lawn: enough to cover the yard's ground many times over. */
const GRASS = Math.round(CAMP_3D.blades.count * 0.1);
const DETAIL = { cover: 0.25, reach: 60 };

/** A model for every slot, as the library hands one back for a shipped row, so every piece stands. */
const STANDING: Camp3dModelSource = {
    load: () => {
        const model = new THREE.Group();
        model.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
        return Promise.resolve(model);
    },
};

function instances(mesh: THREE.InstancedMesh): THREE.Vector3[] {
    const m = new THREE.Matrix4();
    return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, m);
        return new THREE.Vector3().setFromMatrixPosition(m);
    });
}

it('names the 13×9 strip, the 15×15, the 17×17 and the 19×19', () => {
    expect(SIZES.map(plot => [plot.w, plot.h])).toEqual([[13, 9], [15, 15], [17, 17], [19, 19]]);
});

it('checks the 17×17 and the 19×19 on Forest, Snow, Cliff, Canyon and Cave Stop, the 17×17 on the Spring, and stops the Garden at 15×15 (#6142)', () => {
    for (const camp of CAMP_3D_TERRAINS) {
        const limit = campYardLimit(camp);
        const side = GRAND_CAMPS.includes(camp) ? 19 : BROAD_CAMPS.includes(camp) ? 17 : 15;
        expect([limit.w, limit.h], camp).toEqual([side, side]);
        expect(sizesOn(camp).map(size => size.w), camp).toEqual([13, 15, 17, 19].filter(w => w <= side));
    }
});

describe.each(CAMP_3D_TERRAINS.flatMap(camp => sizesOn(camp).map(size => [camp, size] as const)))('the %s camp with a yard of %o', (camp, size) => {
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${camp}.png`)));
    const map = readDistrictMap(terrainMapJson(camp));
    const door = map.anchors.get('house')!;
    const origin = yardOrigin(door, 0, size);
    const world = campWorld(field, { yard: { id: EXTERIOR_ID, w: size.w, h: size.h, placed: [] }, yardOrigin: origin }, campBiome(camp).world);
    const yard = world.yard!;
    const inYard = (x: number, z: number) => x >= yard.x0 && x <= yard.x1 && z >= yard.z0 && z <= yard.z1;
    /**
     * The cells a piece can stand on, as world-unit centres: the terrain
     * refuses the rest (`blockedYardCells`: the map's own boxes, such as the
     * Cliff's lip and the sky past it, off the map, or under the house).
     */
    const blocked = blockedYardCells({
        size, origin, door, house: HOUSES[0], colliders: map.rawColliders, mapWidthPx: map.widthPx, mapHeightPx: map.heightPx,
    });
    const cells = Array.from({ length: size.w * size.h }, (_, i) => ({ col: i % size.w, row: Math.floor(i / size.w) }))
        .filter(({ col, row }) => !blocked.has(cellKey(col, row)))
        .map(({ col, row }) => ({
            x: (origin.x + (col + 0.5) * CELL_PX) * field.worldPerPx,
            z: (origin.y + (row + 0.5) * CELL_PX) * field.worldPerPx,
        }));
    /**
     * On a cell of the yard a piece can stand on. The bank under the map's
     * edge trees keeps its height under the 19×19 square (#6142), and its
     * trees stand on it, over cells the yard refuses: no piece meets them.
     */
    const onFreeCell = (x: number, z: number) => {
        if (!inYard(x, z)) return false;
        const col = Math.min(size.w - 1, Math.floor((x / field.worldPerPx - origin.x) / CELL_PX));
        const row = Math.min(size.h - 1, Math.floor((z / field.worldPerPx - origin.y) / CELL_PX));
        return !blocked.has(cellKey(col, row));
    };
    /** A placement the 2D map stands on its own box: the yard refuses a cell there, so its keep-out may lie on the yard. */
    const placements = campSceneryPlacements(campSceneryFor(camp), world);
    const solidAt = (x: number, z: number) => placements.some(p => p.solid && p.x === x && p.z === z);

    it('lays the yard where the facts put it, inside the flat square', () => {
        expect(yard.x1 - yard.x0).toBeCloseTo(size.w * CELL_PX * field.worldPerPx, 9);
        expect(yard.z1 - yard.z0).toBeCloseTo(size.h * CELL_PX * field.worldPerPx, 9);
        const square = campYardSquare(door, camp);
        expect(origin.x).toBeGreaterThanOrEqual(square.x);
        expect(origin.y).toBeGreaterThanOrEqual(square.y);
        expect(origin.x + size.w * CELL_PX).toBeLessThanOrEqual(square.x + square.w);
        expect(origin.y + size.h * CELL_PX).toBeLessThanOrEqual(square.y + square.h);
        // Bare dirt and level ground on every cell a piece can take, so no piece leans.
        // A broken filter cannot pass empty; the Garden, the narrowest camp, opens just over a quarter of the largest yard.
        expect(cells.length).toBeGreaterThan((size.w * size.h) / 4);
        const level = world.heightAt(cells[0].x, cells[0].z);
        for (const cell of cells) {
            expect(world.dirtWeight(cell.x, cell.z), `${cell.x},${cell.z}`).toBe(1);
            expect(grassGround(world, cell.x, cell.z)).toBe(false);
            expect(world.heightAt(cell.x, cell.z)).toBeCloseTo(level, 9);
        }
    });

    it('grows no grass on the yard', () => {
        // Grass ground alone keeps it off: no keep-outs given.
        const { count, root } = scatterCampBlades(world, camp, GRASS);
        expect(count).toBeGreaterThan(0);
        const onYard: string[] = [];
        for (let i = 0; i < count; i++) if (inYard(root[i * 4], root[i * 4 + 2])) onYard.push(`${root[i * 4]},${root[i * 4 + 2]}`);
        expect(onYard).toEqual([]);
    });

    it('grows no tree, bush, rock, fern or flower on a cell the yard takes, with the scenery\'s keep-outs in and out (a map-box piece\'s aside)', async () => {
        const foliage = new CampFoliage(world, foliageUniforms(), DETAIL, undefined, undefined, { crowns: CAMP_CROWNS });
        foliage.applyGraphics(graphicsPreset('ultra'));
        const meshes = () => foliage.group.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
        const onYard = () => meshes().flatMap(mesh => instances(mesh).filter(at => onFreeCell(at.x, at.z)).map(() => mesh.name));
        expect(meshes().reduce((sum, mesh) => sum + mesh.count, 0)).toBeGreaterThan(0);
        expect(onYard()).toEqual([]);

        // The scenery's keep-outs (every piece standing): none of them is on the yard, and the forest is still off it.
        const scenery = new CampScenery(placements, STANDING);
        scenery.applyGraphics(graphicsPreset('ultra'));
        await new Promise(resolve => setTimeout(resolve, 0));
        const keepOut = scenery.keepOut();
        expect(keepOut.length).toBeGreaterThan(0);
        for (const circle of keepOut) {
            if (!solidAt(circle.x, circle.z)) expect(inYard(circle.x, circle.z), `keep-out at ${circle.x},${circle.z}`).toBe(false);
        }
        foliage.setKeepOut(keepOut);
        expect(onYard()).toEqual([]);
        scenery.dispose();
        foliage.dispose();
    });
});
