import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
    acesFilmic,
    CARD_NORMAL_LIFT,
    cardLight,
    cardLightOf,
    cardNormal,
    cardPhase,
    collectLights,
    crispCardEdges,
    crispTexelPosition,
    distanceAttenuation,
    isCrispCard,
    isRoundCard,
    LAMBERT_DIRECT_LINE,
    liftCardNormals,
    luminance,
    roundCardShading,
    standingCard,
} from './card-lighting';

const close = (a: THREE.Color, b: THREE.Color, digits = 9) => {
    expect(a.r).toBeCloseTo(b.r, digits);
    expect(a.g).toBeCloseTo(b.g, digits);
    expect(a.b).toBeCloseTo(b.b, digits);
};

describe('cardNormal — the lean a billboard shares with a standing card', () => {
    it('is the lean `liftCardNormals` gives a card turned to the camera\'s view plane', () => {
        const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
        camera.position.set(0, 4, 8);
        camera.lookAt(0, 0, 0);
        const geometry = new THREE.PlaneGeometry(1, 1);
        liftCardNormals(geometry);
        const lean = new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('normal') as THREE.BufferAttribute, 0);
        const normal = cardNormal(camera);
        // The attribute is Float32.
        expect(normal.x).toBeCloseTo(lean.x, 6);
        expect(normal.y).toBeCloseTo(lean.y, 6);
        expect(normal.z).toBeCloseTo(lean.z, 6);
        // Turned with the camera's yaw, as `faceView` turns the card.
        camera.position.set(8, 4, 0);
        camera.lookAt(0, 0, 0);
        const turned = cardNormal(camera);
        expect(turned.x).toBeCloseTo(lean.z, 6);
        expect(turned.y).toBeCloseTo(lean.y, 6);
        expect(turned.z).toBeCloseTo(0, 12);
        expect(CARD_NORMAL_LIFT).toBe(0.6);
        // A camera straight overhead leaves the lean pointing up.
        camera.position.set(0, 9, 0);
        camera.up.set(0, 0, -1);
        camera.lookAt(0, 0, 0);
        expect(cardNormal(camera).toArray()).toEqual([0, 1, 0]);
    });
});

