import * as THREE from 'three';

import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { campBiome, type CampBiome, type CampBiomeTime } from '../../shared/config/camp-biome.config';
import type { FoliageUniforms } from './camp-3d-materials';

/**
 * The camp's light, sky and air (ticket #3338), the vertical slice's values
 * (`CAMP_3D.look`):
 *
 * - a hemisphere fill (blue-grey sky over warm ground: the COOL SHADOWS come
 *   from it, not from a post effect) and one directional sun that follows
 *   the camera's pivot, carrying the shadow map when a setting has one;
 * - a gradient sky dome, `mix(horizon, zenith, h^0.55)` plus the sun's
 *   glow, whose horizon IS the fog colour, so the forest fades into it;
 * - linear fog that closes at the draw distance;
 * - the exposure the renderer's ACES tone mapping uses, per time of day.
 */

export type CampTimeOfDay = keyof typeof CAMP_3D.look.times;

export const CAMP_TIMES: readonly CampTimeOfDay[] = ['day', 'golden', 'night'];

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
    vDir = position;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = clip.xyww; // pinned to the far plane
}
`;

const { sky } = CAMP_3D.look;
const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uGlow;
varying vec3 vDir;
void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 c = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), ${sky.zenithPower.toFixed(3)}));
    c = mix(c, uGround, smoothstep(0.0, -0.2, h));
    float s = max(dot(d, uSunDir), 0.0);
    c += uGlow * (pow(s, ${sky.glow.softPower.toFixed(1)}) * ${sky.glow.soft.toFixed(3)} + pow(s, ${sky.glow.sharpPower.toFixed(1)}) * ${sky.glow.sharp.toFixed(3)});
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

/** A sun's direction (toward the sun) from its elevation and azimuth, turned to the camp's camera. */
export function sunDirection(elevationDeg: number, azimuthDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
    const el = THREE.MathUtils.degToRad(elevationDeg);
    const az = THREE.MathUtils.degToRad(azimuthDeg + CAMP_3D.look.sunAzimuthOffsetDeg);
    return out.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
}

/** The fog for a draw distance: from `min(nearCap, draw × nearOfDraw)` to `draw × farOfDraw`. */
export function fogRange(
    drawDistance: number,
    fog: CampBiome['look']['fog'] = CAMP_3D.look.fog,
): { readonly near: number; readonly far: number } {
    return { near: Math.min(fog.nearCap, drawDistance * fog.nearOfDraw), far: drawDistance * fog.farOfDraw };
}

export class CampLook {
    readonly hemi = new THREE.HemisphereLight();
    readonly sun = new THREE.DirectionalLight();
    readonly fog = new THREE.Fog(0xffffff, 1, 2);
    readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
    /** Toward the sun, unit length. */
    readonly sunDir = new THREE.Vector3(0, 1, 0);
    private readonly skyUniforms = {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3() },
        uGlow: { value: new THREE.Color() },
    };
    private current: CampTimeOfDay = CAMP_3D.look.defaultTime;

    /** `look`: the camp's biome's light and fog (`camp-biome.config.ts`); absent, the Forest's. */
    constructor(
        scene: THREE.Scene,
        private readonly uniforms: FoliageUniforms,
        private readonly look: CampBiome['look'] = campBiome('forest').look,
    ) {
        const { shadow } = CAMP_3D.look;
        this.sun.castShadow = false;
        const camera = this.sun.shadow.camera;
        camera.left = -shadow.halfExtent;
        camera.right = shadow.halfExtent;
        camera.top = shadow.halfExtent;
        camera.bottom = -shadow.halfExtent;
        camera.near = shadow.near;
        camera.far = shadow.far;
        camera.updateProjectionMatrix();
        this.sun.shadow.bias = shadow.bias;
        this.sun.shadow.normalBias = shadow.normalBias;
        this.sun.shadow.radius = shadow.radius;
        this.sun.shadow.intensity = shadow.intensity;

        this.sky = new THREE.Mesh(
            new THREE.SphereGeometry(sky.radius, 32, 16),
            new THREE.ShaderMaterial({
                uniforms: this.skyUniforms,
                vertexShader: SKY_VERTEX,
                fragmentShader: SKY_FRAGMENT,
                side: THREE.BackSide,
                depthWrite: false,
                fog: false,
            }),
        );
        this.sky.name = 'camp-3d-sky';
        this.sky.renderOrder = -10;
        this.sky.frustumCulled = false;

        scene.fog = this.fog;
        scene.add(this.hemi, this.sun, this.sun.target, this.sky);
        this.setTime(this.current);
    }

    get time(): CampTimeOfDay {
        return this.current;
    }

    /** This camp's light at the current time of day. */
    get row(): CampBiomeTime {
        return this.look.times[this.current];
    }

    /** The exposure ACES reads at this time of day. */
    get exposure(): number {
        return this.row.exposure;
    }

    get night(): boolean {
        return this.current === 'night';
    }

    setTime(time: CampTimeOfDay): void {
        this.current = time;
        const t = this.look.times[time];
        sunDirection(t.elevationDeg, t.azimuthDeg, this.sunDir);
        this.sun.color.set(t.sun);
        this.sun.intensity = t.sunIntensity;
        this.hemi.color.set(t.hemiSky);
        this.hemi.groundColor.set(t.hemiGround);
        this.hemi.intensity = t.hemiIntensity;
        this.fog.color.set(t.horizon);
        const u = this.skyUniforms;
        u.uHorizon.value.set(t.horizon);
        u.uZenith.value.set(t.zenith);
        u.uGround.value.set(t.horizon).multiplyScalar(sky.groundShade);
        u.uSunDir.value.copy(this.sunDir);
        u.uGlow.value.set(t.sunGlow);
        // The slice's rim strengths are relative to golden hour's.
        this.uniforms.uRim.value.set(t.rim).multiplyScalar(t.rimStrength / this.look.times.golden.rimStrength);
    }

    setDrawDistance(drawDistance: number): void {
        const { near, far } = fogRange(drawDistance, this.look.fog);
        this.fog.near = near;
        this.fog.far = far;
    }

    /** A shadow map of `size` px a side, or none at 0. Returns whether the map changed size. */
    setShadowMap(size: number): boolean {
        this.sun.castShadow = size > 0;
        if (size <= 0 || this.sun.shadow.mapSize.x === size) return false;
        this.sun.shadow.mapSize.set(size, size);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
        return true;
    }

    /** Keep the sun on the camera's pivot (its shadow box follows) and the dome round the lens. */
    follow(pivot: THREE.Vector3Like, camera: THREE.Camera): void {
        this.sun.target.position.set(pivot.x, pivot.y, pivot.z);
        this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, CAMP_3D.look.sunDistance);
        this.sun.target.updateMatrixWorld();
        this.sky.position.copy(camera.position);
    }

    dispose(): void {
        this.sun.shadow.map?.dispose();
        this.sun.shadow.dispose();
        this.sky.geometry.dispose();
        this.sky.material.dispose();
    }
}
