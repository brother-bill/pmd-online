import { mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import type { CampBiomeSnowfall } from '../../config/camp-biome.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { stageGradeDefines, stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';

/**
 * Falling snow over a camp (doc 67 §14.5, the Snow's): ONE draw, a
 * `THREE.Points` of flakes in a box round the camera's pivot. Each flake's
 * spot is fixed in the world and wraps round the box as the pivot moves,
 * so walking never drags the snow along; the fall and a slow sway are the
 * vertex shader's, on one clock, so a frame costs one uniform write.
 *
 * - **Which settings draw it** (`snowfallShare`): none on the software row
 *   (its frame is spent on the forest, §9.2), the biome's `lowShare` of the
 *   flakes on Low, all of them from Medium up.
 * - **Reduced motion** holds the clock at 0: the flakes hang still.
 * - Unlit, in the biome's own colour, graded by the time of day in the tone
 *   curve as everything else is (`stage-grade.ts`, without ACES:
 *   `PMD_GRADE_NO_CURVE`, as it never took the curve on Low), faded near
 *   the lens and into the distance; no depth write, no shadow, kept out of
 *   the AO pass.
 */

// (GLSL notes, kept out of the shipped string:)
// Gone right at the lens, and thinning into the far haze.
const VERTEX = /* glsl */ `
uniform float uTime;
uniform vec3 uCentre;
uniform float uHalf;
uniform float uHeight;
uniform float uSpeed;
uniform float uSize;
uniform float uPxPerWorld;
attribute float aSeed;
varying float vFade;
void main() {
    float fall = uTime * uSpeed * (0.7 + 0.6 * aSeed);
    vec3 p = position;
    p.x += sin(uTime * 0.6 + aSeed * 20.0) * 0.35;
    p.z += cos(uTime * 0.45 + aSeed * 13.0) * 0.25;
    vec3 w;
    w.x = uCentre.x - uHalf + mod(p.x - (uCentre.x - uHalf), 2.0 * uHalf);
    w.z = uCentre.z - uHalf + mod(p.z - (uCentre.z - uHalf), 2.0 * uHalf);
    w.y = uCentre.y - 1.5 + mod(p.y - fall, uHeight);
    vec4 mv = viewMatrix * vec4(w, 1.0);
    float depth = max(-mv.z, 0.001);
    vFade = smoothstep(0.6, 2.0, depth) * (1.0 - smoothstep(uHalf * 0.8, uHalf * 1.6, depth));
    gl_PointSize = max(1.5, uSize * (0.6 + 0.8 * aSeed) * uPxPerWorld / depth);
    gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying float vFade;
void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    if (r > 0.5) discard;
    float a = (1.0 - smoothstep(0.2, 0.5, r)) * vFade;
    if (a < 0.02) discard;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
}
`;

/** The share of a biome's flakes a setting draws: none on the software row, `lowShare` on Low, all from Medium up. */
export function snowfallShare(config: Pick<CampBiomeSnowfall, 'lowShare'>, settings: Pick<GraphicsSettings, 'coverShare' | 'foliageDensity'>): number {
    if (settings.coverShare < 1) return 0;
    return settings.foliageDensity >= CAMP_3D.scenery.detailFromDensity ? 1 : config.lowShare;
}

export class CampSnowfall {
    readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

    constructor(private readonly config: CampBiomeSnowfall) {
        const rng = mulberry32(4242);
        const position = new Float32Array(config.count * 3);
        const seed = new Float32Array(config.count);
        for (let i = 0; i < config.count; i++) {
            position[i * 3] = rng() * config.half * 2;
            position[i * 3 + 1] = rng() * config.height;
            position[i * 3 + 2] = rng() * config.half * 2;
            seed[i] = rng();
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
        geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
        const material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0 },
                uCentre: { value: new THREE.Vector3() },
                uHalf: { value: config.half },
                uHeight: { value: config.height },
                uSpeed: { value: config.speed },
                uSize: { value: config.size },
                uPxPerWorld: { value: 500 },
                uColor: { value: new THREE.Color(config.colour) },
                ...stageGradeUniforms(),
            },
            defines: stageGradeDefines({ noCurve: true }),
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            transparent: true,
            depthWrite: false,
            fog: false,
        });
        this.points = new THREE.Points(geometry, material);
        this.points.name = 'camp-3d-snowfall';
        // Its flakes are placed in the shader round the pivot: never culled by the geometry's own bounds.
        this.points.frustumCulled = false;
        this.points.renderOrder = 4;
        this.points.castShadow = false;
        this.points.receiveShadow = false;
    }

    /** Flakes drawn now. */
    get count(): number {
        return this.points.visible ? this.points.geometry.drawRange.count : 0;
    }

    applyGraphics(settings: Pick<GraphicsSettings, 'coverShare' | 'foliageDensity'>): void {
        const n = Math.floor(this.config.count * snowfallShare(this.config, settings));
        this.points.geometry.setDrawRange(0, n);
        this.points.visible = n > 0;
    }

    /** The box's centre (the camera's pivot) and the fall's clock; reduced motion passes 0. */
    step(centre: THREE.Vector3, seconds: number): void {
        const u = this.points.material.uniforms;
        (u['uCentre'].value as THREE.Vector3).copy(centre);
        u['uTime'].value = seconds;
    }

    /** Device px a world unit spans one unit from the lens: the buffer's height over the lens's height there. */
    setViewport(bufferHeight: number, fovDeg: number): void {
        this.points.material.uniforms['uPxPerWorld'].value = bufferHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
    }

    dispose(): void {
        this.points.removeFromParent();
        this.points.geometry.dispose();
        this.points.material.dispose();
    }
}
