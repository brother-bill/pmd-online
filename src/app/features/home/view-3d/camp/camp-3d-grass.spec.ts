import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { WARES_STALL_BOX, WARES_STALL_MODEL_DY } from '../../config/wares-stall';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { GRAPHICS_PRESET_ORDER, graphicsForQuality, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { PlotExitFact } from '../../services/plot-scene-source';
import { clearOfKeepOut } from './camp-3d-foliage';
import { CampGrass, campCoverKeepOut, campGrassShown, grassGround, scatterCampGrass } from './camp-3d-grass';
import { grassTuft, SLICE_TUFT } from './camp-3d-foliage-geometry';
import { foliageUniforms } from './camp-3d-materials';
import { campWorld } from './camp-world';

/**
 * The camp's grass (ticket #3303 step 7; denser, owner 2026-11-21): one
 * instanced draw per tuft variant, seeded by the camp, on grass ground
 * only, clear of the keep-outs, and Full's alone.
 */

/** A way off west across the flat square's edge, and Sudowoodo's stand south of the yard. */
const EXIT: PlotExitFact = { dir: 'left', trigger: { x: 84, y: 200, w: 16, h: 40 }, path: { x: 60, y: 200, w: 24, h: 40 } };
const WARES = { x: 150, y: 230 };
const facts = { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN };
const world = campWorld(campTestField(), facts);
const keepOut = campCoverKeepOut({ exits: [EXIT], wares: WARES }, world);
const SHARE = 0.1;
const MAX = Math.round(CAMP_3D.grass.tufts * SHARE);
/** Before the denser lawn (2026-11-22): 18,000 tufts of the slice's one 96-triangle shape. */
const BEFORE = { tufts: 18000, triangles: 96 };

function instances(mesh: THREE.InstancedMesh): THREE.Vector3[] {
    const m = new THREE.Matrix4();
    return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, m);
        return new THREE.Vector3().setFromMatrixPosition(m);
    });
}

const triangles = (geometry: THREE.BufferGeometry) => geometry.index!.count / 3;

describe('grass tuft variants', () => {
    it('keeps the slice\'s tuft as it was: 96 triangles', () => {
        expect(triangles(grassTuft(9))).toBe(BEFORE.triangles);
        expect(triangles(grassTuft(9, SLICE_TUFT))).toBe(BEFORE.triangles);
    });

    it('grows at least three variants, each cheaper than the slice\'s tuft, and their shares make the whole scatter', () => {
        const { variants } = CAMP_3D.grass;
        expect(variants.length).toBeGreaterThanOrEqual(3);
        for (const shape of variants) expect(triangles(grassTuft(1, shape)), shape.name).toBeLessThan(BEFORE.triangles);
        expect(variants.reduce((sum, v) => sum + v.share, 0)).toBeCloseTo(1, 9);
        expect(new Set(variants.map(v => v.name)).size).toBe(variants.length);
    });

    it('costs no more triangles at the densest setting than the slice\'s lawn did', () => {
        const worst = Math.max(...CAMP_3D.grass.variants.map(shape => triangles(grassTuft(1, shape))));
        expect(CAMP_3D.grass.triangleBudget).toBe(BEFORE.tufts * BEFORE.triangles);
        expect(CAMP_3D.grass.tufts * worst).toBeLessThanOrEqual(CAMP_3D.grass.triangleBudget);
        // And it is denser: more tufts than before.
        expect(CAMP_3D.grass.tufts).toBeGreaterThan(BEFORE.tufts);
    });
});

describe('the grass\'s wind', () => {
    const swayOf = (geometry: THREE.BufferGeometry) => Math.max(...Array.from(geometry.getAttribute('sway').array));

    it('weights each variant\'s blades by its `sway`: the tall wisps move more than the lawn, the clumps less', () => {
        const [lawn, clump, tall] = CAMP_3D.grass.variants;
        expect(tall.sway).toBeGreaterThan(lawn.sway);
        expect(clump.sway).toBeLessThan(lawn.sway);
        const plain = swayOf(grassTuft(1, { ...lawn, sway: 1 }));
        for (const shape of CAMP_3D.grass.variants) expect(swayOf(grassTuft(1, shape)), shape.name).toBeCloseTo(plain * shape.sway, 6);
        // The slice's tuft keeps the slice's weight.
        expect(swayOf(grassTuft(9))).toBeCloseTo(0.18, 6);
    });

    it('stills every variant under Reduce Motion: the weight only ever multiplies the scene\'s `uWind`', () => {
        const uniforms = foliageUniforms();
        const grass = new CampGrass(world, uniforms, { seed: 'forest', share: SHARE, keepOut });
        const material = grass.meshes[0].material as THREE.MeshLambertMaterial;
        for (const mesh of grass.meshes) expect(mesh.material).toBe(material);
        const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <clipping_planes_fragment>\n#include <opaque_fragment>' } as unknown as THREE.WebGLProgramParametersWithUniforms;
        material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
        expect(shader.vertexShader).toContain('float windW = sway * uAmp * uWind * gust;');
        expect(shader.uniforms['uWind']).toBe(uniforms.uWind);
        grass.dispose();
    });
});

