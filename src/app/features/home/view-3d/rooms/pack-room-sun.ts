import * as THREE from 'three';

import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { RoomWindow } from './pack-room-light';

/**
 * What comes in at a home's windows (owner 2026-12-24: "the light doesn't
 * shine through the window"), as the first home's one window had it: the sun
 * by day, low and orange toward the evening, the moon at night. It falls on
 * the floor and on whatever stands in it (`RoomLightGrid.addSun`), a little
 * of the sky's own light comes round it (a bulb at the pane), and the beam
 * itself hangs in the air (`SunShafts`).
 */
const SUN = {
    day: { color: new THREE.Color(0xfff0d2), patch: 0.7, sky: 0.25, shaft: 0.11 },
    dusk: { color: new THREE.Color(0xff9c5c), patch: 0.62, sky: 0.22, shaft: 0.14 },
    night: { color: new THREE.Color(0x9fb6ff), patch: 0.3, sky: 0.14, shaft: 0.08 },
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

/** How bright the beam is on its way from the pane to the floor. */
const FADE = [1, 0.45, 0.12, 0] as const;

/** Every window's beam as one mesh, bright at the pane and gone at the floor. */
export class SunShafts {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

    constructor(windows: readonly RoomWindow[]) {
        const at: number[] = [];
        const bright: number[] = [];
        for (const window of windows) {
            const { x, y, z, axis, wide, high } = window;
            const toward = new THREE.Vector3(...window.toward);
            const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([side, up]) =>
                new THREE.Vector3(axis === 'x' ? x : x + side * wide, y + up * high, axis === 'x' ? z + side * wide : z));
            const rings = FADE.map((_, step) => corners.map(corner => corner.clone().addScaledVector(toward, -(corner.y / toward.y) * step / (FADE.length - 1))));
            for (let step = 1; step < rings.length; step++) {
                for (let i = 0; i < 4; i++) {
                    const j = (i + 1) % 4;
                    const [a, b, c, d] = [rings[step - 1][i], rings[step - 1][j], rings[step][j], rings[step][i]];
                    for (const [point, fade] of [[a, step - 1], [b, step - 1], [c, step], [a, step - 1], [c, step], [d, step]] as const) {
                        at.push(point.x, point.y, point.z);
                        bright.push(FADE[fade], FADE[fade], FADE[fade]);
                    }
                }
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(bright, 3));
        this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
            vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        }));
        this.mesh.name = 'pack-room-sun';
        this.mesh.visible = windows.length > 0;
    }

    show({ color, shaft }: SunNow): void {
        this.mesh.material.color.copy(color).multiplyScalar(shaft);
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
