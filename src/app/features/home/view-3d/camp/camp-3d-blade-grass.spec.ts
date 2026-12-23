import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { GRAPHICS_PRESET_ORDER, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { PlotExitFact } from '../../services/plot-scene-source';
import {
    BLADE_MAX_HEIGHT, BLADE_SHADER_ANCHORS, BLADE_SINK, BLADE_TRIANGLES, bladeDryColour, bladeStrip, CampBladeGrass, CampBladeGround,
    CampBladeScatter, campGroundMeshHeight, patchBladeShader, scatterCampBlades, SWAY_MAX, UNDER_TRIANGLES,
} from './camp-3d-blade-grass';
import { clearOfKeepOut } from './camp-3d-foliage';
import { campCoverKeepOut, campGrassShown, grassGround } from './camp-3d-grass';
import { buildCampGround } from './camp-3d-ground';
import { foliageUniforms } from './camp-3d-materials';
import { campWorld } from './camp-world';

/**
 * The blade lawn (owner 2026-11-23): single thin blades and a short
 * under-layer, two instanced draws on one material, seeded by the camp,
 * on grass ground only, clear of the keep-outs, drawn from Medium up and
 * never at Low or on the software row, under the old lawn's triangles,
 * varied in noise patches (height, colour, dry tips) and in kind (seed
 * heads, broad leaves), and still under Reduce Motion.
 */

const EXIT: PlotExitFact = { dir: 'left', trigger: { x: 84, y: 200, w: 16, h: 40 }, path: { x: 60, y: 200, w: 24, h: 40 } };
const WARES = { x: 150, y: 230 };
const facts = { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN };
const world = campWorld(campTestField(), facts);
const keepOut = campCoverKeepOut({ exits: [EXIT], wares: WARES }, world);
const SHARE = 0.1;
const MAX = Math.round(CAMP_3D.blades.count * SHARE);
const UNDER_MAX = Math.round(CAMP_3D.blades.under.count * SHARE);
/** The tufts' lawn before the blades (until 2026-11-22): 18,000 tufts of one 96-triangle shape, a preset's density of them. */
const OLD_LAWN = { tufts: 18000, triangles: 96 };

const field = scatterCampBlades(world, 'forest', MAX, keepOut);
const under = scatterCampBlades(world, 'forest', UNDER_MAX, keepOut, CAMP_3D.world, { layer: 'under' });
const meshAt = campGroundMeshHeight(world, { x0: -60, z0: -60, x1: 80, z1: 80 });
const rootOf = (i: number, of: CampBladeScatter = field) => ({ x: of.root[i * 4], y: of.root[i * 4 + 1], z: of.root[i * 4 + 2] });
const heightOf = (i: number, of: CampBladeScatter = field) => (of.shape[i * 4 + 1] / 255) * BLADE_MAX_HEIGHT;
const mean = (xs: readonly number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
/** A blade's colour, linear (the bytes are square roots). */
const colourOf = (i: number, of: CampBladeScatter = field) => [0, 1, 2].map(c => (of.colour[i * 4 + c] / 255) ** 2);

describe('the blade strip', () => {
    it('is one thin strip: two vertices a row, a pointed tip, a quad a row below it', () => {
        const { segs } = CAMP_3D.blades;
        const strip = bladeStrip();
        expect(strip.position.length / 3).toBe(segs * 2 + 1);
        expect(strip.index.length / 3).toBe(BLADE_TRIANGLES);
        expect(BLADE_TRIANGLES).toBe(segs * 2 - 1);
        // Root row across at y 0, the tip alone on the axis at y 1.
        expect(Array.from(strip.position.slice(0, 6))).toEqual([-1, 0, 0, 1, 0, 0]);
        expect(Array.from(strip.position.slice(-3))).toEqual([0, 1, 0]);
        expect(Math.max(...strip.index)).toBe(segs * 2);
    });

    it('is two rows for the under-layer: three triangles and five vertices a blade', () => {
        const strip = bladeStrip(CAMP_3D.blades.under.segs);
        expect([strip.position.length / 3, strip.index.length / 3]).toEqual([5, 3]);
        expect(UNDER_TRIANGLES).toBe(3);
    });
});

describe('the blade lawn\'s budget', () => {
    const { count, under: u } = CAMP_3D.blades;

    it('draws no more triangles at Ultra, both layers, than the old lawn\'s budget', () => {
        expect(count * BLADE_TRIANGLES + u.count * UNDER_TRIANGLES).toBeLessThanOrEqual(CAMP_3D.grass.triangleBudget);
    });

    it('draws no more triangles at each preset than the old lawn did there, and well over 200,000 blades on High', () => {
        for (const preset of GRAPHICS_PRESET_ORDER) {
            const { foliageDensity } = graphicsPreset(preset);
            const shown = campGrassShown({ foliageDensity });
            const triangles = shown ? Math.floor(count * foliageDensity) * BLADE_TRIANGLES + Math.floor(u.count * foliageDensity) * UNDER_TRIANGLES : 0;
            const old = shown ? Math.floor(OLD_LAWN.tufts * foliageDensity) * OLD_LAWN.triangles : 0;
            expect(triangles, preset).toBeLessThanOrEqual(old);
        }
        const high = graphicsPreset('high').foliageDensity;
        expect(Math.floor(count * high) + Math.floor(u.count * high)).toBeGreaterThan(200_000);
    });

    it('keeps the under-layer inside the shader\'s ranges: its width, lean and curve are bytes of the blades\'', () => {
        const b = CAMP_3D.blades;
        expect(u.width.min).toBeGreaterThanOrEqual(b.width.min);
        expect(u.width.min + u.width.spread).toBeLessThanOrEqual(b.width.min + b.width.spread);
        expect(u.lean).toBeLessThanOrEqual(b.lean);
        expect(u.curve).toBeLessThanOrEqual(b.curve);
        expect((u.height.min + u.height.spread) * b.maxLook).toBeLessThan(BLADE_MAX_HEIGHT);
        for (const weight of Object.values(b.sway)) expect(weight).toBeLessThanOrEqual(SWAY_MAX);
    });
});

describe('campGroundMeshHeight', () => {
    it('is the drawn ground\'s own surface: a ray down onto the ground mesh lands where it says', () => {
        const mesh = { size: 40, coarseStep: 0.9 };
        const ground = buildCampGround(world, { ...mesh, detail: 1 });
        const at = campGroundMeshHeight(world, { x0: world.centre.x - 15, z0: world.centre.z - 15, x1: world.centre.x + 15, z1: world.centre.z + 15 }, mesh);
        const ray = new THREE.Raycaster();
        const down = new THREE.Vector3(0, -1, 0);
        // Across the camp's fine lines and the coarse ones round it.
        for (let k = 0; k < 40; k++) {
            const x = world.centre.x - 14 + ((k * 7.31) % 28);
            const z = world.centre.z - 14 + ((k * 3.77) % 28);
            ray.set(new THREE.Vector3(x, 50, z), down);
            const hit = ray.intersectObject(ground.mesh)[0];
            expect(at(x, z), `${x},${z}`).toBeCloseTo(hit.point.y, 4);
        }
        ground.dispose();
    });
});

describe('scatterCampBlades', () => {
    it('scatters the blades it was asked for', () => {
        expect(field.count).toBe(MAX);
        expect(scatterCampBlades(world, 'forest', 0).count).toBe(0);
    });

    it('is seeded by the camp: the same blades every build, another camp\'s elsewhere, and no gameplay draw', () => {
        const again = scatterCampBlades(world, 'forest', MAX, keepOut);
        expect(again.root).toEqual(field.root);
        expect(again.shape).toEqual(field.shape);
        expect(again.colour).toEqual(field.colour);
        expect(again.ground).toEqual(field.ground);
        expect(scatterCampBlades(world, 'beach', 200, keepOut).root.slice(0, 8)).not.toEqual(field.root.slice(0, 8));
        const gameplay = vi.fn(() => 0.5);
        setGameplayRng(gameplay);
        scatterCampBlades(world, 'forest', 500, keepOut);
        expect(gameplay).not.toHaveBeenCalled();
    });

    it('grows only on grass ground, within reach, clear of every keep-out, rooted on the ground', () => {
        const { reach } = CAMP_3D.grass;
        for (let i = 0; i < field.count; i++) {
            const { x, y, z } = rootOf(i);
            expect(grassGround(world, x, z), `${x},${z}`).toBe(true);
            expect(clearOfKeepOut(keepOut, x, z), `${x},${z}`).toBe(true);
            expect(Math.hypot(x - world.centre.x, z - world.centre.z)).toBeLessThanOrEqual(reach + 1e-6);
            // Just under the drawn ground.
            expect(y + BLADE_SINK).toBeCloseTo(meshAt(x, z), 5);
        }
    });

    it('thins into a keep-out\'s edge: blades by one are shorter than those just past it, in the same patch', () => {
        const near: number[] = [];
        const past: number[] = [];
        const pad = CAMP_3D.blades.edge;
        const grown = (r: (typeof keepOut)[number], x: number, z: number, by: number) => x > r.x0 - by && x < r.x1 + by && z > r.z0 - by && z < r.z1 + by;
        for (let i = 0; i < field.count; i++) {
            const { x, z } = rootOf(i);
            if (keepOut.some(r => grown(r, x, z, pad))) near.push(heightOf(i));
            else if (keepOut.some(r => grown(r, x, z, pad + 1.2)) && !keepOut.some(r => grown(r, x, z, pad + 0.4)) && world.dirtWeight(x, z) < 0.01) past.push(heightOf(i));
        }
        expect(near.length).toBeGreaterThan(20);
        expect(past.length).toBeGreaterThan(20);
        expect(mean(near)).toBeLessThan(mean(past) * 0.85);
    });

    it('clumps: meadows and thin patches, and the camp fuller than the far hills', () => {
        // Blades a cell of one unit, over the camp and its first ring.
        const cells = new Map<string, number>();
        let camp = 0;
        let far = 0;
        for (let i = 0; i < field.count; i++) {
            const { x, z } = rootOf(i);
            const d = world.campDistance(x, z);
            if (d < 4) {
                camp++;
                const key = `${Math.floor(x)},${Math.floor(z)}`;
                cells.set(key, (cells.get(key) ?? 0) + 1);
            } else if (d > CAMP_3D.blades.falloff.to) far++;
        }
        const counts = [...cells.values()].sort((a, b) => a - b);
        const tenth = Math.max(1, Math.floor(counts.length / 10));
        const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);
        expect(sum(counts.slice(-tenth))).toBeGreaterThan(2 * sum(counts.slice(0, tenth)));
        // Per unit of ground: the camp's ring is many times as dense as past the falloff.
        expect(camp).toBeGreaterThan(far);
    });

    it('takes the ground\'s colour under each blade, and a blade colour of it times its patch\'s tone', () => {
        const c = new THREE.Color();
        const { tone, jitter } = CAMP_3D.blades;
        const factors = [1, tone.sunlit[1], tone.deep[1]];
        for (let i = 0; i < field.count; i += 97) {
            const { x, z } = rootOf(i);
            world.groundColour(x, z, 0, c);
            // Bytes of the square root, as the shader squares them back.
            const g = [field.ground[i * 4], field.ground[i * 4 + 1], field.ground[i * 4 + 2]].map(v => (v / 255) ** 2);
            expect(Math.abs(g[1] - c.g), `${x},${z}`).toBeLessThan(0.04);
            const b = colourOf(i);
            // Between the deepest and the most sunlit a patch takes the ground's green, give or take the blade's own lightness.
            const kind = field.kind[i * 4 + 1] > 0 ? 0.88 : 1;
            expect(b[1], `${x},${z}`).toBeGreaterThanOrEqual(g[1] * Math.min(...factors) * (1 - jitter.light / 2) * kind - 0.01);
            expect(b[1], `${x},${z}`).toBeLessThanOrEqual(g[1] * Math.max(...factors) * (1 + jitter.light / 2) + 0.01);
        }
    });
});

describe('the blades\' variance', () => {
    const n = field.count;
    const indices = Array.from({ length: n }, (_, i) => i);
    /** Blades a 2-unit cell over the camp's middle, for patch statistics. */
    const cells = (of: CampBladeScatter, value: (i: number) => number) => {
        const out = new Map<string, number[]>();
        for (let i = 0; i < of.count; i++) {
            const { x, z } = rootOf(i, of);
            if (world.campDistance(x, z) > 2) continue;
            const key = `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
            if (!out.has(key)) out.set(key, []);
            out.get(key)!.push(value(i));
        }
        return [...out.values()].filter(xs => xs.length >= 30).map(mean);
    };

    it('runs from a short lawn to tall wisps, in patches rather than blade by blade', () => {
        const heights = indices.map(i => heightOf(i)).sort((a, b) => a - b);
        const at = (q: number) => heights[Math.floor(q * n)];
        // A wide range: the tallest tenth over twice the shortest tenth's height (the first blade lawn's was 2.1 on this field).
        expect(at(0.9) / at(0.1)).toBeGreaterThan(2.2);
        // …and patchy: the cells' mean heights spread far wider than one cell's blades would by chance.
        const means = cells(field, i => heightOf(i)).sort((a, b) => a - b);
        expect(means.length).toBeGreaterThan(20);
        expect(means[Math.floor(means.length * 0.9)] / means[Math.floor(means.length * 0.1)]).toBeGreaterThan(1.6);
    });

    it('greens in soft patches: a sunlit cell is yellower than a deep one', () => {
        // Red over green, per cell: the sunlit yellow-green leans to red, the deep green away from it.
        const warmth = cells(field, i => colourOf(i)[0] / Math.max(1e-4, colourOf(i)[1])).sort((a, b) => a - b);
        expect(warmth[warmth.length - 1] - warmth[0]).toBeGreaterThan(0.08);
        const light = cells(field, i => colourOf(i)[1]).sort((a, b) => a - b);
        expect(light[light.length - 1] / light[0]).toBeGreaterThan(1.2);
    });

    it('mixes in a few seed heads and broad leaves, and a few dry tips, each at a low share', () => {
        const share = (channel: number) => indices.filter(i => field.kind[i * 4 + channel] > 0).length / n;
        const { kinds, dry } = CAMP_3D.blades;
        // The seed heads gather among the tall wisps, so their share is the field's: a few, never many.
        expect(share(2)).toBeGreaterThan(kinds.seed / 5);
        expect(share(2)).toBeLessThan(kinds.seed * 2);
        expect(share(1)).toBeGreaterThan(kinds.broad / 2);
        expect(share(1)).toBeLessThan(kinds.broad * 2);
        expect(share(0)).toBeGreaterThan(dry.share);
        expect(share(0)).toBeLessThan(dry.share + dry.patch);
        // Never both: a blade is one kind.
        expect(indices.some(i => field.kind[i * 4 + 1] > 0 && field.kind[i * 4 + 2] > 0)).toBe(false);
        // A seed head stands tall, a broad leaf low and wide.
        const of = (channel: number, value: (i: number) => number) => mean(indices.filter(i => field.kind[i * 4 + channel] > 0).map(value));
        const plain = (value: (i: number) => number) => mean(indices.filter(i => field.kind[i * 4 + 1] === 0 && field.kind[i * 4 + 2] === 0).map(value));
        expect(of(2, i => heightOf(i))).toBeGreaterThan(plain(i => heightOf(i)));
        expect(of(1, i => heightOf(i))).toBeLessThan(plain(i => heightOf(i)));
        expect(of(1, i => field.shape[i * 4])).toBeGreaterThan(plain(i => field.shape[i * 4]));
    });

    it('weighs each blade\'s sway: the broad leaves least and the seed heads more than a plain blade', () => {
        const sway = (i: number) => (field.kind[i * 4 + 3] / 255) * SWAY_MAX;
        const { sway: weights } = CAMP_3D.blades;
        for (let i = 0; i < n; i += 13) {
            if (field.kind[i * 4 + 1] > 0) expect(sway(i)).toBeCloseTo(weights.broad, 1);
            else if (field.kind[i * 4 + 2] > 0) expect(sway(i)).toBeCloseTo(weights.seed, 1);
            else {
                expect(sway(i)).toBeGreaterThanOrEqual(weights.blade - 0.01);
                expect(sway(i)).toBeLessThanOrEqual(weights.tall + 0.01);
            }
        }
    });
});

describe('the under-layer', () => {
    const u = CAMP_3D.blades.under;

    it('is a stream of its own: the same every build, and the blades\' unmoved by it', () => {
        expect(under.count).toBe(UNDER_MAX);
        const again = scatterCampBlades(world, 'forest', UNDER_MAX, keepOut, CAMP_3D.world, { layer: 'under' });
        expect([again.root, again.shape, again.colour, again.kind]).toEqual([under.root, under.shape, under.colour, under.kind]);
        expect(under.root.slice(0, 8)).not.toEqual(field.root.slice(0, 8));
        // One ground reading shared by both layers carries each on as alone.
        const reading = new CampBladeGround(world, keepOut);
        const blades = new CampBladeScatter(reading, 'forest', MAX);
        const shared = new CampBladeScatter(reading, 'forest', UNDER_MAX, { layer: 'under' });
        shared.fillTo(UNDER_MAX);
        blades.fillTo(MAX);
        expect([blades.root, shared.root]).toEqual([field.root, under.root]);
    });

    it('grows on grass ground clear of every keep-out, on the camp and close round it only, short and swaying least', () => {
        for (let i = 0; i < under.count; i++) {
            const { x, y, z } = rootOf(i, under);
            if (!grassGround(world, x, z) || !clearOfKeepOut(keepOut, x, z)) expect.fail(`under-blade at ${x},${z} off grass ground`);
            expect(world.campDistance(x, z)).toBeLessThan(u.falloff.to);
            expect(y + BLADE_SINK).toBeCloseTo(meshAt(x, z), 5);
            expect(heightOf(i, under)).toBeLessThanOrEqual((u.height.min + u.height.spread) * 1.01);
            expect(under.kind[i * 4 + 1] + under.kind[i * 4 + 2] + under.kind[i * 4]).toBe(0);
            expect((under.kind[i * 4 + 3] / 255) * SWAY_MAX).toBeCloseTo(CAMP_3D.blades.sway.under, 1);
        }
    });

    it('fills in where the meadows are thin: densest where the blades are fewest', () => {
        // Blades and under-blades a 1-unit cell on the camp: where one is above its median, the other is below more often than not.
        const tally = (of: CampBladeScatter) => {
            const out = new Map<string, number>();
            for (let i = 0; i < of.count; i++) {
                const { x, z } = rootOf(i, of);
                if (world.campDistance(x, z) > 0) continue;
                const key = `${Math.floor(x)},${Math.floor(z)}`;
                out.set(key, (out.get(key) ?? 0) + 1);
            }
            return out;
        };
        const top = tally(field);
        const low = tally(under);
        const keys = [...top.keys()].filter(key => (top.get(key) ?? 0) > 20 && low.has(key));
        const ratio = keys.map(key => low.get(key)! / top.get(key)!).sort((a, b) => a - b);
        expect(keys.length).toBeGreaterThan(20);
        const thin = keys.filter(key => top.get(key)! < mean(keys.map(k => top.get(k)!)));
        const lush = keys.filter(key => top.get(key)! >= mean(keys.map(k => top.get(k)!)));
        const ratioOf = (ks: string[]) => mean(ks.map(key => low.get(key)! / top.get(key)!));
        expect(ratioOf(thin)).toBeGreaterThan(ratioOf(lush));
        expect(ratio[ratio.length - 1]).toBeGreaterThan(ratio[0]);
    });
});

/** Blades a layer submits before culling: its carrier tile's and every other tile's. */
const drawnOver = (layer: THREE.Object3D) => [layer, ...layer.children]
    .reduce((sum, tile) => sum + (tile.visible ? ((tile as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount : 0), 0);

describe('CampBladeGrass', () => {
    it('cuts each layer into tiles the camera culls on its own, few enough to draw', () => {
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: 0.02, keepOut });
        grass.applyGraphics(graphicsPreset('ultra'));
        const tiles = [grass.mesh, grass.underMesh].map(layer => [layer, ...layer.children] as THREE.Mesh[]);
        // The most a camera that saw the whole lawn would draw (57 and 17 at the full count, 2026-12-20); the start view draws about a third of it.
        expect(tiles[0].length).toBeGreaterThan(20);
        expect(tiles[0].length).toBeLessThanOrEqual(60);
        expect(tiles[1].length).toBeGreaterThan(5);
        expect(tiles[1].length).toBeLessThanOrEqual(25);
        expect(tiles.flat().every(tile => tile.frustumCulled && !tile.castShadow && tile.receiveShadow && tile.material === grass.mesh.material)).toBe(true);
        grass.dispose();
    });

    it('is two opaque draws on one material, the blades and the under-layer, casting nothing, receiving the sun\'s shadow', () => {
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: 0.02, keepOut });
        expect(grass.group.name).toBe('camp-3d-grass');
        expect(grass.group.children).toEqual([grass.mesh, grass.underMesh]);
        expect(grass.meshes).toEqual([grass.mesh, grass.underMesh]);
        expect(grass.meshes.map(mesh => mesh.name)).toEqual(['camp-3d-grass:blades', 'camp-3d-grass:under']);
        expect(grass.underMesh.material).toBe(grass.mesh.material);
        for (const mesh of [grass.mesh, grass.underMesh]) {
            expect(mesh.geometry).toBeInstanceOf(THREE.InstancedBufferGeometry);
            // Without a normal attribute three flat-shades a Lambert mesh, and the blade's normal has no varying.
            expect(mesh.geometry.getAttribute('normal')).toBeDefined();
            expect(['aRoot', 'aShape', 'aColour', 'aGround', 'aKind'].every(name => mesh.geometry.getAttribute(name) !== undefined)).toBe(true);
            expect([mesh.castShadow, mesh.receiveShadow]).toEqual([false, true]);
        }
        expect(grass.mesh.geometry.drawRange.count / 3).toBe(BLADE_TRIANGLES);
        expect(grass.underMesh.geometry.drawRange.count / 3).toBe(UNDER_TRIANGLES);
        const material = grass.mesh.material;
        expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect([material.transparent, material.depthWrite, material.side, material.fog]).toEqual([false, true, THREE.DoubleSide, true]);
        grass.dispose();
    });

    it('draws a setting\'s share of each layer from Medium up, and none at Low or on the software row', () => {
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: 0.02, keepOut });
        const max = [Math.round(CAMP_3D.blades.count * 0.02), Math.round(CAMP_3D.blades.under.count * 0.02)];
        expect([grass.scatter.max, grass.under.max]).toEqual(max);
        expect([grass.count, grass.mesh.visible, grass.underMesh.visible]).toEqual([0, false, false]);
        for (const preset of GRAPHICS_PRESET_ORDER) {
            const settings = graphicsPreset(preset);
            grass.applyGraphics(settings);
            const expected = max.map(m => (settings.foliageDensity >= CAMP_3D.grass.fromDensity ? Math.floor(m * settings.foliageDensity) : 0));
            expect(grass.counts, preset).toEqual(expected);
            expect(grass.count, preset).toBe(expected[0] + expected[1]);
            expect([drawnOver(grass.mesh), drawnOver(grass.underMesh)], preset).toEqual(expected);
            expect([grass.mesh.visible, grass.underMesh.visible], preset).toEqual(expected.map(e => e > 0));
            expect(grass.triangles, preset).toBe(expected[0] * BLADE_TRIANGLES + expected[1] * UNDER_TRIANGLES);
        }
        for (const preset of ['software', 'low'] as const) {
            grass.applyGraphics(graphicsPreset(preset));
            expect(grass.count, preset).toBe(0);
        }
        grass.dispose();
    });

    it('scatters only what a setting draws: nothing at Low or on the software row, and a denser one carries the same stream on', () => {
        const uniforms = foliageUniforms();
        const low = new CampBladeGrass(world, uniforms, { seed: 'forest', share: 0.02, keepOut });
        low.applyGraphics(graphicsPreset('software'));
        low.applyGraphics(graphicsPreset('low'));
        expect([low.scattered, low.reading.read]).toEqual([0, false]);
        // Medium, then Ultra: the first blades are Medium's, and the rest carry on from them.
        low.applyGraphics(graphicsPreset('medium'));
        const medium = low.scatter.count;
        expect(medium).toBe(Math.floor(low.scatter.max * graphicsPreset('medium').foliageDensity));
        const { mesh, underMesh } = low;
        expect([drawnOver(mesh), drawnOver(underMesh)]).toEqual(low.counts);
        low.applyGraphics(graphicsPreset('ultra'));
        expect(low.scatter.count).toBeGreaterThan(medium);
        // Laid out again on the same carriers, which the AO pass's list holds.
        expect([low.mesh, low.underMesh]).toEqual([mesh, underMesh]);
        expect([drawnOver(mesh), drawnOver(underMesh)]).toEqual(low.counts);
        const once = scatterCampBlades(world, 'forest', low.scatter.max, keepOut);
        expect(low.scatter.root.slice(0, low.scatter.count * 4)).toEqual(once.root.slice(0, low.scatter.count * 4));
        expect(low.scatter.colour.slice(0, low.scatter.count * 4)).toEqual(once.colour.slice(0, low.scatter.count * 4));
        const onceUnder = scatterCampBlades(world, 'forest', low.under.max, keepOut, CAMP_3D.world, { layer: 'under' });
        expect(low.under.root.slice(0, low.under.count * 4)).toEqual(onceUnder.root.slice(0, low.under.count * 4));
        low.dispose();
    });

    it('takes a camp\'s look: its straw in the shader, its height, and its share of the under-layer', () => {
        const look = { height: 0.8, under: 0.5, dry: { share: 0.2, patch: 0, colour: 0xaa8844 } };
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: 0.02, keepOut, look });
        expect(grass.under.max).toBe(Math.round(CAMP_3D.blades.under.count * 0.02 * 0.5));
        const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
        grass.mesh.material.onBeforeCompile(shader as never, undefined as never);
        expect((shader.uniforms['uBladeDry'].value as THREE.Color).getHex()).toBe(bladeDryColour(look).getHex());
        expect(bladeDryColour(look).getHex()).toBe(new THREE.Color(0xaa8844).getHex());
        grass.applyGraphics(graphicsPreset('ultra'));
        const forest = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: 0.02, keepOut });
        forest.applyGraphics(graphicsPreset('ultra'));
        const heights = (of: CampBladeScatter) => mean(Array.from({ length: of.count }, (_, i) => heightOf(i, of)));
        expect(heights(grass.scatter) / heights(forest.scatter)).toBeCloseTo(0.8, 1);
        const dry = (of: CampBladeScatter) => Array.from({ length: of.count }, (_, i) => of.kind[i * 4]).filter(v => v > 0).length / of.count;
        expect(dry(grass.scatter)).toBeGreaterThan(0.15);
        grass.dispose();
        forest.dispose();
    });

    it('grows none for a camp with no grass', () => {
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'snow', share: 0 });
        grass.applyGraphics(graphicsPreset('ultra'));
        expect([grass.scatter.max, grass.under.max, grass.scattered, grass.count, grass.mesh.visible, grass.underMesh.visible]).toEqual([0, 0, 0, 0, false, false]);
        grass.dispose();
    });
});

describe('the blades\' shader', () => {
    const patched = (uniforms = foliageUniforms()) => {
        const shader = {
            uniforms: {} as Record<string, THREE.IUniform>,
            vertexShader: THREE.ShaderLib.lambert.vertexShader,
            fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
        };
        patchBladeShader(shader, uniforms);
        return shader;
    };

    it('hangs off anchors three\'s Lambert program still has, and replaces each', () => {
        for (const anchor of BLADE_SHADER_ANCHORS.vertex) expect(THREE.ShaderLib.lambert.vertexShader, anchor).toContain(anchor);
        for (const anchor of BLADE_SHADER_ANCHORS.fragment) expect(THREE.ShaderLib.lambert.fragmentShader, anchor).toContain(anchor);
        const shader = patched();
        expect(shader.vertexShader).not.toContain('#include <beginnormal_vertex>');
        expect(shader.vertexShader).not.toContain('#include <begin_vertex>');
        expect(shader.vertexShader).toContain('vec3 transformed = bgAt;');
        expect(shader.fragmentShader).not.toContain('#include <color_fragment>');
        expect(shader.fragmentShader).not.toContain('#include <normal_fragment_begin>');
    });

    it('lights a blade through with the camp\'s one directional light, shadowed: three\'s loop leaves it in `directLight` last', () => {
        const begin = THREE.ShaderChunk.lights_fragment_begin;
        expect(begin).toContain('IncidentLight directLight;');
        // Directional lights come after the point and spot lights, and nothing after them writes it.
        const dir = begin.indexOf('NUM_DIR_LIGHTS > 0');
        expect(dir).toBeGreaterThan(begin.indexOf('NUM_POINT_LIGHTS > 0'));
        expect(dir).toBeGreaterThan(begin.indexOf('NUM_SPOT_LIGHTS > 0'));
        expect(begin.slice(begin.indexOf('}', begin.indexOf('RE_Direct( directLight', dir)))).not.toMatch(/directLight\s*[.=]/);
        expect(patched().fragmentShader).toContain('reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb');
    });

    it('holds still under Reduce Motion: every bend of the wind is times the scene\'s `uWind`', () => {
        const uniforms = foliageUniforms();
        const shader = patched(uniforms);
        expect(shader.uniforms['uWind']).toBe(uniforms.uWind);
        expect(shader.uniforms['uTime']).toBe(uniforms.uTime);
        expect(shader.uniforms['uFocus']).toBe(uniforms.uFocus);
        expect(shader.vertexShader).toContain('float bgPush = uWind * (');
        // Each blade's sway weight scales the push, and so is stilled with it.
        expect(shader.vertexShader).toMatch(/float bgPush = uWind \* \(.*\) \* bgT \* bgT \* aKind\.w \* /);
        // The clock moves nothing but the push and the gust it is made of.
        const uses = shader.vertexShader.split('\n').filter(line => line.includes('uTime') && !line.startsWith('uniform'));
        expect(uses).toHaveLength(2);
        expect(uses.every(line => line.startsWith('float bgGust') || line.startsWith('float bgPush = uWind * ('))).toBe(true);
        // …and the push only moves the blade through `bgPush`.
        expect(shader.vertexShader.match(/bgGust/g)).toHaveLength(3);
    });

    it('roots a blade in the ground\'s colour and fades a far one into it', () => {
        const { fragmentShader } = patched();
        expect(fragmentShader).toContain('bgC = mix(vBladeGround, bgC, smoothstep(0.0, 0.3, bgUv.y))');
        expect(fragmentShader).toContain('diffuseColor.rgb *= mix(bgC, vBladeGround, vBladeFade);');
    });
});
