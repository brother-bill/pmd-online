import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { WARES_STALL_BOX, WARES_STALL_MODEL_DY } from '../../config/wares-stall';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { GRAPHICS_PRESET_ORDER, graphicsForQuality, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { PlotExitFact } from '../../services/plot-scene-source';
import { clearOfKeepOut } from './camp-3d-foliage';
import { campCoverKeepOut, campGrassShown, CampLazyLawn, grassGround, grassGroundBesideDirt, grassOffDirt, type CampLawn } from './camp-3d-grass';
import { grassTuft, SLICE_TUFT } from './camp-3d-foliage-geometry';
import { foliageUniforms, grassMaterial } from './camp-3d-materials';
import { campWorld } from './camp-world';

/**
 * What the camp's lawn shares (`camp-3d-grass.ts`): grass ground, the
 * keep-outs, when a setting draws grass and the lazy lawn the blades land
 * in. The tuft shapes (`CAMP_3D.grass.variants`) are the lake's now
 * (`lakeside-grass.ts`); the camp's own tufts went on 2026-11-23.
 */

/** A way off west across the flat square's edge, and Sudowoodo's stand south of the yard. */
const EXIT: PlotExitFact = { dir: 'left', trigger: { x: 84, y: 200, w: 16, h: 40 }, path: { x: 60, y: 200, w: 24, h: 40 } };
const WARES = { x: 150, y: 230 };
const facts = { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN };
const world = campWorld(campTestField(), facts);
const keepOut = campCoverKeepOut({ exits: [EXIT], wares: WARES }, world);
/** Before the denser lawn (2026-11-22): 18,000 tufts of the slice's one 96-triangle shape. */
const BEFORE = { tufts: 18000, triangles: 96 };

const triangles = (geometry: THREE.BufferGeometry) => geometry.index!.count / 3;

describe('grass tuft variants', () => {
    it('keeps the slice\'s tuft as it was: 96 triangles', () => {
        expect(triangles(grassTuft(9))).toBe(BEFORE.triangles);
        expect(triangles(grassTuft(9, SLICE_TUFT))).toBe(BEFORE.triangles);
    });

    it('has three named variants, each cheaper than the slice\'s tuft', () => {
        const { variants } = CAMP_3D.grass;
        expect(variants.map(v => v.name)).toEqual(['lawn', 'clump', 'tall']);
        for (const shape of variants) expect(triangles(grassTuft(1, shape)), shape.name).toBeLessThan(BEFORE.triangles);
    });

    it('keeps the camp\'s triangle budget at the slice\'s Ultra lawn', () => {
        expect(CAMP_3D.grass.triangleBudget).toBe(BEFORE.tufts * BEFORE.triangles);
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
        const material = grassMaterial(uniforms);
        const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <clipping_planes_fragment>\n#include <opaque_fragment>' } as unknown as THREE.WebGLProgramParametersWithUniforms;
        material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
        expect(shader.vertexShader).toContain('float windW = sway * uAmp * uWind * gust;');
        expect(shader.uniforms['uWind']).toBe(uniforms.uWind);
        material.dispose();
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

describe('campGrassShown', () => {
    it('is Full\'s alone: Light (Low) draws no grass, Full (High) does, and so do Medium and Ultra', () => {
        expect(campGrassShown(graphicsForQuality('light'))).toBe(false);
        expect(campGrassShown(graphicsForQuality('full'))).toBe(true);
        expect(GRAPHICS_PRESET_ORDER.filter(preset => campGrassShown(graphicsPreset(preset)))).toEqual(['medium', 'high', 'ultra']);
    });
});

describe('grassGround', () => {
    it('is off the dirt and the rest of it, both: no point is grass ground unless both parts say so', () => {
        const kinds = { grass: 0, dirt: 0, rest: 0 };
        for (let x = -4; x <= 14; x += 0.37) {
            for (let z = -4; z <= 14; z += 0.41) {
                const off = grassOffDirt(world, x, z);
                const beside = grassGroundBesideDirt(world, x, z);
                expect(grassGround(world, x, z), `${x},${z}`).toBe(off && beside);
                expect(off).toBe(world.dirtWeight(x, z) < 0.25);
                if (off && beside) kinds.grass++;
                else if (!off) kinds.dirt++;
                else kinds.rest++;
            }
        }
        // The flat square has grass, the yard's and the path's dirt, and the pond off its west edge.
        expect(Object.values(kinds).every(n => n > 0)).toBe(true);
    });
});

describe('CampLazyLawn', () => {
    const lawn = (): CampLawn & { applied: number } => {
        const group = new THREE.Group();
        const mesh = new THREE.Mesh();
        group.add(mesh);
        return {
            group, meshes: [mesh], applied: 0, count: 7, triangles: 49,
            applyGraphics(): void {
                this.applied++;
            },
            dispose: vi.fn(),
        };
    };

    it('asks for its lawn at the first setting that draws grass, and holds that lawn\'s draws in its own group', async () => {
        const built = lawn();
        const load = vi.fn(() => Promise.resolve(built));
        const lazy = new CampLazyLawn(load);
        expect(lazy.group.name).toBe('camp-3d-grass');
        lazy.applyGraphics(graphicsForQuality('light'));
        expect(load).not.toHaveBeenCalled();
        lazy.applyGraphics(graphicsForQuality('full'));
        lazy.applyGraphics(graphicsPreset('ultra'));
        expect(load).toHaveBeenCalledTimes(1);
        await lazy.ready;
        expect(lazy.meshes).toEqual(built.meshes);
        expect(lazy.group.children).toEqual(built.meshes);
        expect([lazy.count, lazy.triangles, built.applied]).toEqual([7, 49, 1]);
        lazy.dispose();
        expect(built.dispose).toHaveBeenCalled();
    });

    it('with no loader (a camp with no grass, the Snow) asks for nothing and draws nothing, at every setting', async () => {
        const lazy = new CampLazyLawn(null);
        for (const preset of ['software', ...GRAPHICS_PRESET_ORDER] as const) lazy.applyGraphics(graphicsPreset(preset));
        await lazy.ready;
        expect([lazy.count, lazy.triangles, lazy.meshes.length, lazy.group.children.length]).toEqual([0, 0, 0, 0]);
        lazy.dispose();
    });
});
