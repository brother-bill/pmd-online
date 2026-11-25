import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { campBiome } from '../../config/camp-biome.config';
import { graphicsPreset, GRAPHICS_PRESET_ORDER } from '../../../../shared/lib/graphics/graphics-settings';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { PlotExitFact } from '../../services/plot-scene-source';
import { CampFoliage, clearOfKeepOut } from './camp-3d-foliage';
import { palette, SHRUB_PALETTES, type ShrubKind } from './camp-3d-foliage-geometry';
import { campCoverKeepOut } from './camp-3d-grass';
import { foliageUniforms } from './camp-3d-materials';
import type { WorldRect } from './camp-world';
import { campWorld } from './camp-world';
import { CAMP_CROWNS, shrub } from './camp-3d-crowns';

/**
 * The Forest's other shrubs (owner 2026-11-21, "more variance in the
 * shrubbery"): three kinds beside the palette bushes, scattered from the
 * camp's own seed, never inside the yard's grid, on a path, on a way off's
 * trigger or inside Sudowoodo's stall, and shown by setting as the bushes are.
 */

const EXIT: PlotExitFact = { dir: 'left', trigger: { x: 0, y: 140, w: 16, h: 40 }, path: { x: 0, y: 140, w: 24, h: 40 } };
const facts = { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN, exits: [EXIT] };
const world = campWorld(campTestField(), facts);
const DETAIL = { cover: 0.5, reach: 40 };
const KINDS = Object.keys(SHRUB_PALETTES) as ShrubKind[];
/** A block of wild ground off the camp's east edge, kept out to prove the rule bites. */
const EAST: WorldRect = { x0: world.camp.x1 + 1, z0: world.camp.z0, x1: world.camp.x1 + 12, z1: world.camp.z1 };
const keepOut = [...campCoverKeepOut({ exits: [EXIT], wares: { x: 150, y: 230 } }, world), EAST];

function shrubMeshes(foliage: CampFoliage): THREE.InstancedMesh[] {
    return foliage.group.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c.name.startsWith('camp-3d-shrub:'));
}

/** Every shrub instance: its feet, its scale and its kind's radius. */
function placed(foliage: CampFoliage): { x: number; z: number; r: number; mesh: string }[] {
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    return shrubMeshes(foliage).flatMap(mesh => {
        const position = mesh.geometry.getAttribute('position');
        let radius = 0;
        for (let i = 0; i < position.count; i++) radius = Math.max(radius, Math.hypot(position.getX(i), position.getZ(i)));
        return Array.from({ length: mesh.count }, (_, i) => {
            mesh.getMatrixAt(i, m);
            m.decompose(p, q, s);
            return { x: p.x, z: p.z, r: radius * s.x, mesh: mesh.name };
        });
    });
}

describe('shrub()', () => {
    it('builds three kinds, each its own shape, every one carrying the foliage attributes', () => {
        expect(KINDS).toEqual(['upright', 'spreading', 'flowering']);
        const boxes = KINDS.map(kind => {
            const geometry = shrub(kind, 31);
            for (const name of ['position', 'normal', 'color', 'uv', 'sway']) expect(geometry.getAttribute(name), `${kind} ${name}`).toBeDefined();
            geometry.computeBoundingBox();
            return geometry.boundingBox!;
        });
        const [upright, spreading] = boxes.map(box => box.getSize(new THREE.Vector3()));
        // The upright one stands taller than it is wide; the spreading one is wider than it is tall.
        expect(upright.y).toBeGreaterThan(upright.x);
        expect(spreading.x).toBeGreaterThan(spreading.y);
    });

    it('is the same geometry from the same seed', () => {
        const a = shrub('flowering', 33).getAttribute('position').array;
        const b = shrub('flowering', 33).getAttribute('position').array;
        expect(Array.from(a)).toEqual(Array.from(b));
    });
});

