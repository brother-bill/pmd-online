import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HIDDEN_FROM_AO } from './hidden-from-ao';
import { StageAoPass, type StageAoNumbers } from './stage-ao';

/**
 * The stage sets' AO (round 8): worked out for one pixel in four, laid over
 * the picture along the full-size depth. No GPU here: what it draws, into
 * what, and what it leaves as it found it.
 */
const NUMBERS: StageAoNumbers = { radius: 0.3, distanceExponent: 1.25, thickness: 0.5, scale: 1, samples: 12, blend: 0.6 };

function setUp(hidden: () => readonly THREE.Object3D[] = () => []) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const pass = new StageAoPass(scene, camera, NUMBERS, hidden);
    let bound: THREE.WebGLRenderTarget | null = null;
    const draws: { root: THREE.Object3D; target: THREE.WebGLRenderTarget | null; override: THREE.Material | null; seen: boolean[] }[] = [];
    const watched: THREE.Object3D[] = [];
    const clear = new THREE.Color(0x123456);
    const renderer = {
        autoClear: true,
        getClearColor: (out: THREE.Color) => out.copy(clear),
        getClearAlpha: () => 0.5,
        setClearColor: vi.fn((color: THREE.ColorRepresentation) => clear.set(color)),
        clear: vi.fn(),
        setRenderTarget: (target: THREE.WebGLRenderTarget | null) => { bound = target; },
        render: vi.fn((root: THREE.Object3D) => {
            draws.push({ root, target: bound, override: (root as THREE.Scene).overrideMaterial ?? null, seen: watched.map(object => object.visible) });
        }),
    };
    const write = new THREE.WebGLRenderTarget(1, 1);
    const read = new THREE.WebGLRenderTarget(1, 1);
    const render = () => pass.render(renderer as unknown as THREE.WebGLRenderer, write, read);
    return { scene, pass, draws, watched, clear, renderer, write, read, render };
}

describe('StageAoPass', () => {
    it('draws the normals at full size, the AO and its denoise at half, and the picture once', () => {
        const { scene, pass, draws, render, write, read } = setUp();
        pass.setSize(1281, 720);
        render();
        expect(draws.map(draw => draw.root === scene)).toEqual([true, false, false, false]);
        expect(draws.map(draw => [draw.target?.width, draw.target?.height]).slice(0, 3)).toEqual([[1281, 720], [641, 360], [641, 360]]);
        expect(draws[3].target).toBe(write);
        expect(pass.apply.uniforms['tDiffuse'].value).toBe(read.texture);
        expect(pass.apply.uniforms['uBlend'].value).toBe(NUMBERS.blend);
        expect(pass.occlusion.defines).toEqual({ DIRECTIONS: 3, STEPS: 4, EXPONENT: '1.2500' });
        pass.dispose();
    });

    it('hides points, lines and what the view names from the normals only, and leaves what was hidden hidden', () => {
        const card = new THREE.Mesh();
        const off = new THREE.Mesh();
        off.visible = false;
        const { scene, pass, draws, watched, render } = setUp(() => [card, off]);
        const box = new THREE.Mesh();
        const snow = new THREE.Points();
        const line = new THREE.Line();
        scene.add(card, off, box, snow, line);
        watched.push(card, off, box, snow, line);
        render();
        expect(draws[0].seen).toEqual([false, false, true, false, false]);
        expect(watched.map(object => object.visible)).toEqual([true, false, true, true, true]);
        pass.dispose();
    });

    it('hides what says so for itself, and all it holds', () => {
        const { scene, pass, draws, watched, render } = setUp();
        const banner = new THREE.Group();
        banner.userData[HIDDEN_FROM_AO] = true;
        const box = new THREE.Mesh();
        scene.add(banner, box);
        watched.push(banner, box);
        render();
        expect(draws[0].seen).toEqual([false, true]);
        expect(banner.visible).toBe(true);
        pass.dispose();
    });

    it('puts the renderer and the scene back as they were, a throwing draw included', () => {
        const { scene, pass, clear, renderer, draws, render } = setUp();
        const mesh = new THREE.Points();
        scene.add(mesh);
        render();
        expect(draws[0].override).toBeInstanceOf(THREE.MeshNormalMaterial);
        expect(draws[1].override).toBeNull();
        expect([scene.overrideMaterial, clear.getHex(), renderer.autoClear, mesh.visible]).toEqual([null, 0x123456, true, true]);
        renderer.render.mockImplementationOnce(() => { throw new Error('lost'); });
        expect(render).toThrow('lost');
        expect([scene.overrideMaterial, clear.getHex(), mesh.visible]).toEqual([null, 0x123456, true]);
        pass.dispose();
    });
});
