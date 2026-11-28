import * as THREE from 'three';
import { mulberry32 } from '@singularity/pmd-contracts';
import { FISHING_3D } from '../config/fishing-3d.config';
import { LANTERN_PALETTE as LANTERN, lanternFlicker } from '../../story/lib/lantern-flame';

/**
 * The Lantern Festival's lanterns in the sky over the lake (owner, R14
 * point 30: "seeing the lanterns in the sky while fishing would be a very
 * nice detail to add too"). Shown while a festival's afterglow lasts
 * (`festival-afterglow.ts`): the view asks, and turns them on with
 * `LakesideScene.setSkyLanterns`.
 *
 * Paper wish lanterns rising slowly out over the water and from behind the
 * far bank, swaying on the wind, each candle flickering on the same beat as
 * the pond's (`lanternFlicker`), and each with a soft glow round it. They
 * read on the lake's own sky: by day a warm paper and a faint glow, at
 * night bright points of light (the lake's day/night blend, `night`). Fog
 * does not take them; they are lights. Under reduced motion they hang
 * still where they were seeded, unflickering.
 *
 * Two draw calls for all of them: one `Points` for the paper and one for
 * the glow (additive), on one small shader that takes a size and a colour
 * with alpha per lantern. The paper is painted texel by texel at load, as
 * the lake's other art is (`lakeside-textures.ts`); the PixelLab sky
 * lantern in `LANTERN_ART_BRIEF` replaces it once it is made.
 */

const S = FISHING_3D.skyLanterns;

/** One lantern this frame: where, its candle (0..1), and how far faded in (0..1). */
export interface SkyLanternPose {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly flame: number;
    readonly fade: number;
}

/** What each lantern is seeded with: its bearing and distance, where in its rise it starts, and its own pace. */
interface SkyLanternSeed {
    readonly bearing: number;
    readonly distance: number;
    readonly phase: number;
    readonly pace: number;
    readonly sway: number;
}

const SEEDS: readonly SkyLanternSeed[] = (() => {
    const rand = mulberry32(S.seed);
    return Array.from({ length: S.count }, () => ({
        bearing: (rand() * 2 - 1) * S.arc,
        distance: S.distance[0] + rand() * (S.distance[1] - S.distance[0]),
        phase: rand(),
        pace: 0.7 + rand() * 0.6,
        sway: rand() * Math.PI * 2,
    }));
})();

/**
 * Lantern `index` at `clockSec` on the lake's clock: its height runs from
 * `lowY` to `highY` and round again, fading in and out at each end. Pure,
 * so a spec reads it without a renderer. Reduced motion: still, where it
 * was seeded, and its candle steady.
 */
export function skyLanternPose(index: number, clockSec: number, reducedMotion: boolean): SkyLanternPose {
    const seed = SEEDS[((index % S.count) + S.count) % S.count];
    const span = S.highY - S.lowY;
    const t = reducedMotion ? 0 : Math.max(0, clockSec);
    const risen = (seed.phase * span + t * S.riseSpeed * seed.pace) % span;
    const y = S.lowY + risen;
    const fade = Math.max(0, Math.min(1, risen / S.fadeBand, (span - risen) / S.fadeBand));
    const sway = reducedMotion ? 0 : S.swayAmp * Math.sin((t / S.swaySec) * Math.PI * 2 + seed.sway);
    const [cx, , cz] = FISHING_3D.leaderAnchor;
    // Round the leader, out over the lake (-z), as the far bank is.
    const x = cx + Math.sin(seed.bearing) * seed.distance + sway * Math.cos(seed.bearing);
    const z = cz - Math.cos(seed.bearing) * seed.distance + sway * Math.sin(seed.bearing);
    return { x, y, z, flame: reducedMotion ? 0.5 : lanternFlicker(t * 1000, index + 1), fade };
}

/** A 0xRRGGBB colour as three 0..1 channels (display values: the lake encodes nothing). */
function rgb(hex: number): [number, number, number] {
    return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

/**
 * The paper wish lantern, 8x12 texels, from `LANTERN`'s palette: a dark
 * cap, the paper widening upwards and lit from the flame below (brightest
 * at the bottom), and the open base with the flame in it. Row 0 is the
 * BOTTOM (`gl_PointCoord` is flipped in the shader to match).
 */
export function paintSkyLantern(): THREE.DataTexture {
    const w = 8;
    const h = 12;
    const data = new Uint8Array(w * h * 4);
    const set = (x: number, y: number, hex: number): void => {
        const i = (y * w + x) * 4;
        const [r, g, b] = rgb(hex);
        data[i] = Math.round(r * 255);
        data[i + 1] = Math.round(g * 255);
        data[i + 2] = Math.round(b * 255);
        data[i + 3] = 255;
    };
    // The base: the frame, and the flame in it.
    set(2, 0, LANTERN.ink);
    set(5, 0, LANTERN.ink);
    set(3, 0, 0xfff6c8);
    set(4, 0, 0xfff6c8);
    // The paper, two texels wider each side at the top than at the base.
    for (let y = 1; y <= 10; y++) {
        const half = Math.round(2 + ((y - 1) * 2) / 9);
        const lit = y <= 3 ? LANTERN.glow : y <= 7 ? LANTERN.color : 0xe89a4a;
        for (let x = 4 - half; x < 4 + half; x++) set(x, y, x === 4 - half || x === 3 + half ? 0xc8763a : lit);
    }
    // The cap.
    for (let x = 1; x <= 6; x++) set(x, 11, 0xa8602c);
    const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
}

/** The glow's falloff, white, linear: each lantern tints it its light. */
export function paintSkyGlow(size = 32): THREE.DataTexture {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const d = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1);
            const i = (y * size + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = 255;
            data[i + 3] = Math.round(Math.max(0, 1 - d) ** 2 * 255);
        }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
}