describe('campCoverKeepOut', () => {
    const k = world.field.worldPerPx;

    it('keeps out the yard\'s grid, each way off\'s trigger and Sudowoodo\'s stall, padded', () => {
        expect(keepOut).toHaveLength(3);
        const yard = world.yard!;
        const stallX = WARES.x;
        const stallZ = (WARES.y - WARES_STALL_MODEL_DY + WARES_STALL_BOX.dy + WARES_STALL_BOX.h / 2) * k;
        for (const [x, z] of [
            [(yard.x0 + yard.x1) / 2, (yard.z0 + yard.z1) / 2], [yard.x0 + 1e-6, yard.z0 + 1e-6], [yard.x1 + 2 * k, yard.z1],
            [(EXIT.trigger.x + 1) * k, (EXIT.trigger.y + 1) * k], [(EXIT.trigger.x + EXIT.trigger.w) * k, (EXIT.trigger.y + EXIT.trigger.h) * k],
            [(stallX + WARES_STALL_BOX.dx) * k, stallZ], [stallX * k, stallZ], [(stallX - WARES_STALL_BOX.dx) * k, stallZ],
        ]) expect(clearOfKeepOut(keepOut, x, z), `${x}, ${z}`).toBe(false);
        // Well away from all three: clear.
        expect(clearOfKeepOut(keepOut, 300 * k, 20 * k)).toBe(true);
    });

    it('has nothing to keep out with no yard, no ways off and no stall', () => {
        expect(campCoverKeepOut({}, { yard: null, field: world.field })).toEqual([]);
        expect(campCoverKeepOut({ exits: [], wares: null }, { yard: null, field: world.field })).toEqual([]);
    });
});

describe('scatterCampGrass', () => {
    const tufts = scatterCampGrass(world, 'forest', MAX, keepOut);

    it('grows the same lawn from the same camp, and another from another', () => {
        expect(tufts.length).toBeGreaterThan(MAX / 2);
        expect(scatterCampGrass(world, 'forest', MAX, keepOut)).toEqual(tufts);
        const other = scatterCampGrass(world, 'beach', MAX, keepOut);
        expect(other.slice(0, 20)).not.toEqual(tufts.slice(0, 20));
    });

    it('takes nothing from the gameplay RNG, and the scatter nothing from Math.random', () => {
        const gameplay = vi.fn(() => 0.5);
        setGameplayRng(gameplay);
        const random = vi.spyOn(Math, 'random');
        scatterCampGrass(world, 'forest', MAX, keepOut);
        expect(random).not.toHaveBeenCalled();
        random.mockRestore();
        // Nor does the mesh round it (three draws its object ids from Math.random, not the camp).
        new CampGrass(world, foliageUniforms(), { seed: 'forest', share: SHARE, keepOut }).dispose();
        expect(gameplay).not.toHaveBeenCalled();
    });

    it('grows on grass ground only: off the yard\'s dirt and the path, out of the pond, off the tree bank, out of every keep-out', () => {
        const yard = world.yard!;
        let inCamp = 0;
        let outside = 0;
        for (const { x, z } of tufts) {
            expect(grassGround(world, x, z)).toBe(true);
            expect(world.dirtWeight(x, z)).toBeLessThan(0.25);
            expect(world.pondField(x, z)).toBeGreaterThan(1.12);
            expect(world.onBank(x, z)).toBe(false);
            expect(clearOfKeepOut(keepOut, x, z)).toBe(true);
            // Never on the yard's square, where the pieces stand.
            expect(x > yard.x0 && x < yard.x1 && z > yard.z0 && z < yard.z1).toBe(false);
            expect(Math.hypot(x - world.centre.x, z - world.centre.z)).toBeLessThanOrEqual(CAMP_3D.grass.reach + 1e-9);
            if (world.campDistance(x, z) === 0) inCamp++;
            else outside++;
        }
        // The walked camp and the hills round it both get a lawn.
        expect([inCamp, outside].every(n => n > 0)).toBe(true);
        // The stall's ground had grass before it was kept out.
        const stall = keepOut[keepOut.length - 1];
        const open = scatterCampGrass(world, 'forest', MAX);
        expect(open.some(({ x, z }) => x >= stall.x0 && x <= stall.x1 && z >= stall.z0 && z <= stall.z1)).toBe(true);
    });

    it('grows every variant, and jitters each tuft\'s color and height within the config\'s bounds', () => {
        const { variants, jitter } = CAMP_3D.grass;
        const byVariant = variants.map((_, v) => tufts.filter(t => t.variant === v).length);
        for (const n of byVariant) expect(n).toBeGreaterThan(tufts.length * 0.05);
        // The lawn is its share; the clump and the tall wisps split the rest by patch.
        expect(byVariant[0] / tufts.length).toBeCloseTo(variants[0].share, 1);
        for (const t of tufts) {
            expect(Math.abs(t.hue)).toBeLessThanOrEqual(jitter.hue / 2);
            expect(Math.abs(t.light - 1)).toBeLessThanOrEqual(jitter.light / 2);
        }
        // Spread across the whole band, not bunched.
        const span = (values: number[]) => Math.max(...values) - Math.min(...values);
        expect(span(tufts.map(t => t.light))).toBeGreaterThan(jitter.light * 0.9);
        expect(span(tufts.map(t => t.hue))).toBeGreaterThan(jitter.hue * 0.9);
        expect(span(tufts.map(t => t.stretch))).toBeGreaterThan(0.4);
    });
});

