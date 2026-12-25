import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import { campPickupsFor } from '../../../../shared/config/camp/camp-pickups.config';
import { CAMP_SEASONS } from '../../../../shared/config/pack-seasons.config';
import type { CampId } from '../../../../shared/config/terrain-registry';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { readGrayPng } from '../../../../../testing/gray-png';
import { terrainMapJson, terrainObstacles } from '../../../../../testing/home-zone-maps';
import { campSolidBoxes, reachGrid } from '../../../../../testing/station-reach';
import { campBiome } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { campSceneryFor } from '../../config/camp-scenery.config';
import { campDecor, DECOR_KITS, DECOR_REACH, DECOR_SIZE, DECOR_SPOTS } from '../../config/camp-season-decor.config';
import { campRegistry, decorModelId } from '../../config/season-models.config';
import type { CampFoliage } from './camp-3d-foliage';
import { campSceneryPlacements, footprintPoints } from './camp-3d-scenery';
import { decorPlacements, standDecor } from './camp-3d-season-decor';
import { campYardSquare, decodeCampHeightfield } from './camp-heightfield';
import { campWorld } from './camp-world';

type KeepOut = Parameters<CampFoliage['setKeepOut']>[0];

/** Half a walker's sprite, px: nothing stands closer than this to where one can go. */
const WALKER_CLEAR_PX = 16;

const APP_ROOT = ['.', 'apps/pmd-online'].map(path => join(process.cwd(), path)).find(root => existsSync(join(root, 'public/maps/heightmaps')))!;
const camps = Object.keys(DECOR_SPOTS) as CampId[];

function campOf(camp: CampId) {
    const field = decodeCampHeightfield(readGrayPng(join(APP_ROOT, `public/maps/heightmaps/${camp}.png`)));
    const { anchors } = readDistrictMap(terrainMapJson(camp));
    const door = anchors.get('house')!;
    const yard = campYardSquare(door, camp);
    const tiles = yard.w / CELL_PX;
    const world = campWorld(field, { yard: { id: EXTERIOR_ID, w: tiles, h: tiles, placed: [] }, yardOrigin: { x: yard.x, y: yard.y } }, campBiome(camp).world);
    return { anchors, door, yard, world, grid: reachGrid(terrainObstacles(camp), anchors.get('spawn')!, undefined, campSolidBoxes(camp, door)) };
}

it('decorates all seven camps, out of rows the library knows', () => {
    expect([...camps].sort()).toEqual(['canyon', 'cavestop', 'cliff', 'forest', 'garden', 'snow', 'spring']);
    const rows = campRegistry();
    for (const id of Object.keys(DECOR_SIZE)) expect(rows[decorModelId(id)], id).toMatchObject({ scale: 1, yOffset: 0, tiered: true, status: 'shipped' });
});

it('uses every decoration, and no scene reaches past the room its spot keeps for it', () => {
    const used = new Set<string>();
    const past: string[] = [];
    for (const [name, kit] of Object.entries(DECOR_KITS)) {
        for (const size of ['wide', 'small'] as const) {
            kit[size].forEach((scene, i) => {
                expect(scene.some(piece => piece[4] !== 'detail'), `${name} ${size} ${i} on Low`).toBe(true);
                for (const [id, x, z, yaw = 0] of scene) {
                    used.add(id);
                    const [hx, hz] = DECOR_SIZE[id];
                    const far = Math.max(...footprintPoints({ x, z, yaw: (yaw * Math.PI) / 180, hx, hz }).map(at => Math.hypot(at.x, at.z)));
                    if (far > DECOR_REACH[size]) past.push(`${name} ${size} ${i} ${id} ${far.toFixed(2)}`);
                }
            });
        }
    }
    expect(past).toEqual([]);
    expect(Object.keys(DECOR_SIZE).filter(id => !used.has(id))).toEqual([]);
});

