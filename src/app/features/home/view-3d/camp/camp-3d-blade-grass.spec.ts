import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { GRAPHICS_PRESET_ORDER, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { PlotExitFact } from '../../services/plot-scene-source';
import {
    BLADE_MAX_HEIGHT, BLADE_SHADER_ANCHORS, BLADE_SINK, BLADE_TRIANGLES, bladeStrip, CampBladeGrass, campGroundMeshHeight, patchBladeShader,
    scatterCampBlades,
} from './camp-3d-blade-grass';
import { clearOfKeepOut } from './camp-3d-foliage';
import { campCoverKeepOut, campGrassShown, grassGround } from './camp-3d-grass';
import { buildCampGround } from './camp-3d-ground';
import { foliageUniforms } from './camp-3d-materials';
import { campWorld } from './camp-world';

/**
 * The blade lawn (owner 2026-11-23): single thin blades, one instanced
 * draw, seeded by the camp, on grass ground only, clear of the keep-outs,
 * drawn from Medium up and never at Low or on the software row, under the
 * old lawn's triangles, and still under Reduce Motion.
 */

const EXIT: PlotExitFact = { dir: 'left', trigger: { x: 84, y: 200, w: 16, h: 40 }, path: { x: 60, y: 200, w: 24, h: 40 } };
const WARES = { x: 150, y: 230 };
const facts = { yard: { id: EXTERIOR_ID, w: 6, h: 6, placed: [] }, yardOrigin: FLAT_YARD_ORIGIN };
const world = campWorld(campTestField(), facts);
const keepOut = campCoverKeepOut({ exits: [EXIT], wares: WARES }, world);
const SHARE = 0.1;
const MAX = Math.round(CAMP_3D.blades.count * SHARE);
/** The tufts' lawn before the blades (until 2026-11-22): 18,000 tufts of one 96-triangle shape, a preset's density of them. */
const OLD_LAWN = { tufts: 18000, triangles: 96 };

const field = scatterCampBlades(world, 'forest', MAX, keepOut);
const meshAt = campGroundMeshHeight(world, { x0: -60, z0: -60, x1: 80, z1: 80 });
const rootOf = (i: number) => ({ x: field.root[i * 4], y: field.root[i * 4 + 1], z: field.root[i * 4 + 2] });
const heightOf = (i: number) => (field.shape[i * 4 + 1] / 255) * BLADE_MAX_HEIGHT;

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
});