describe('a camp\'s lawn (`CampBiomeGrass`)', () => {
    const tufts = scatterCampGrass(world, 'forest', MAX, keepOut);

    it('is the Forest\'s with no look: the variants\' own shares and height', () => {
        const { variants } = CAMP_3D.grass;
        const own: [number, number, number] = [variants[0].share, variants[1].share, variants[2].share];
        expect(scatterCampGrass(world, 'forest', MAX, keepOut, {})).toEqual(tufts);
        expect(scatterCampGrass(world, 'forest', MAX, keepOut, { mix: own, height: 1 })).toEqual(tufts);
    });

    it('grows its mix in the same places: the lawn\'s part, more tall wisps for a bigger part, none for a part of 0', () => {
        const dry = scatterCampGrass(world, 'forest', MAX, keepOut, { mix: [0.2, 0.5, 0.3] });
        expect(dry.map(t => [t.x, t.z])).toEqual(tufts.map(t => [t.x, t.z]));
        const share = (list: typeof tufts, v: number) => list.filter(t => t.variant === v).length / list.length;
        expect(share(dry, 0)).toBeCloseTo(0.2, 1);
        expect(share(dry, 2)).toBeGreaterThan(share(tufts, 2));
        const short = scatterCampGrass(world, 'forest', MAX, keepOut, { mix: [0.3, 0.7, 0] });
        expect(share(short, 2)).toBe(0);
    });

    it('scales every tuft\'s height by its `height`, and leans its color toward its `tint`', () => {
        const low = scatterCampGrass(world, 'forest', MAX, keepOut, { height: 0.5 });
        low.forEach((t, i) => expect(t.stretch).toBeCloseTo(tufts[i].stretch * 0.5, 12));
        const plain = new CampGrass(world, foliageUniforms(), { seed: 'forest', share: SHARE, keepOut });
        const straw = new CampGrass(world, foliageUniforms(), { seed: 'forest', share: SHARE, keepOut, look: { tint: { colour: 0xd2bc78, amount: 0.5 } } });
        const toward = new THREE.Color(0xd2bc78);
        const a = new THREE.Color();
        const b = new THREE.Color();
        let closer = 0;
        for (let i = 0; i < 100; i++) {
            plain.meshes[0].getColorAt(i, a);
            straw.meshes[0].getColorAt(i, b);
            const off = (c: THREE.Color) => Math.hypot(c.r - toward.r, c.g - toward.g, c.b - toward.b);
            if (off(b) < off(a)) closer++;
        }
        expect(closer).toBe(100);
        expect(straw.scattered).toBe(plain.scattered);
        for (const g of [plain, straw]) g.dispose();
    });
});