describe.each(camps)('the %s\'s seasonal decorations', camp => {
    const { anchors, yard, world, grid } = campOf(camp);
    const { worldPerPx } = world.field;
    const seasons = camp === 'canyon' ? [null] : camp === 'snow' ? (['winter'] as const) : CAMP_SEASONS;
    const all = seasons.flatMap(season => decorPlacements(camp, season, world).map(p => ({ ...p, id: `${season} ${p.id} ${p.kind}` })));
    const px = (p: (typeof all)[number]) => footprintPoints(p, 1, 3).map(at => ({ x: at.x / worldPerPx, y: at.z / worldPerPx }));

    it('stand clear of the yard and of every place a walker reaches', () => {
        const reach = Math.ceil(WALKER_CLEAR_PX / grid.step);
        const walked = (x: number, y: number) => {
            const cx = Math.floor(x / grid.step);
            const cy = Math.floor(y / grid.step);
            for (let gy = Math.max(0, cy - reach); gy <= Math.min(grid.rows - 1, cy + reach); gy++) {
                for (let gx = Math.max(0, cx - reach); gx <= Math.min(grid.cols - 1, cx + reach); gx++) if (grid.open[gy * grid.cols + gx]) return true;
            }
            return false;
        };
        expect(grid.open.reduce((sum, cell) => sum + cell, 0)).toBeGreaterThan(3_000);
        const bad = all.filter(p => px(p).some(at => walked(at.x, at.y)
            || (at.x >= yard.x && at.x <= yard.x + yard.w && at.y >= yard.y && at.y <= yard.y + yard.h))).map(p => p.id);
        expect(bad).toEqual([]);
    });

    it('stand clear of the path, the water, the drop, the signs and the pickups', () => {
        const marks = [anchors.get('spawn')!, anchors.get('sign')!, ...campPickupsFor(camp)];
        for (const p of all) {
            for (const at of footprintPoints(p)) {
                expect(world.pathDistance(at.x, at.z), p.id).toBeGreaterThan(CAMP_3D.world.path.innerHalfWidth + 0.5);
                expect(world.pondField(at.x, at.z), p.id).toBeGreaterThan(1.05);
                expect(world.fallAt(at.x, at.z), p.id).toBe(0);
            }
            for (const mark of marks) {
                expect(Math.min(...px(p).map(at => Math.hypot(at.x - mark.x, at.y - mark.y))), p.id).toBeGreaterThanOrEqual(BALANCE.walkUpPromptRadiusPx);
            }
        }
    });

    it('stand in none of the camp\'s own scenery', () => {
        const scenery = campSceneryPlacements(campSceneryFor(camp), world);
        const clashes = all.flatMap(p => scenery.filter(q => footprintPoints(p).some(at => {
            const dx = at.x - q.x;
            const dz = at.z - q.z;
            return Math.abs(dx * Math.cos(q.yaw) - dz * Math.sin(q.yaw)) < q.hx && Math.abs(dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw)) < q.hz;
        })).map(q => `${p.id}/${q.id}`));
        expect(clashes).toEqual([]);
    });
});

describe('standDecor', () => {
    const { world } = campOf('forest');
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    function forest() {
        const kept: KeepOut[] = [];
        const applied = vi.fn();
        const scene = new THREE.Scene();
        const group = new THREE.Group();
        scene.add(group);
        const foliage = { world, group, keepOut: [], setKeepOut: (c: KeepOut) => kept.push(c), applyGraphics: applied } as unknown as CampFoliage;
        return { foliage, kept, applied, scene };
    }
    const model = async () => new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    const shown = (scene: THREE.Scene) => {
        let count = 0;
        scene.traverse(child => { if ((child as THREE.InstancedMesh).isInstancedMesh) count += (child as THREE.InstancedMesh).count; });
        return count;
    };

    it('thins on Low, stands none on the software row, and keeps the forest\'s own settings and ground', async () => {
        const { foliage, kept, applied, scene } = forest();
        const stood = vi.fn();
        const decor = standDecor(foliage, { load: model }, 'forest', 'autumn', stood);
        foliage.applyGraphics(graphicsPreset('high'));
        await vi.waitFor(() => expect(stood).toHaveBeenCalledOnce());
        const pieces = campDecor('forest', 'autumn', world.field.worldPerPx, 0);
        expect(shown(scene)).toBe(pieces.length);
        const own = { x: 1, z: 2, r: 3 };
        foliage.setKeepOut([own]);
        expect(kept.at(-1)).toHaveLength(pieces.length + 1);
        expect(kept.at(-1)![0]).toBe(own);
        foliage.applyGraphics(graphicsPreset('low'));
        expect(shown(scene)).toBe(pieces.filter(piece => piece.rank !== 'detail').length);
        expect(shown(scene)).toBeLessThan(pieces.length);
        foliage.applyGraphics(graphicsPreset('software'));
        expect(shown(scene)).toBe(0);
        expect(applied).toHaveBeenCalledTimes(3);
        decor.dispose();
        expect(shown(scene)).toBe(0);
    });

    it('asks for one file at a time, and for none once the camp is closed', async () => {
        const { foliage } = forest();
        const asked: string[] = [];
        const open: (() => void)[] = [];
        const load = (id: string, placeholder: THREE.Object3D) => {
            asked.push(id);
            return new Promise<THREE.Object3D>(resolve => open.push(() => resolve(placeholder)));
        };
        const decor = standDecor(foliage, { load }, 'snow', 'winter');
        foliage.applyGraphics(graphicsPreset('high'));
        await settle();
        expect(asked).toHaveLength(1);
        open[0]();
        await settle();
        expect(asked).toHaveLength(2);
        decor.dispose();
        open[1]();
        await settle();
        expect(asked).toHaveLength(2);
    });
});
