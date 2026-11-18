import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { campBiome, type CampBiome, type CampBiomeTime } from '../../config/camp-biome.config';
import type { FoliageUniforms } from './camp-3d-materials';
import {
    asCampTimeBlend,
    campTimeBlend,
    CAMP_TIMES,
    nearestCampTime,
    type CampTimeBlend,
    type CampTimeOfDay,
} from './camp-time-of-day';

/**
 * The camp's light, sky and air (ticket #3338), the vertical slice's values
 * (`CAMP_3D.look`):
 *
 * - a hemisphere fill (blue-grey sky over warm ground: the COOL SHADOWS come
 *   from it, not from a post effect) and one directional light that follows
 *   the camera's pivot, carrying the shadow map when a setting has one: the
 *   sun by day, the moon by night (cool, high, its shadow softer);
 * - a gradient sky dome, `mix(horizon, zenith, h^0.55)` plus the sun's
 *   glow, whose horizon IS the fog colour, so the forest fades into it;
 * - linear fog that closes at the draw distance;
 * - the exposure the renderer's ACES tone mapping uses.
 *
 * All of it is a BLEND of the biome's three rows (`setTime`, a
 * `CampTimeBlend` from the town's clock): colours mixed in sRGB, numbers
 * linearly, the light's direction as a weighted, normalised sum. Every part
 * is a light or a uniform, so a blend never builds a program.
 */

/** A hex colour's sRGB components, 0..1. */
function srgb(hex: number): readonly [number, number, number] {
    return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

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
    /** The sun by day, the moon by night: the one directional light. */
    readonly sun = new THREE.DirectionalLight();
    readonly fog = new THREE.Fog(0xffffff, 1, 2);
    readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
    /** Toward the sun (or moon), unit length. */
    readonly sunDir = new THREE.Vector3(0, 1, 0);
    /** The sky's colour at the horizon (the fog's) and overhead, at this blend. */
    readonly horizon = new THREE.Color();
    readonly zenith = new THREE.Color();
    /** What multiplies the actors' unlit sprites. */
    readonly actorTint = new THREE.Color(0xffffff);
    /** The rim's colour, before its strength. */
    readonly rimColour = new THREE.Color();
    private readonly skyUniforms = {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3() },
        uGlow: { value: new THREE.Color() },
    };
    /** Each row's light direction, worked out once. */
    private readonly rowDirs: Readonly<Record<CampTimeOfDay, THREE.Vector3>>;
    private current: CampTimeBlend = campTimeBlend(CAMP_3D.look.defaultTime);
    private nearest: CampTimeOfDay = CAMP_3D.look.defaultTime;
    private exposureNow = 1;
    private readonly scratch = new THREE.Color();
    private rimStrengthNow = 0;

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
        const dir = (time: CampTimeOfDay) => sunDirection(look.times[time].elevationDeg, look.times[time].azimuthDeg);
        this.rowDirs = { day: dir('day'), golden: dir('golden'), night: dir('night') };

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

    /** The row with the most of the light now: what the baked billboards were lit by. */
    get time(): CampTimeOfDay {
        return this.nearest;
    }

    /** How much of each row the light is now. */
    get blend(): CampTimeBlend {
        return this.current;
    }

    /** The exposure ACES reads at this blend. */
    get exposure(): number {
        return this.exposureNow;
    }

    /** The rim's strength at this blend (`rimColour` times it is the rim). */
    get rimStrength(): number {
        return this.rimStrengthNow;
    }

    /** The night's share of the light, 0..1: the moon's. */
    get nightShare(): number {
        return this.current.night;
    }

    /** A row's name (wholly that row) or a blend of the three. */
    setTime(time: CampTimeOfDay | CampTimeBlend): void {
        const blend = asCampTimeBlend(time);
        this.current = blend;
        this.nearest = nearestCampTime(blend);
        const rows = this.look.times;
        const num = (key: keyof CampBiomeTime) => CAMP_TIMES.reduce((sum, t) => sum + rows[t][key] * blend[t], 0);
        const colour = (key: keyof CampBiomeTime, out: THREE.Color) => {
            let r = 0, g = 0, b = 0;
            for (const t of CAMP_TIMES) {
                const [cr, cg, cb] = srgb(rows[t][key]);
                r += cr * blend[t];
                g += cg * blend[t];
                b += cb * blend[t];
            }
            return out.setRGB(r, g, b, THREE.SRGBColorSpace);
        };
        this.sunDir.set(0, 0, 0);
        for (const t of CAMP_TIMES) this.sunDir.addScaledVector(this.rowDirs[t], blend[t]);
        if (this.sunDir.lengthSq() < 1e-8) this.sunDir.copy(this.rowDirs[this.nearest]);
        this.sunDir.normalize();
        colour('sun', this.sun.color);
        this.sun.intensity = num('sunIntensity');
        colour('hemiSky', this.hemi.color);
        colour('hemiGround', this.hemi.groundColor);
        this.hemi.intensity = num('hemiIntensity');
        colour('horizon', this.horizon);
        colour('zenith', this.zenith);
        this.fog.color.copy(this.horizon);
        const u = this.skyUniforms;
        u.uHorizon.value.copy(this.horizon);
        u.uZenith.value.copy(this.zenith);
        u.uGround.value.copy(this.horizon).multiplyScalar(sky.groundShade);
        u.uSunDir.value.copy(this.sunDir);
        colour('sunGlow', u.uGlow.value);
        this.exposureNow = num('exposure');
        colour('actorTint', this.actorTint);
        colour('rim', this.rimColour);
        this.rimStrengthNow = num('rimStrength');
        // The slice's rim strengths are relative to golden hour's.
        this.uniforms.uRim.value.copy(this.rimColour).multiplyScalar(this.rimStrengthNow / rows.golden.rimStrength);
        // The moon's shadow: softer and fainter, eased in with the night.
        const { shadow } = CAMP_3D.look;
        this.sun.shadow.radius = THREE.MathUtils.lerp(shadow.radius, shadow.moon.radius, blend.night);
        this.sun.shadow.intensity = THREE.MathUtils.lerp(shadow.intensity, shadow.moon.intensity, blend.night);
    }

    /**
     * The light a round tree takes on average, linear: half the hemisphere's
     * sky and ground and a quarter of the sun's (the mean of `max(n·l, 0)`
     * over a sphere). A baked billboard is shaded by this light now over
     * this light at its bake, so it keeps step with the blend between bakes.
     */
    meanLight(out = new THREE.Color()): THREE.Color {
        const { hemi, sun } = this;
        return out.copy(hemi.color).add(hemi.groundColor).multiplyScalar(0.5 * hemi.intensity)
            .add(this.scratch.copy(sun.color).multiplyScalar(0.25 * sun.intensity));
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
