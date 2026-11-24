import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { campBiome, type CampBiome, type CampBiomeTime } from '../../config/camp-biome.config';
import {
    blendRowColour,
    blendRowNumber,
    StageLightRig,
    stageFogRange,
    type StageLightRow,
} from '../../../../shared/lib/three/stage-look';
import type { FoliageUniforms } from './camp-3d-materials';
import {
    asCampTimeBlend,
    campTimeBlend,
    CAMP_TIMES,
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
 * linearly, the light's direction as a weighted, normalized sum. Every part
 * is a light or a uniform, so a blend never builds a program.
 *
 * The fill, the key, the fog, the exposure and the blend itself are the
 * shared stage rig (`shared/lib/three/stage-look.ts`, doc 79 §6), built
 * over the biome's rows by `campStageRows`. What stays here is the camp's
 * own: the sky dome, the foliage's rim, the actors' tint and the moon's
 * softer shadow.
 */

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
    return stageFogRange(drawDistance, fog);
}

/** A camp row as the stage rig reads it: the sun is the key, the hemisphere the fill, the horizon the fog. */
export function campStageRow(row: CampBiomeTime): StageLightRow {
    return {
        key: row.sun,
        keyIntensity: row.sunIntensity,
        keyFrom: sunDirection(row.elevationDeg, row.azimuthDeg),
        fillSky: row.hemiSky,
        fillGround: row.hemiGround,
        fillIntensity: row.hemiIntensity,
        exposure: row.exposure,
        fog: row.horizon,
    };
}

/** A biome's three rows (`CampBiome['look']['times']`, or `CAMP_3D.look.times`) for the stage rig. */
export function campStageRows(
    times: Readonly<Record<CampTimeOfDay, CampBiomeTime>>,
): Readonly<Record<CampTimeOfDay, StageLightRow>> {
    return { day: campStageRow(times.day), golden: campStageRow(times.golden), night: campStageRow(times.night) };
}

export class CampLook {
    /** The fill, the key, the fog and the exposure, blended over the biome's rows. */
    readonly rig: StageLightRig<CampTimeOfDay>;
    readonly hemi: THREE.HemisphereLight;
    /** The sun by day, the moon by night: the one directional light. */
    readonly sun: THREE.DirectionalLight;
    readonly fog: THREE.Fog;
    readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
    /** Toward the sun (or moon), unit length. */
    readonly sunDir: THREE.Vector3;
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
    private rimStrengthNow = 0;

    /** `look`: the camp's biome's light and fog (`camp-biome.config.ts`); absent, the Forest's. */
    constructor(
        scene: THREE.Scene,
        private readonly uniforms: FoliageUniforms,
        private readonly look: CampBiome['look'] = campBiome('forest').look,
    ) {
        const { shadow } = CAMP_3D.look;
        const initial = campTimeBlend(CAMP_3D.look.defaultTime);
        this.rig = new StageLightRig(scene, campStageRows(look.times), {
            order: CAMP_TIMES,
            initial,
            fog: look.fog,
            shadow: {
                radius: shadow.radius,
                intensity: shadow.intensity,
                bias: shadow.bias,
                normalBias: shadow.normalBias,
                box: { halfExtent: shadow.halfExtent, near: shadow.near, far: shadow.far },
            },
        });
        this.hemi = this.rig.fill;
        this.sun = this.rig.key;
        this.fog = this.rig.fog!;
        this.sunDir = this.rig.keyDir;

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

        scene.add(this.sky);
        this.setTime(initial);
    }

    /** The row with the most of the light now: what the baked billboards were lit by. */
    get time(): CampTimeOfDay {
        return this.rig.time;
    }

    /** How much of each row the light is now. */
    get blend(): CampTimeBlend {
        return this.rig.blend;
    }

    /** The exposure ACES reads at this blend. */
    get exposure(): number {
        return this.rig.exposure;
    }

    /** The rim's strength at this blend (`rimColour` times it is the rim). */
    get rimStrength(): number {
        return this.rimStrengthNow;
    }

    /** The night's share of the light, 0..1: the moon's. */
    get nightShare(): number {
        return this.rig.blend.night;
    }

    /** A row's name (wholly that row) or a blend of the three. */
    setTime(time: CampTimeOfDay | CampTimeBlend): void {
        const blend = asCampTimeBlend(time);
        this.rig.setBlend(blend);
        const rows = this.look.times;
        const num = (key: keyof CampBiomeTime) => blendRowNumber(CAMP_TIMES, rows, blend, row => row[key]);
        const colour = (key: keyof CampBiomeTime, out: THREE.Color) => blendRowColour(CAMP_TIMES, rows, blend, row => row[key], out);
        colour('horizon', this.horizon);
        colour('zenith', this.zenith);
        const u = this.skyUniforms;
        u.uHorizon.value.copy(this.horizon);
        u.uZenith.value.copy(this.zenith);
        u.uGround.value.copy(this.horizon).multiplyScalar(sky.groundShade);
        u.uSunDir.value.copy(this.sunDir);
        colour('sunGlow', u.uGlow.value);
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
        return this.rig.meanLight(out);
    }

    setDrawDistance(drawDistance: number): void {
        this.rig.setDrawDistance(drawDistance);
    }

    /** A shadow map of `size` px a side, or none at 0. Returns whether the map changed size. */
    setShadowMap(size: number): boolean {
        return this.rig.setShadowMap(size);
    }

    /** Keep the sun on the camera's pivot (its shadow box follows) and the dome round the lens. */
    follow(pivot: THREE.Vector3Like, camera: THREE.Camera): void {
        this.rig.follow(pivot, CAMP_3D.look.sunDistance);
        this.sky.position.copy(camera.position);
    }

    dispose(): void {
        this.rig.dispose();
        this.sky.geometry.dispose();
        this.sky.material.dispose();
    }
}