describe('the blade lawn\'s budget', () => {
    it('draws no more triangles at Ultra than the old lawn\'s budget', () => {
        expect(CAMP_3D.blades.count * BLADE_TRIANGLES).toBeLessThanOrEqual(CAMP_3D.grass.triangleBudget);
    });

    it('draws no more triangles at each preset than the old lawn did there, and tens of thousands of blades on High', () => {
        for (const preset of GRAPHICS_PRESET_ORDER) {
            const { foliageDensity } = graphicsPreset(preset);
            const shown = campGrassShown({ foliageDensity });
            const blades = shown ? Math.floor(CAMP_3D.blades.count * foliageDensity) : 0;
            const old = shown ? Math.floor(OLD_LAWN.tufts * foliageDensity) * OLD_LAWN.triangles : 0;
            expect(blades * BLADE_TRIANGLES, preset).toBeLessThanOrEqual(old);
        }
        expect(Math.floor(CAMP_3D.blades.count * graphicsPreset('high').foliageDensity)).toBeGreaterThan(100_000);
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
        let inCamp = 0;
        let outside = 0;
        for (let i = 0; i < field.count; i++) {
            const { x, y, z } = rootOf(i);
            if (world.campDistance(x, z) === 0) inCamp++;
            else outside++;
            expect(grassGround(world, x, z), `${x},${z}`).toBe(true);
            expect(clearOfKeepOut(keepOut, x, z), `${x},${z}`).toBe(true);
            expect(Math.hypot(x - world.centre.x, z - world.centre.z)).toBeLessThanOrEqual(reach + 1e-6);
            // Just under the drawn ground.
            expect(y + BLADE_SINK).toBeCloseTo(meshAt(x, z), 5);
        }
        // The walked camp and the hills round it both get a lawn.
        expect([inCamp, outside].every(n => n > 0)).toBe(true);
        // The stall's ground grows blades until it is kept out.
        const stall = keepOut[keepOut.length - 1];
        const open = scatterCampBlades(world, 'forest', MAX);
        const inStall = Array.from({ length: open.count }, (_, i) => [open.root[i * 4], open.root[i * 4 + 2]])
            .some(([x, z]) => x >= stall.x0 && x <= stall.x1 && z >= stall.z0 && z <= stall.z1);
        expect(inStall).toBe(true);
    });

    it('thins into a keep-out\'s edge: blades by one are shorter than in the open', () => {
        const near: number[] = [];
        const open: number[] = [];
        const pad = CAMP_3D.blades.edge;
        const grown = (r: (typeof keepOut)[number], x: number, z: number) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
        for (let i = 0; i < field.count; i++) {
            const { x, z } = rootOf(i);
            if (keepOut.some(r => grown(r, x, z))) near.push(heightOf(i));
            else if (world.dirtWeight(x, z) < 0.01) open.push(heightOf(i));
        }
        const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
        expect(near.length).toBeGreaterThan(20);
        expect(mean(near)).toBeLessThan(mean(open) * 0.85);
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

    it('takes the ground\'s colour under each blade, and a blade colour close to it', () => {
        const c = new THREE.Color();
        for (let i = 0; i < field.count; i += 97) {
            const { x, z } = rootOf(i);
            world.groundColour(x, z, 0, c);
            // Bytes of the square root, as the shader squares them back.
            const g = [field.ground[i * 4], field.ground[i * 4 + 1], field.ground[i * 4 + 2]].map(v => (v / 255) ** 2);
            expect(Math.abs(g[1] - c.g), `${x},${z}`).toBeLessThan(0.04);
            const b = [field.colour[i * 4], field.colour[i * 4 + 1], field.colour[i * 4 + 2]].map(v => (v / 255) ** 2);
            expect(Math.abs(b[1] / g[1] - 1)).toBeLessThanOrEqual(CAMP_3D.blades.jitter.light / 2 + 0.02);
        }
    });
});

describe('a camp\'s own blades (`CampBladeLook`)', () => {
    const plain = scatterCampBlades(world, 'forest', 2000, keepOut);

    it('leans a tinted camp\'s blades to its tint, and keeps their roots the ground\'s', () => {
        const tint = { colour: 0xd8c27a, amount: 0.35 };
        const straw = scatterCampBlades(world, 'forest', 2000, keepOut, undefined, { tint });
        // The same blades, where they stood and as tall.
        expect(straw.root).toEqual(plain.root);
        expect(straw.shape).toEqual(plain.shape);
        expect(straw.ground).toEqual(plain.ground);
        // Each blade's own color `amount` of the way from the ground's to the straw, under the same jitter
        // (the tint draws nothing from the stream): straw = lerp(ground, tint, amount) × (plain / ground).
        const to = new THREE.Color(tint.colour);
        const lin = (bytes: Uint8Array, i: number, c: number) => (bytes[i * 4 + c] / 255) ** 2;
        for (let i = 0; i < straw.count; i += 13) {
            for (const [c, target] of [[0, to.r], [1, to.g], [2, to.b]] as const) {
                const ground = lin(plain.ground, i, c);
                const expected = (ground + (target - ground) * tint.amount) * (lin(plain.colour, i, c) / ground);
                expect(lin(straw.colour, i, c), `blade ${i} channel ${c}`).toBeCloseTo(expected, 1);
            }
        }
    });

    it('scatters the Forest\'s blades with no look at all, byte for byte', () => {
        expect(scatterCampBlades(world, 'forest', 2000, keepOut, undefined, {}).colour).toEqual(plain.colour);
    });

    it('grows a camp\'s height in its material: one uniform, the same program for every camp', () => {
        const tall = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: 0.01, keepOut, look: { height: 1.12 } });
        const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
        tall.mesh.material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
        expect(shader.uniforms['uBladeHeight'].value).toBe(1.12);
        expect(shader.vertexShader).toContain('* uBladeHeight * (1.0 - vBladeFade)');
        const forest = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: 0.01, keepOut });
        expect(forest.mesh.material.customProgramCacheKey()).toBe(tall.mesh.material.customProgramCacheKey());
        const plainShader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
        forest.mesh.material.onBeforeCompile(plainShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
        expect(plainShader.uniforms['uBladeHeight'].value).toBe(1);
        tall.dispose();
        forest.dispose();
    });
});