describe('CampFoliage: the Forest\'s shrubs', () => {
    const forest = campBiome('forest');
    const foliage = new CampFoliage(world, foliageUniforms(), DETAIL, forest, [], { seed: 'forest', keepOut, crowns: CAMP_CROWNS });
    foliage.applyGraphics(graphicsPreset('ultra'));
    const all = placed(foliage);

    it('grows every kind as one instanced, shadow-casting leaf draw, kept from the AO pass', () => {
        const meshes = shrubMeshes(foliage);
        expect(meshes.map(mesh => mesh.name)).toEqual(KINDS.map(kind => `camp-3d-shrub:${kind}`));
        for (const mesh of meshes) {
            expect(mesh.count, mesh.name).toBeGreaterThan(0);
            expect([mesh.castShadow, mesh.receiveShadow, mesh.frustumCulled]).toEqual([true, false, false]);
            expect(foliage.hiddenFromAo).toContain(mesh);
        }
        expect(foliage.counts().shrubs).toBe(all.length);
    });

    it('stands no part of a shrub inside the yard\'s grid, on a path, on a way off or Sudowoodo\'s stall, or on the walked camp', () => {
        const yard = world.yard!;
        for (const { x, z, r, mesh } of all) {
            for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
                const px = x + dx;
                const pz = z + dz;
                expect(clearOfKeepOut(keepOut, px, pz), `${mesh} at ${px}, ${pz}`).toBe(true);
                expect(px > yard.x0 && px < yard.x1 && pz > yard.z0 && pz < yard.z1).toBe(false);
                expect(world.dirtWeight(px, pz)).toBeLessThan(0.25);
                expect(world.pondField(px, pz)).toBeGreaterThan(1.12);
                expect(world.campDistance(px, pz) > 0 || world.onBank(px, pz)).toBe(true);
            }
        }
    });

    it('keeps out what it is told: the east block grows shrubs until it is kept out', () => {
        const open = new CampFoliage(world, foliageUniforms(), DETAIL, forest, [], { seed: 'forest', crowns: CAMP_CROWNS });
        open.applyGraphics(graphicsPreset('ultra'));
        const inEast = (at: { x: number; z: number }) => !clearOfKeepOut([EAST], at.x, at.z);
        expect(placed(open).some(inEast)).toBe(true);
        expect(all.some(inEast)).toBe(false);
        open.dispose();
    });

    it('scatters the same shrubs from the same camp, others from another, and leaves the rest of the cover where it was', () => {
        const again = new CampFoliage(world, foliageUniforms(), DETAIL, forest, [], { seed: 'forest', keepOut, crowns: CAMP_CROWNS });
        again.applyGraphics(graphicsPreset('ultra'));
        expect(placed(again)).toEqual(all);
        const other = new CampFoliage(world, foliageUniforms(), DETAIL, forest, [], { seed: 'cliff', keepOut, crowns: CAMP_CROWNS });
        other.applyGraphics(graphicsPreset('ultra'));
        expect(placed(other)).not.toEqual(all);
        // The ferns and rocks are the cover stream's, untouched by the camp's seed; the Forest's
        // bushes and shrubs are its clumps since #4818, from that seed (`camp-3d-clumps.ts`).
        const stream = ({ nearTrees, farTrees, ferns, rocks }: ReturnType<CampFoliage['counts']>) => ({ nearTrees, farTrees, ferns, rocks });
        expect(stream(other.counts())).toEqual(stream(foliage.counts()));
        for (const f of [again, other]) f.dispose();
    });

    it('shows each preset its share, never fewer than the bushes\' floor, and thins software as it thins the bushes', () => {
        const ultra = foliage.counts().shrubs;
        let last = 0;
        for (const preset of GRAPHICS_PRESET_ORDER) {
            const settings = graphicsPreset(preset);
            foliage.applyGraphics(settings);
            const shown = foliage.counts().shrubs;
            expect(shown, preset).toBeLessThanOrEqual(Math.ceil(ultra * Math.max(forest.cover.bushFloor, settings.foliageDensity)));
            expect(shown, preset).toBeGreaterThanOrEqual(last);
            last = shown;
        }
        foliage.applyGraphics(graphicsPreset('software'));
        expect(foliage.counts().shrubs).toBeLessThanOrEqual(Math.ceil(ultra * forest.cover.bushFloor * graphicsPreset('software').coverShare));
        foliage.applyGraphics(graphicsPreset('ultra'));
    });

    it('draws none for a camp whose row grows none, and keeps the base row at none', () => {
        expect(forest.cover.shrubs).toBeGreaterThan(0);
        expect(CAMP_3D.cover.shrubs).toBe(0);
        const cliff = campBiome('cliff');
        const bare = new CampFoliage(world, foliageUniforms(), DETAIL, { ...cliff, cover: { ...cliff.cover, shrubs: 0 } }, [], { seed: 'cliff', crowns: CAMP_CROWNS });
        expect(shrubMeshes(bare)).toEqual([]);
        bare.dispose();
    });

    it('holds a camp\'s shrubs back below its `shrubsFrom` and colors them from its own palettes', () => {
        const own = { upright: [0x101010, 0x202020, 0x303030], spreading: [0x404040, 0x505050, 0x606060], flowering: [0x707070, 0x808080, 0xff0000] } as const;
        const row = { ...forest, forest: { ...forest.forest, palettes: { shrubs: own } }, cover: { ...forest.cover, shrubsFrom: 0.5 } };
        const held = new CampFoliage(world, foliageUniforms(), DETAIL, row, [], { seed: 'forest', keepOut, crowns: CAMP_CROWNS });
        held.applyGraphics(graphicsPreset('ultra'));
        // The same scatter as the Forest's, in other colors.
        expect(placed(held)).toEqual(all);
        for (const preset of ['software', 'low'] as const) {
            held.applyGraphics(graphicsPreset(preset));
            expect(held.counts().shrubs, preset).toBe(0);
            expect(shrubMeshes(held).every(mesh => !mesh.visible), preset).toBe(true);
        }
        held.applyGraphics(graphicsPreset('medium'));
        foliage.applyGraphics(graphicsPreset('medium'));
        expect(held.counts().shrubs).toBe(foliage.counts().shrubs);
        foliage.applyGraphics(graphicsPreset('ultra'));
        const colours = (mesh: THREE.InstancedMesh) => Array.from(mesh.geometry.getAttribute('color').array);
        shrubMeshes(held).forEach((mesh, k) => {
            expect(colours(mesh), mesh.name).not.toEqual(colours(shrubMeshes(foliage)[k]));
            expect(colours(mesh), mesh.name).toEqual(Array.from(shrub(KINDS[k], 31 + k, palette(own[KINDS[k]])).getAttribute('color').array));
        });
        held.dispose();
    });
});