describe('campGrassShown', () => {
    it('is Full\'s alone: Light (Low) draws no grass, Full (High) does, and so do Medium and Ultra', () => {
        expect(campGrassShown(graphicsForQuality('light'))).toBe(false);
        expect(campGrassShown(graphicsForQuality('full'))).toBe(true);
        expect(GRAPHICS_PRESET_ORDER.filter(preset => campGrassShown(graphicsPreset(preset)))).toEqual(['medium', 'high', 'ultra']);
    });
});

describe('CampGrass', () => {
    const grass = new CampGrass(world, foliageUniforms(), { seed: 'forest', share: SHARE, keepOut });

    it('is one instanced draw a variant: named, opaque, casting no shadow, never frustum culled', () => {
        expect(grass.group.name).toBe('camp-3d-grass');
        expect(grass.group.children).toEqual(grass.meshes);
        expect(grass.meshes.map(mesh => mesh.name)).toEqual(CAMP_3D.grass.variants.map(v => `camp-3d-grass:${v.name}`));
        for (const mesh of grass.meshes) {
            expect(mesh).toBeInstanceOf(THREE.InstancedMesh);
            expect([mesh.castShadow, mesh.receiveShadow, mesh.frustumCulled]).toEqual([false, true, false]);
            const material = mesh.material as THREE.MeshLambertMaterial;
            expect([material.transparent, material.depthWrite, material.vertexColors]).toEqual([false, true, true]);
        }
        expect(grass.scattered).toBe(scatterCampGrass(world, 'forest', MAX, keepOut).length);
    });

    it('caps each preset: none on software and Low (as before), and never more triangles than the slice\'s lawn at Medium, High and Ultra', () => {
        const drawn: Record<string, number> = {};
        for (const preset of ['software', ...GRAPHICS_PRESET_ORDER] as const) {
            const settings = graphicsPreset(preset);
            grass.applyGraphics(settings);
            drawn[preset] = grass.count;
            // The slice's lawn at this preset, scaled to the spec's sliver.
            const before = campGrassShown(settings) ? Math.floor(BEFORE.tufts * SHARE * settings.foliageDensity) : 0;
            expect(grass.triangles, preset).toBeLessThanOrEqual(before * BEFORE.triangles);
            expect(grass.count, preset).toBeLessThanOrEqual(Math.floor(MAX * settings.foliageDensity));
        }
        expect([drawn['software'], drawn['low']]).toEqual([0, 0]);
        expect(drawn['medium']).toBeLessThan(drawn['high']);
        expect(drawn['high']).toBeLessThan(drawn['ultra']);
        expect(drawn['ultra']).toBe(grass.scattered);
    });

    it('hides on Light and shows its share on Full, as a thinner lawn of the same tufts', () => {
        grass.applyGraphics(graphicsForQuality('light'));
        expect(grass.count).toBe(0);
        expect(grass.meshes.some(mesh => mesh.visible)).toBe(false);
        grass.applyGraphics(graphicsForQuality('full'));
        expect(grass.meshes.every(mesh => mesh.visible)).toBe(true);
        const high = grass.meshes.map(instances);
        grass.applyGraphics(graphicsPreset('ultra'));
        expect(grass.count).toBe(grass.scattered);
        grass.meshes.forEach((mesh, v) => expect(instances(mesh).slice(0, high[v].length)).toEqual(high[v]));
        // Just under the line: none.
        grass.applyGraphics({ foliageDensity: CAMP_3D.grass.fromDensity - 0.01 });
        expect(grass.count).toBe(0);
    });

    it('stands every tuft on the world\'s ground, tinted off the ground\'s own grass color', () => {
        grass.applyGraphics(graphicsPreset('ultra'));
        // Instance matrices are float32.
        for (const mesh of grass.meshes) {
            for (const at of instances(mesh)) expect(at.y).toBeCloseTo(world.heightAt(at.x, at.z) - 0.02, 5);
        }
        const colours = new Set<string>();
        const c = new THREE.Color();
        for (let i = 0; i < Math.min(200, grass.meshes[0].count); i++) colours.add(grass.meshes[0].getColorAt(i, c).getHexString());
        expect(colours.size).toBeGreaterThan(50);
    });

    it('frees its geometry and material', () => {
        const group = new THREE.Group();
        group.add(grass.group);
        const geometries = grass.meshes.map(mesh => vi.spyOn(mesh.geometry, 'dispose'));
        const material = vi.spyOn(grass.meshes[0].material as THREE.Material, 'dispose');
        grass.dispose();
        for (const geometry of geometries) expect(geometry).toHaveBeenCalled();
        expect(material).toHaveBeenCalled();
        expect(grass.group.parent).toBeNull();
    });
});
