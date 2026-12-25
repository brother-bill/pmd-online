import * as THREE from 'three';

import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { RoomWindow } from './pack-room-light';
import { MOST_SUNS, SUN_GLSL, type SunUniforms } from './pack-room-sun-map';

/**
 * What comes in at a home's windows (owner 2026-12-24: "the light doesn't
 * shine through the window"), as the first home's one window had it: the sun
 * by day, low and orange toward the evening, the moon at night. It falls on
 * whatever is behind the glass (`SunMap`), a little of the sky's own light
 * comes round it (a bulb at the pane), and the beam itself hangs in the air
 * (`SunShafts`).
 */
const SUN = {
    day: { color: new THREE.Color(0xfff0d2), patch: 1.7, sky: 0.25, shaft: 0.3 },
    dusk: { color: new THREE.Color(0xff9c5c), patch: 1.5, sky: 0.22, shaft: 0.34 },
    night: { color: new THREE.Color(0x9fb6ff), patch: 0.6, sky: 0.14, shaft: 0.16 },
} as const;

/** The windows' light at an hour. */
export interface SunNow {
    readonly color: THREE.Color;
    readonly patch: number;
    readonly sky: number;
    readonly shaft: number;
}

export function sunAt({ nightStrength, duskMix }: Pick<LightingFrame, 'nightStrength' | 'duskMix'>): SunNow {
    const mix = (what: 'patch' | 'sky' | 'shaft'): number =>
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(SUN.day[what], SUN.dusk[what], duskMix), SUN.night[what], nightStrength);
    return {
        color: SUN.day.color.clone().lerp(SUN.dusk.color, duskMix).lerp(SUN.night.color, nightStrength),
        patch: mix('patch'), sky: mix('sky'), shaft: mix('shaft'),
    };
}

/** How many sheets a beam is laid in, one behind the other, and how it thins on its way to the floor. */
const SHEETS = 14;
const THINS = 1.4;

/**
 * Every window's beam as one mesh: thin sheets as wide as the pane, each lit
 * only where the sun gets that far (`SunMap`), so a beam has its window's
 * shape, its bars and the shadow of the curtain before it.
 */
export class SunShafts {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    private readonly color = new THREE.Color(0);

    constructor(windows: readonly RoomWindow[], uniforms: SunUniforms) {
        const at: number[] = [];
        const bright: number[] = [];
        for (const { x, y, z, axis, wide, high, toward: [tx, ty, tz] } of windows) {
            const long = (y + high) / ty;
            for (let sheet = 0; sheet < SHEETS; sheet++) {
                const share = (sheet + 0.5) / SHEETS;
                const [cx, cy, cz] = [x - tx * long * share, y - ty * long * share, z - tz * long * share];
                const corners = ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([side, up]) =>
                    [cx + (axis === 'x' ? 0 : side * wide), Math.max(0, cy + up * high), cz + (axis === 'x' ? side * wide : 0)] as const);
                for (const i of [0, 1, 2, 0, 2, 3]) {
                    at.push(...corners[i]);
                    bright.push((1 - share) ** THINS / SHEETS);
                }
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
        geometry.setAttribute('bright', new THREE.Float32BufferAttribute(bright, 1));
        this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
            uniforms: { ...uniforms, uShaft: { value: this.color } },
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
            vertexShader: `attribute float bright;
varying float vBright;
varying vec3 vAt;
void main() {
    vBright = bright;
    vec4 at = modelMatrix * vec4(position, 1.0);
    vAt = at.xyz;
    gl_Position = projectionMatrix * viewMatrix * at;
}`,
            fragmentShader: `uniform vec3 uShaft;
varying float vBright;
varying vec3 vAt;
${SUN_GLSL}
void main() {
    float lit = 0.0;
    for (int i = 0; i < ${MOST_SUNS}; i++) {
        if (i >= uSunCount) break;
        lit = max(lit, sunThrough(i, vAt, uSunSoft));
    }
    if (lit <= 0.0) discard;
    gl_FragColor = vec4(uShaft * vBright * lit, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
        }));
        this.mesh.name = 'pack-room-sun';
        this.mesh.visible = windows.length > 0;
    }

    show({ color, shaft }: SunNow): void {
        this.color.copy(color).multiplyScalar(shaft);
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
