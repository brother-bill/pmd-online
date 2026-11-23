import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { WARES_STALL_BOX, WARES_STALL_MODEL_DY } from '../../config/wares-stall';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { GRAPHICS_PRESET_ORDER, graphicsForQuality, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { PlotExitFact } from '../../services/plot-scene-source';
import { clearOfKeepOut } from './camp-3d-foliage';
import { campCoverKeepOut, campGrassShown, CampLazyLawn, type CampLawn } from './camp-3d-grass';
import { grassTuft, SLICE_TUFT } from './camp-3d-foliage-geometry';
import { foliageUniforms, grassMaterial } from './camp-3d-materials';
import { campWorld } from './camp-world';

/**
 * What the camp's lawn shares (`camp-3d-grass.ts`): the keep-outs, the
 * setting that draws it and the lazy lawn the blades arrive through
 * (owner 2026-11-23: single blades on every camp, `camp-3d-blade-grass.spec.ts`),
 * and the tuft builder the lake's near bank still grows (`lakeside-grass.ts`).
 */

/** A way off west across the flat square's edge, and Sudowoodo's stand south of the yard. */
const EXIT: PlotExitFact = { dir: 'left', trigger: { x: 84, y: 200, w: 16, h: 40 }, path: { x: 60, y: 200, w: 24, h: 40 } };
const WARES = { x: 150, y: 230 };
const facts = { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN };
const world = campWorld(campTestField(), facts);
const keepOut = campCoverKeepOut({ exits: [EXIT], wares: WARES }, world);
/** The slice's lawn (until 2026-11-22): 18,000 tufts of one 96-triangle shape, every camp's lawn's cap since. */
const BEFORE = { tufts: 18000, triangles: 96 };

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

    it('keeps the slice\'s Ultra lawn as every camp\'s triangle budget', () => {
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

describe('CampLazyLawn', () => {
    /** A lawn of one mesh that counts what it was asked to draw. */
    function standIn(): CampLawn & { readonly asked: number[]; disposed: boolean } {
        const mesh = new THREE.Mesh();
        mesh.name = 'stand-in';
        const asked: number[] = [];
        const lawn = {
            group: new THREE.Group(), meshes: [mesh], asked, disposed: false,
            applyGraphics: (settings: { foliageDensity: number }) => asked.push(settings.foliageDensity),
            get count() { return asked.length ? 1 : 0; },
            get triangles() { return 0; },
            dispose: () => { lawn.disposed = true; },
        };
        return lawn;
    }

    it('stands its group from the start, empty, and asks for nothing at Low or on the software row', async () => {
        const load = vi.fn(() => Promise.resolve(standIn()));
        const lawn = new CampLazyLawn(load);
        expect(lawn.group.name).toBe('camp-3d-grass');
        expect(lawn.group.children).toEqual([]);
        lawn.applyGraphics(graphicsPreset('software'));
        lawn.applyGraphics(graphicsPreset('low'));
        await lawn.ready;
        expect(load).not.toHaveBeenCalled();
        expect([lawn.count, lawn.meshes]).toEqual([0, []]);
    });

    it('asks once, at the first setting that draws grass, and draws the last setting asked when it lands', async () => {
        const inner = standIn();
        const load = vi.fn(() => Promise.resolve(inner));
        const lawn = new CampLazyLawn(load);
        lawn.applyGraphics(graphicsPreset('medium'));
        lawn.applyGraphics(graphicsPreset('ultra'));
        expect(load).toHaveBeenCalledTimes(1);
        await lawn.ready;
        expect(inner.asked).toEqual([graphicsPreset('ultra').foliageDensity]);
        expect(lawn.group.children.map(child => child.name)).toEqual(['stand-in']);
        expect(lawn.meshes).toBe(inner.meshes);
        lawn.applyGraphics(graphicsPreset('high'));
        expect(inner.asked.at(-1)).toBe(graphicsPreset('high').foliageDensity);
    });

    it('asks again after a chunk that never came, and never for a camp with no grass', async () => {
        const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(standIn());
        const lawn = new CampLazyLawn(load);
        lawn.applyGraphics(graphicsPreset('high'));
        await lawn.ready;
        expect(lawn.meshes).toEqual([]);
        lawn.applyGraphics(graphicsPreset('high'));
        await lawn.ready;
        expect(load).toHaveBeenCalledTimes(2);
        expect(lawn.meshes).toHaveLength(1);
        const none = new CampLazyLawn(null);
        none.applyGraphics(graphicsPreset('ultra'));
        await none.ready;
        expect([none.count, none.meshes, none.group.children]).toEqual([0, [], []]);
    });

    it('frees a lawn that lands after it was disposed', async () => {
        const inner = standIn();
        const lawn = new CampLazyLawn(() => Promise.resolve(inner));
        lawn.applyGraphics(graphicsPreset('high'));
        lawn.dispose();
        await lawn.ready;
        expect(inner.disposed).toBe(true);
        expect(lawn.group.children).toEqual([]);
    });
});
