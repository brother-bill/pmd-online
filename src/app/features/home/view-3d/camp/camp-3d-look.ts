import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { campAtmosphere, type CampAtmosphere, type CampHaze } from '../../config/camp-3d-atmosphere.config';
import { campBiome, type CampBiome, type CampBiomeTime } from '../../config/camp-biome.config';
import {
    blendRowColour,
    blendRowNumber,
    StageLightRig,
    stageFogRange,
    type StageLightRow,
    type StageRowNumberKey,
} from '../../../../shared/lib/three/stage-look';
import { stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';
import type { FoliageUniforms } from './camp-3d-materials';
import { CAMP_SKY_GLSL, type CampSkyUniforms } from './camp-3d-sky-glsl';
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
 *   glow (`camp-3d-sky-glsl.ts`, which the water reflects too), whose
 *   horizon band eases into the haze, the fog's colour, so the forest
 *   fades into the sky;
 * - linear fog that closes at the draw distance, in the haze's colour and
 *   at the haze's distances for the time of day
 *   (`camp-3d-atmosphere.config.ts`: warm amber at golden hour, cool blue
 *   at night), with the height mist's density for the post chain;
 * - the exposure the renderer's ACES tone mapping uses, and the time-of-day
 *   grade after it (`stage-grade.ts`: in the curve, so it reaches the sky,
 *   the water, the fire, the snow and the actors as it reaches the ground).
 *
 * All of it is a BLEND of the biome's three rows (`setTime`, a
 * `CampTimeBlend` from the town's clock): colours mixed in sRGB, numbers
 * linearly, the light's direction as a weighted, normalized sum. Every part
 * is a light or a uniform, so a blend never builds a program.
 *
 * The fill, the key, the fog, the exposure, the grade and the blend itself
 * are the shared stage rig (`shared/lib/three/stage-look.ts`, doc 79 §6),
 * built over the biome's rows by `campStageRows`. What stays here is the
 * camp's own: the sky dome, the foliage's rim and the moon's softer shadow.
 */

// (`clip.xyww`: pinned to the far plane.)
const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
    vDir = position;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = clip.xyww;
}
`;

const { sky } = CAMP_3D.look;
const SKY_FRAGMENT = /* glsl */ `
${CAMP_SKY_GLSL}
varying vec3 vDir;
void main() {
    gl_FragColor = vec4(campSky(normalize(vDir)), 1.0);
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

/**
 * A camp row as the stage rig reads it: the sun is the key, the hemisphere
 * the fill, the fog the time's haze (`air`), or the horizon without one, and
 * the grade the row's own.
 */
export function campStageRow(row: CampBiomeTime, air?: CampHaze): StageLightRow {
    return {
        key: row.sun,
        keyIntensity: row.sunIntensity,
        keyFrom: sunDirection(row.elevationDeg, row.azimuthDeg),
        fillSky: row.hemiSky,
        fillGround: row.hemiGround,
        fillIntensity: row.hemiIntensity,
        exposure: row.exposure,
        fog: air ? air.haze : row.horizon,
        grade: row.grade,
    };
}

/** A biome's three rows (`CampBiome['look']['times']`, or `CAMP_3D.look.times`) for the stage rig. */
export function campStageRows(
    times: Readonly<Record<CampTimeOfDay, CampBiomeTime>>,
    air?: CampAtmosphere,
): Readonly<Record<CampTimeOfDay, StageLightRow>> {
    return Object.fromEntries(CAMP_TIMES.map(t => [t, campStageRow(times[t], air?.[t])])) as Record<CampTimeOfDay, StageLightRow>;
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
    /** The sky's colour at the horizon and overhead, at this blend. */
    readonly horizon = new THREE.Color();
    readonly zenith = new THREE.Color();
    /** The haze: the fog's own colour (one object), the sky's horizon band and the mist's colour. */
    readonly haze: THREE.Color;
    /** The rim's colour, before its strength. */
    readonly rimColour = new THREE.Color();
    /**
     * The dome's uniforms (`camp-3d-sky-glsl.ts`) hold the look's own colours
     * and direction, so a blend writes each once; the water reflects them.
     */
    readonly skyUniforms: CampSkyUniforms;
    /** The height mist's density at its floor at this blend, per world unit (the post chain's, Medium and up). */
    mistDensity = 0;
    private rimStrengthNow = 0;
    private drawDistance = 0;
    private readonly air: CampAtmosphere;

    /**
     * `look`: the camp's biome's light and fog (`camp-biome.config.ts`);
     * `terrain`: whose haze by time of day it breathes
     * (`camp-3d-atmosphere.config.ts`). Absent, the Forest's.
     */
    constructor(
        scene: THREE.Scene,
        private readonly uniforms: FoliageUniforms,
        private readonly look: CampBiome['look'] = campBiome('forest').look,
        terrain = 'forest',
    ) {
        const air = (this.air = look.air ?? campAtmosphere(terrain));
        const initial = campTimeBlend(CAMP_3D.look.defaultTime);
        this.rig = new StageLightRig(scene, campStageRows(look.times, air), {
            order: CAMP_TIMES,
            initial,
            fog: look.fog,
            shadow: CAMP_3D.look.shadow,
        });
        this.hemi = this.rig.fill;
        this.sun = this.rig.key;
        this.fog = this.rig.fog!;
        this.sunDir = this.rig.keyDir;
        this.haze = this.fog.color;
        this.skyUniforms = {
            uZenith: { value: this.zenith },
            uHorizon: { value: this.horizon },
            uGround: { value: new THREE.Color() },
            uSunDir: { value: this.sunDir },
            uGlow: { value: new THREE.Color() },
            uHaze: { value: this.haze },
            uHazeBand: { value: 0 },
        };

        this.sky = new THREE.Mesh(
            new THREE.SphereGeometry(sky.radius, 32, 16),
            new THREE.ShaderMaterial({
                uniforms: { ...this.skyUniforms, ...stageGradeUniforms() },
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
        const colour = (key: StageRowNumberKey<CampBiomeTime>, out: THREE.Color) => blendRowColour(CAMP_TIMES, rows, blend, key, out);
        const air = (key: keyof CampHaze) => blendRowNumber(CAMP_TIMES, this.air, blend, key);
        // The haze IS the fog's colour, which the rig has just mixed from the same blend.
        colour('horizon', this.horizon);
        colour('zenith', this.zenith);
        const u = this.skyUniforms;
        u.uGround.value.copy(this.haze).multiplyScalar(sky.groundShade);
        u.uHazeBand.value = air('band');
        this.mistDensity = air('mist');
        // The biome's fog for the draw distance, drawn in to the haze's `near` and `far` (none until a draw distance is set).
        if (this.drawDistance) {
            const { near, far } = stageFogRange(this.drawDistance, this.look.fog);
            this.fog.near = near * air('near');
            this.fog.far = far * air('far');
        }
        colour('sunGlow', u.uGlow.value);
        colour('rim', this.rimColour);
        this.rimStrengthNow = blendRowNumber(CAMP_TIMES, rows, blend, 'rimStrength');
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
        this.drawDistance = drawDistance;
        this.setTime(this.blend);
    }


    /** A shadow map of `size` px a side, or none at 0. Returns whether the map changed size. */
    setShadowMap(size: number): boolean {
        return this.rig.setShadowMap(size);
    }

    /** Keep the sun on the camera's pivot (its shadow box follows in steps) and the dome round the lens. */
    follow(pivot: THREE.Vector3Like, camera: THREE.Camera): void {
        this.rig.followInSteps(pivot, CAMP_3D.look.sunDistance);
        this.sky.position.copy(camera.position);
    }

    dispose(): void {
        this.rig.dispose();
        this.sky.geometry.dispose();
        this.sky.material.dispose();
    }
}