const POINT_VERTEX = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
uniform float uPxPerUnit;
varying vec4 vColor;
void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPxPerUnit / max(-mv.z, 0.001);
    gl_Position = projectionMatrix * mv;
}
`;

const POINT_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform float uCutout;
varying vec4 vColor;
void main() {
    vec4 texel = texture2D(uMap, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y));
    if (texel.a < uCutout) discard;
    gl_FragColor = vec4(texel.rgb * vColor.rgb, texel.a * vColor.a);
}
`;

/** One `Points` layer: the paper or the glow. */
class SkyLanternLayer {
    readonly points: THREE.Points;
    readonly positions: Float32Array;
    readonly colors: Float32Array;
    readonly material: THREE.ShaderMaterial;

    constructor(map: THREE.Texture, size: number, opts: { additive: boolean; cutout: number }) {
        const geometry = new THREE.BufferGeometry();
        this.positions = new Float32Array(S.count * 3);
        this.colors = new Float32Array(S.count * 4);
        geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
        geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage));
        geometry.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(S.count).fill(size), 1));
        this.material = new THREE.ShaderMaterial({
            uniforms: { uMap: { value: map }, uPxPerUnit: { value: 1 }, uCutout: { value: opts.cutout } },
            vertexShader: POINT_VERTEX,
            fragmentShader: POINT_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        });
        this.points = new THREE.Points(geometry, this.material);
        // Rising lanterns move every frame; the bounds would be stale.
        this.points.frustumCulled = false;
    }

    commit(pxPerUnit: number): void {
        this.material.uniforms['uPxPerUnit'].value = pxPerUnit;
        const geometry = this.points.geometry;
        geometry.getAttribute('position').needsUpdate = true;
        geometry.getAttribute('aColor').needsUpdate = true;
    }

    dispose(): void {
        this.points.geometry.dispose();
        this.material.dispose();
    }
}

export class LakesideSkyLanterns {
    readonly group = new THREE.Group();
    private readonly paperMap = paintSkyLantern();
    private readonly glowMap = paintSkyGlow();
    private readonly glow = new SkyLanternLayer(this.glowMap, S.glowSize, { additive: true, cutout: 0.002 });
    private readonly paper = new SkyLanternLayer(this.paperMap, S.paperSize, { additive: false, cutout: 0.5 });
    private readonly glowColor = rgb(LANTERN.glow);

    constructor() {
        this.group.name = 'sky-lanterns';
        // The glow under the paper, both after the sky dome (renderOrder -1).
        this.glow.points.renderOrder = 1;
        this.paper.points.renderOrder = 2;
        this.group.add(this.glow.points, this.paper.points);
    }

    /** How many lanterns are up (a probe's and a spec's read). */
    get count(): number {
        return S.count;
    }

    /**
     * One frame: every lantern's place, candle and fade, at the lake's
     * `night` blend (0 day, 1 night). `viewportHeightPx` and `fovDeg` turn
     * a world size into pixels at a distance, so a lantern is the size it
     * would be as a mesh.
     */
    update(clockSec: number, night: number, reducedMotion: boolean, viewportHeightPx: number, fovDeg: number): void {
        const glowLevel = S.dayGlow + (S.nightGlow - S.dayGlow) * night;
        const paperLevel = S.dayPaper + (S.nightPaper - S.dayPaper) * night;
        for (let i = 0; i < S.count; i++) {
            const pose = skyLanternPose(i, clockSec, reducedMotion);
            const flicker = 1 + S.flicker * (pose.flame - 0.5) * 2;
            for (const layer of [this.glow, this.paper]) {
                layer.positions[i * 3] = pose.x;
                layer.positions[i * 3 + 1] = pose.y;
                layer.positions[i * 3 + 2] = pose.z;
            }
            const g = glowLevel * flicker;
            this.glow.colors.set([this.glowColor[0] * g, this.glowColor[1] * g, this.glowColor[2] * g, pose.fade], i * 4);
            const p = paperLevel * (1 + (flicker - 1) * night * 0.5);
            this.paper.colors.set([p, p, p, pose.fade], i * 4);
        }
        const pxPerUnit = viewportHeightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
        this.glow.commit(pxPerUnit);
        this.paper.commit(pxPerUnit);
    }

    dispose(): void {
        this.group.removeFromParent();
        this.glow.dispose();
        this.paper.dispose();
        this.paperMap.dispose();
        this.glowMap.dispose();
    }
}