describe('CampBladeGrass', () => {
    it('is one opaque draw, casting nothing, receiving the sun\'s shadow', () => {
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: 0.02, keepOut });
        expect(grass.group.name).toBe('camp-3d-grass');
        expect(grass.group.children).toEqual([grass.mesh]);
        expect(grass.meshes).toEqual([grass.mesh]);
        expect(grass.mesh.name).toBe('camp-3d-grass:blades');
        expect(grass.mesh.geometry).toBeInstanceOf(THREE.InstancedBufferGeometry);
        // Without a normal attribute three flat-shades a Lambert mesh, and the blade's normal has no varying.
        expect(grass.mesh.geometry.getAttribute('normal')).toBeDefined();
        expect([grass.mesh.castShadow, grass.mesh.receiveShadow]).toEqual([false, true]);
        const material = grass.mesh.material;
        expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect([material.transparent, material.depthWrite, material.side, material.fog]).toEqual([false, true, THREE.DoubleSide, true]);
        grass.dispose();
    });

    it('draws a setting\'s share of the blades from Medium up, and none at Low or on the software row', () => {
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'forest', share: 0.02, keepOut });
        const max = Math.round(CAMP_3D.blades.count * 0.02);
        expect(grass.scatter.max).toBe(max);
        expect([grass.count, grass.mesh.visible]).toEqual([0, false]);
        for (const preset of GRAPHICS_PRESET_ORDER) {
            const settings = graphicsPreset(preset);
            grass.applyGraphics(settings);
            const expected = settings.foliageDensity >= CAMP_3D.grass.fromDensity ? Math.floor(max * settings.foliageDensity) : 0;
            expect(grass.count, preset).toBe(expected);
            expect(grass.mesh.geometry.instanceCount, preset).toBe(expected);
            expect(grass.mesh.visible, preset).toBe(expected > 0);
            expect(grass.triangles, preset).toBe(expected * BLADE_TRIANGLES);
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
        expect(low.scattered).toBe(0);
        // Medium, then Ultra: the first blades are Medium's, and the rest carry on from them.
        low.applyGraphics(graphicsPreset('medium'));
        const medium = low.scattered;
        expect(medium).toBe(Math.floor(low.scatter.max * graphicsPreset('medium').foliageDensity));
        const [aRoot] = ['aRoot'].map(name => low.mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute);
        const version = aRoot.version;
        low.applyGraphics(graphicsPreset('ultra'));
        expect(aRoot.version).toBeGreaterThan(version);
        expect(aRoot.updateRanges).toEqual([{ start: medium * 4, count: (low.scattered - medium) * 4 }]);
        const once = scatterCampBlades(world, 'forest', low.scatter.max, keepOut);
        expect(low.scatter.root.slice(0, low.scattered * 4)).toEqual(once.root.slice(0, low.scattered * 4));
        expect(low.scatter.colour.slice(0, low.scattered * 4)).toEqual(once.colour.slice(0, low.scattered * 4));
        low.dispose();
    });

    it('grows none for a camp with no grass', () => {
        const grass = new CampBladeGrass(world, foliageUniforms(), { seed: 'snow', share: 0 });
        grass.applyGraphics(graphicsPreset('ultra'));
        expect([grass.scatter.max, grass.scattered, grass.count, grass.mesh.visible]).toEqual([0, 0, 0, false]);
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
        // The clock moves nothing but the push and the gust it is made of.
        const uses = shader.vertexShader.split('\n').filter(line => line.includes('uTime') && !line.startsWith('uniform'));
        expect(uses).toHaveLength(2);
        expect(uses.every(line => line.startsWith('float bgGust') || line.startsWith('float bgPush = uWind * ('))).toBe(true);
        // …and the push only moves the blade through `bgPush`.
        expect(shader.vertexShader.match(/bgGust/g)).toHaveLength(3);
    });

    it('roots a blade in the ground\'s colour and fades a far one into it', () => {
        const { fragmentShader } = patched();
        expect(fragmentShader).toContain('bgC = mix(vBladeGround, bgC, smoothstep(0.0, 0.3, vBlade.y))');
        expect(fragmentShader).toContain('diffuseColor.rgb *= mix(bgC, vBladeGround, vBladeFade);');
    });
});