describe('cardPhase — a card takes a direct light as a round model does', () => {
    it('is the Lambert sphere\'s mean of max(n·l, 0) over the face the camera sees', () => {
        // The mean, by brute force over a fine icosphere, weighted by the area each face shows.
        const sphere = new THREE.IcosahedronGeometry(1, 12);
        const normals = sphere.getAttribute('normal') as THREE.BufferAttribute;
        const view = new THREE.Vector3(0, 0, 1);
        const n = new THREE.Vector3();
        for (const alpha of [0, Math.PI / 6, Math.PI / 3, Math.PI / 2, (2 * Math.PI) / 3, Math.PI]) {
            const light = new THREE.Vector3(Math.sin(alpha), 0, Math.cos(alpha));
            let sum = 0;
            let weight = 0;
            for (let i = 0; i < normals.count; i++) {
                n.fromBufferAttribute(normals, i);
                const w = n.dot(view);
                if (w <= 0) continue;
                sum += w * Math.max(0, n.dot(light));
                weight += w;
            }
            expect(cardPhase(Math.cos(alpha)), `alpha ${alpha}`).toBeCloseTo(sum / weight, 2);
        }
        expect(cardPhase(1)).toBeCloseTo(2 / 3, 12);
        expect(cardPhase(0)).toBeCloseTo(2 / (3 * Math.PI), 12);
        expect(cardPhase(-1)).toBeCloseTo(0, 12);
    });

    it('swaps the very line of three\'s Lambert program it replaces, so a three bump that moves it fails here', () => {
        expect(THREE.ShaderChunk.lights_lambert_pars_fragment).toContain(LAMBERT_DIRECT_LINE);
        expect(THREE.ShaderLib.lambert.fragmentShader).toContain('#include <lights_lambert_pars_fragment>');
        const material = roundCardShading(new THREE.MeshLambertMaterial());
        const shader = { fragmentShader: THREE.ShaderLib.lambert.fragmentShader, vertexShader: '', uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
        material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
        expect(shader.fragmentShader).not.toContain('#include <lights_lambert_pars_fragment>');
        expect(shader.fragmentShader).not.toContain(LAMBERT_DIRECT_LINE);
        expect(shader.fragmentShader).toContain('float dotNL = pmdCardPhase( dot( directLight.direction, geometryViewDir ) );');
        expect(shader.fragmentShader).toContain('#define RE_Direct\t\t\t\tRE_Direct_Lambert');
        expect(isRoundCard(material)).toBe(true);
        // A standing card is both, under one program key.
        const card = standingCard(new THREE.MeshLambertMaterial(), { coverage: true });
        expect([isRoundCard(card), isCrispCard(card), card.alphaToCoverage]).toEqual([true, true, true]);
        expect(card.customProgramCacheKey()).toMatch(/\|pmd-round-card\|pmd-crisp-card$/);
    });
});

describe('cardLight — three\'s Lambert, term for term, over π, a direct light by its phase', () => {
    const at = new THREE.Vector3(0, 0, 0);
    const up = new THREE.Vector3(0, 1, 0);
    /** Seen from straight overhead. */
    const view = new THREE.Vector3(0, 1, 0);

    it('adds an ambient light whole, and a hemisphere\'s ground-to-sky mix by the normal', () => {
        const ambient = new THREE.AmbientLight(0x808080, 2);
        const hemi = new THREE.HemisphereLight(0x0000ff, 0xff0000, 1.5);
        const light = cardLight([ambient, hemi], at, up, view, cardLightOf());
        const expected = ambient.color.clone().multiplyScalar(2).add(hemi.color.clone().multiplyScalar(1.5)).multiplyScalar(1 / Math.PI);
        close(light.unshadowed, expected);
        expect(light.shadowed.toArray()).toEqual([0, 0, 0]);
        // Side-on, half sky and half ground.
        const side = cardLight([hemi], at, new THREE.Vector3(1, 0, 0), view, cardLightOf());
        close(side.unshadowed, hemi.groundColor.clone().lerp(hemi.color, 0.5).multiplyScalar(1.5 / Math.PI));
    });

    it('takes a directional light by its phase to the camera, the first shadow caster\'s share apart', () => {
        const sun = new THREE.DirectionalLight(0xffffff, 3);
        sun.position.set(0, 1, 1);
        sun.castShadow = true;
        const fill = new THREE.DirectionalLight(0xffffff, 1);
        fill.position.set(0, 1, 0);
        fill.castShadow = true;
        const light = cardLight([sun, fill], at, up, view, cardLightOf());
        expect(light.shadowed.r).toBeCloseTo((3 * cardPhase(Math.SQRT1_2)) / Math.PI, 12);
        // A second caster is not the one shadow map three hands the billboard; lit from the camera, 2/3.
        expect(light.unshadowed.r).toBeCloseTo(2 / (3 * Math.PI), 12);
        // From straight behind the card, nothing.
        sun.position.set(0, -1, 0);
        expect(cardLight([sun], at, up, view, cardLightOf()).shadowed.r).toBeCloseTo(0, 12);
    });

    it('takes a point light by three\'s distance attenuation, and nothing from a hidden light', () => {
        const lamp = new THREE.PointLight(0xffcc88, 4, 7, 1.8);
        lamp.position.set(0, 2, 0);
        const light = cardLight([lamp], at, up, view, cardLightOf());
        close(light.unshadowed, lamp.color.clone().multiplyScalar((4 * cardPhase(1) * distanceAttenuation(2, 7, 1.8)) / Math.PI));
        expect(distanceAttenuation(7, 7, 1.8)).toBe(0);
        expect(distanceAttenuation(0.01, 0, 2)).toBe(100);
        lamp.visible = false;
        expect(luminance(cardLight([lamp], at, up, view, cardLightOf()).unshadowed)).toBe(0);
    });

    it('collects only the lights a scene draws with: a hidden subtree lights nothing', () => {
        const scene = new THREE.Scene();
        const shown = new THREE.AmbientLight();
        const pool = new THREE.Group();
        pool.add(new THREE.PointLight());
        pool.visible = false;
        scene.add(shown, pool, new THREE.Mesh());
        const out: THREE.Light[] = [new THREE.PointLight()];
        expect(collectLights(scene, out)).toEqual([shown]);
    });
});

describe('acesFilmic — the CPU twin of three\'s ACES', () => {
    it('maps black to black, rises monotonically to white, and reads exposure as a gain', () => {
        const at = (v: number, exposure = 1) => luminance(acesFilmic(new THREE.Color(v, v, v), exposure));
        expect(at(0)).toBeCloseTo(0, 3);
        let last = 0;
        for (let v = 0.05; v < 8; v *= 1.5) {
            const next = at(v);
            expect(next).toBeGreaterThan(last);
            last = next;
        }
        expect(at(64)).toBeGreaterThan(0.98);
        expect(at(0.3, 2)).toBeCloseTo(at(0.6, 1), 12);
    });
});

describe('crispTexelPosition — a turning card\'s picture without a crawling edge', () => {
    it('is a texel\'s own centre inside it, and blends only within half a pixel of a seam', () => {
        // Four screen pixels a texel: a quarter texel a pixel.
        expect(crispTexelPosition(3.3, 0.25)).toBe(3.5);
        expect(crispTexelPosition(3.7, 0.25)).toBe(3.5);
        expect(crispTexelPosition(4.0, 0.25)).toBe(4);
        expect(crispTexelPosition(3.95, 0.25)).toBeCloseTo(3.8, 12);
        // Continuous as the card turns: no jump anywhere along a sweep.
        let last = crispTexelPosition(2, 0.25);
        for (let t = 2; t <= 6; t += 0.001) {
            const next = crispTexelPosition(t, 0.25);
            expect(Math.abs(next - last)).toBeLessThanOrEqual(0.001 / 0.25 + 1e-9);
            last = next;
        }
        // Minified (a pixel wider than a texel) it is plain bilinear.
        expect(crispTexelPosition(3.3, 2)).toBeCloseTo(3.3, 12);
    });
});

describe('crispCardEdges — the sampler on a standing card\'s material', () => {
    const compile = (material: THREE.Material) => {
        const shader = { fragmentShader: '#include <common>\n#include <map_fragment>\n#include <opaque_fragment>', vertexShader: '', uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
        material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
        return shader.fragmentShader;
    };

    it('swaps three\'s map sampling for four alpha-weighted texel fetches, keeping a rim it already had', () => {
        const material = new THREE.MeshLambertMaterial({ alphaTest: 0.5 });
        material.onBeforeCompile = shader => {
            shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'RIM\n#include <opaque_fragment>');
        };
        material.customProgramCacheKey = () => 'camp-card-rim';
        crispCardEdges(material, { coverage: true });
        const fragment = compile(material);
        expect(fragment).not.toContain('#include <map_fragment>');
        expect(fragment.match(/texelFetch\(map/g)).toHaveLength(4);
        expect(fragment).toContain('fwidth(crispPx)');
        expect(fragment).toContain('#include <opaque_fragment>');
        expect(fragment).toContain('RIM');
        expect(material.customProgramCacheKey()).toBe('camp-card-rim|pmd-crisp-card');
        expect(material.alphaToCoverage).toBe(true);
        expect(isCrispCard(material)).toBe(true);
        // Twice is once.
        crispCardEdges(material);
        expect(compile(material).match(/texelFetch\(map/g)).toHaveLength(4);
    });

    it('leaves coverage off unless asked: the home has no multisampled target', () => {
        const material = crispCardEdges(new THREE.MeshLambertMaterial());
        expect(material.alphaToCoverage).toBe(false);
        expect(isCrispCard(new THREE.MeshLambertMaterial())).toBe(false);
    });
});
