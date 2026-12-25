import * as THREE from 'three';

import type { CampBiomeWater } from '../../config/camp-biome.config';
import { CAMP_3D_FALLS } from '../../config/camp-3d-water.config';
import { MODEL_REGISTRY } from '../../../../shared/config/model-registry';
import type { CampLook } from './camp-3d-look';
import type { SceneryPlacement } from './camp-3d-scenery';
import { mixWaterColour } from './camp-3d-water';
import type { CampWaterBody, CampWorld } from './camp-world';
import { stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';

/**
 * The Spring's falls, moving (owner 2026-11-24): the ledge model
 * (`scenery_spring_ledge`) has its three falls painted on its face, so they
 * never moved. Its own chunk, asked for by the scene only where a ledge
 * stands and only the first time a setting draws the falls
 * (`CAMP_3D_WATER.detail.fromDensity`: Medium and up).
 *
 * TWO draws in all, however many falls and ledges:
 *
 * - **The sheet** (`camp-3d-falls:sheet`): a thin ribbon over each painted
 *   fall, from the lip curling over the ledge's edge, straight down its face,
 *   then down the bank on the camp's own ground into the pool. Streaks of
 *   the pool's colours (deep, shallow, its foam, the water ticket's
 *   `CampBiomeWater`) scroll down it; its edges fray; it fades in at the lip
 *   and out under the water line. Semi-transparent, so the painted fall
 *   under it still shows through.
 * - **The foot** (`camp-3d-falls:foot`): a churned foam patch lying on the
 *   pool where each fall comes in, and a few soft mist cards turned to the
 *   lens over it, rising and fading.
 *
 * Unlit, alpha blended, out of the depth buffer, the sun's shadow and the
 * AO pass (the scene lists `meshes` in `hiddenFromAo`). The colours follow
 * the time of day as the pool's do (`setLook`: the night's by the night's
 * share, the bright streaks lit by the sun or the moon). Time is the
 * scene's draw clock (`setTime`), 0 under reduced motion: a still sheet and
 * mist that does not move.
 */

const f = (n: number): string => n.toFixed(3);
const { flow, foam, mist } = CAMP_3D_FALLS;

const NOISE = /* glsl */ `
float fallsHash(vec2 p) {
    p = mod(p, 289.0);
    float h = mod((34.0 * p.x + 1.0) * p.x + p.y, 289.0);
    return mod((34.0 * h + 10.0) * h, 289.0) / 289.0;
}
float fallsNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 g = fract(p);
    vec2 u = g * g * (3.0 - 2.0 * g);
    return mix(mix(fallsHash(i), fallsHash(i + vec2(1.0, 0.0)), u.x),
               mix(fallsHash(i + vec2(0.0, 1.0)), fallsHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

const SHEET_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec2 fallFlow;
attribute float fallAbove;
varying vec2 vFlow;
varying float vAbove;
void main() {
    vFlow = fallFlow;
    vAbove = fallAbove;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

// (GLSL notes, kept out of the shipped string:) `vFlow.x` runs -1 to 1
// across the fall, `vFlow.y` world units down it from the lip; `s` scrolls
// that down the sheet at the flow's speed, so a streak travels with the
// water. Two octaves stretched along the flow make the streaks; their
// bright crests take the foam's colour and the light's. The edge frays by
// noise moving with the water; the sheet fades in over the lip and out as it
// goes under the pool (`vAbove`, its height over the water it falls into).
const SHEET_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uLight;
varying vec2 vFlow;
varying float vAbove;
${NOISE}
void main() {
    float s = vFlow.y - uTime * ${f(flow.speed)};
    float streak = 0.65 * fallsNoise(vec2(vFlow.x * ${f(flow.across)}, s * ${f(flow.along)}))
        + 0.35 * fallsNoise(vec2(vFlow.x * ${f(flow.across * 2.1)} + 3.1, s * ${f(flow.along * 2.2)} + 7.0));
    vec3 col = mix(uDeep, uShallow, smoothstep(0.2, 0.6, streak));
    float crest = smoothstep(0.58, 0.82, streak);
    col = mix(col, uFoam * 1.2, crest) + uLight * crest * ${f(flow.light)};
    float fray = fallsNoise(vec2(sign(vFlow.x) * 5.0, s * 2.6)) - 0.5;
    float edge = smoothstep(0.0, 0.35, 1.0 - abs(vFlow.x) - fray * 0.3);
    float a = mix(${f(flow.alpha[0])}, ${f(flow.alpha[1])}, streak) * edge;
    a *= smoothstep(0.0, 0.08, vFlow.y) * smoothstep(-${f(CAMP_3D_FALLS.under)}, 0.05, vAbove);
    if (a < 0.004) discard;
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
}
`;

const FOOT_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec2 corner;
attribute vec3 puff;
uniform float uTime;
varying vec2 vUv;
varying vec3 vPuff;
void main() {
    vUv = corner;
    vec4 mvPosition;
    if (puff.x < 0.5) {
        vPuff = vec3(0.0, 0.0, puff.z);
        mvPosition = modelViewMatrix * vec4(position, 1.0);
    } else {
        float life = fract(uTime / ${f(mist.period)} + puff.z);
        vPuff = vec3(1.0, life, puff.z);
        mvPosition = modelViewMatrix * vec4(position + vec3(0.0, life * ${f(mist.rise)}, 0.0), 1.0);
        mvPosition.xy += corner * puff.y * (0.7 + 0.6 * life);
    }
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

// (GLSL notes:) `vPuff` is (kind, life, seed). A foam patch (kind 0) is a soft
// disc churned by two noises drifting against each other; a mist card a
// soft round puff, thinned by noise, fading in and out over its life.
const FOOT_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uTime;
uniform vec3 uFoam;
uniform vec3 uMist;
varying vec2 vUv;
varying vec3 vPuff;
${NOISE}
void main() {
    float r = length(vUv);
    vec3 col;
    float a;
    if (vPuff.x < 0.5) {
        vec2 p = vUv * 2.6 + vPuff.z * 9.0;
        float churn = fallsNoise(p + vec2(uTime * 0.8, -uTime * 0.6)) * 0.6 + fallsNoise(p * 2.1 - vec2(uTime * 0.5, uTime * 1.1)) * 0.4;
        a = (1.0 - smoothstep(0.3, 1.0, r)) * smoothstep(0.3, 0.7, churn + 0.35 * (1.0 - r)) * ${f(foam.alpha)};
        col = mix(uFoam, uMist, ${f(foam.white)});
    } else {
        float soft = 1.0 - smoothstep(0.0, 1.0, r);
        float thin = 0.55 + 0.45 * fallsNoise(vUv * 2.2 + vPuff.z * 13.0 - vec2(0.0, uTime * 0.25));
        a = soft * soft * thin * sin(vPuff.y * 3.14159) * ${f(mist.alpha)};
        col = uMist;
    }
    if (a < 0.004) discard;
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
}
`;

/** Where a fall comes into the pool: its centre on the water, the way it flows, its half-width. World units. */
export interface CampFallFoot {
    readonly x: number;
    readonly z: number;
    readonly y: number;
    /** The flow's direction on the ground (unit, xz): out of the ledge's face. */
    readonly dx: number;
    readonly dz: number;
    readonly half: number;
}

/** One fall's sheet, worked out on the camp's ground: THREE-free, for the spec. */
export interface CampFallSheet {
    /** Rows down the fall, each `columns` points across: x, y, z. */
    readonly rows: readonly (readonly { x: number; y: number; z: number }[])[];
    /** Each row's distance down the fall from the lip, world units (the centre column's). */
    readonly along: readonly number[];
    /** Each point's height over the water it falls into (or over the ground, with no pool). */
    readonly above: readonly (readonly number[])[];
    readonly foot: CampFallFoot;
}

/** Points across a sheet, its edges to its centre line: enough to follow the bank's own shape across. */
const COLUMNS = [-1, -0.5, 0, 0.5, 1] as const;
/** The centre line's column. */
const MID = 2;

/** What of the camp's world the falls stand on. */
export type CampFallsWorld = Pick<CampWorld, 'heightAt' | 'waters' | 'camp' | 'field'>;

/**
 * The ground as `buildCampGround` DRAWS it, inside the camp: the heightfield's
 * own grid, each cell two triangles (a → b → a+1, b → b+1 → a+1). On a
 * bank's concave toe those lie above the smooth `heightAt` between the grid's
 * points, and the first sheets followed `heightAt` there: the opaque ground
 * came through them in a band across the two side falls. Outside the camp,
 * `heightAt`.
 */
export function drawnGroundAt(world: CampFallsWorld, x: number, z: number): number {
    const { camp, field } = world;
    const fine = field.texelPx * field.worldPerPx;
    if (x < camp.x0 || z < camp.z0 || x >= camp.x1 || z >= camp.z1) return world.heightAt(x, z);
    const i = Math.floor((x - camp.x0) / fine);
    const j = Math.floor((z - camp.z0) / fine);
    const xa = camp.x0 + i * fine;
    const za = camp.z0 + j * fine;
    const u = (x - xa) / fine;
    const v = (z - za) / fine;
    const h = (di: number, dj: number) => world.heightAt(xa + di * fine, za + dj * fine);
    return u + v <= 1
        ? h(0, 0) + u * (h(1, 0) - h(0, 0)) + v * (h(0, 1) - h(0, 0))
        : h(1, 1) + (1 - u) * (h(0, 1) - h(1, 1)) + (1 - v) * (h(1, 0) - h(1, 1));
}

/** The pool whose rectangle holds a point, if any. */
function poolAt(waters: readonly CampWaterBody[], x: number, z: number): CampWaterBody | undefined {
    return waters.find(({ rect }) => x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.h);
}

/**
 * Each fall of a ledge on the camp's ground (`CAMP_3D_FALLS`): the anchors
 * taken from the model's unit cube to the piece as placed, then the run down
 * the bank on the ground until the centre line is under the pool's water.
 */
export function campFallSheets(ledge: SceneryPlacement, world: CampFallsWorld): CampFallSheet[] {
    const { sheets, profile, lift, step, run, under } = CAMP_3D_FALLS;
    const size = MODEL_REGISTRY[ledge.slot].scale * ledge.scale;
    const cos = Math.cos(ledge.yaw);
    const sin = Math.sin(ledge.yaw);
    // three.js turns +x toward -z for a positive yaw about up.
    const place = (x: number, y: number, z: number) => ({ x: ledge.x + (x * cos + z * sin) * size, y: ledge.y + y * size, z: ledge.z + (-x * sin + z * cos) * size });
    const face = profile[profile.length - 1][1];
    return sheets.map(sheet => {
        const across = (u: number) => sheet.x + u * sheet.half;
        const rows = profile.map(([y, z]) => COLUMNS.map(u => place(across(u), y, z)));
        // Straight down the face to the ground in front of it, then down the bank into the pool it meets.
        let pool: CampWaterBody | undefined;
        let foot: { x: number; y: number; z: number } | null = null;
        for (let d = 0; d <= run && !foot; d += step) {
            const centre = place(sheet.x, 0, face + d / size);
            pool ??= poolAt(world.waters, centre.x, centre.z);
            const floor = (pool?.waterY ?? -Infinity) - under;
            const row = COLUMNS.map(u => {
                const at = place(across(u), 0, face + d / size);
                const ground = Math.max(world.heightAt(at.x, at.z), drawnGroundAt(world, at.x, at.z));
                return { x: at.x, y: Math.max(ground + lift, floor), z: at.z };
            });
            rows.push(row);
            // The centre line is under the water line: the sheet ends here.
            if (row[MID].y <= floor + 1e-6) foot = row[MID];
        }
        const centre = rows.map(row => row[MID]);
        const along = centre.map(() => 0);
        for (let i = 1; i < centre.length; i++) {
            along[i] = along[i - 1] + Math.hypot(centre[i].x - centre[i - 1].x, centre[i].y - centre[i - 1].y, centre[i].z - centre[i - 1].z);
        }
        const end = foot ?? centre[centre.length - 1];
        const base = pool?.waterY ?? end.y;
        return {
            rows,
            along,
            above: rows.map(row => row.map(point => point.y - base)),
            foot: { x: end.x, y: base, z: end.z, dx: sin, dz: cos, half: sheet.half * size },
        };
    });
}

/** The sheets as one ribbon geometry: `fallFlow` (across, down) and `fallAbove` at every point. */
function sheetGeometry(sheets: readonly CampFallSheet[]): THREE.BufferGeometry {
    const positions: number[] = [];
    const flows: number[] = [];
    const above: number[] = [];
    const indices: number[] = [];
    for (const sheet of sheets) {
        sheet.rows.forEach((row, r) => {
            const first = positions.length / 3;
            row.forEach((point, c) => {
                positions.push(point.x, point.y, point.z);
                flows.push(COLUMNS[c], sheet.along[r]);
                above.push(sheet.above[r][c]);
            });
            if (r === 0) return;
            const prev = first - COLUMNS.length;
            for (let c = 0; c < COLUMNS.length - 1; c++) indices.push(prev + c, first + c, first + c + 1, prev + c, first + c + 1, prev + c + 1);
        });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('fallFlow', new THREE.Float32BufferAttribute(flows, 2));
    geometry.setAttribute('fallAbove', new THREE.Float32BufferAttribute(above, 1));
    geometry.setIndex(indices);
    return geometry;
}

/** A fixed spread in [0, 1) by index: the same mist every visit, never the gameplay RNG. */
function spread(i: number): number {
    const s = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
    return s - Math.floor(s);
}

/**
 * The feet as one geometry: a foam patch lying on the water at each foot
 * (its four corners placed), and `mist.puffs` mist cards over it (each its
 * centre four times; the vertex shader opens it to the lens). `puff`: kind
 * (0 foam, 1 mist), size, phase.
 */
function footGeometry(feet: readonly CampFallFoot[]): THREE.BufferGeometry {
    const positions: number[] = [];
    const corners: number[] = [];
    const puffs: number[] = [];
    const indices: number[] = [];
    const quad = (at: (cx: number, cy: number) => readonly [number, number, number], kind: number, size: number, phase: number) => {
        const first = positions.length / 3;
        for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
            positions.push(...at(cx, cy));
            corners.push(cx, cy);
            puffs.push(kind, size, phase);
        }
        indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    };
    feet.forEach((foot, i) => {
        // Across the flow (its right hand) and along it.
        const ax = foot.dz;
        const az = -foot.dx;
        const wide = foot.half * foam.across;
        const out = foam.along / 2;
        // Centred a little out from where the fall comes in, lying on the water.
        const cx = foot.x + foot.dx * out * 0.4;
        const cz = foot.z + foot.dz * out * 0.4;
        const y = foot.y + 0.012;
        quad((u, v) => [cx + ax * u * wide + foot.dx * v * out, y, cz + az * u * wide + foot.dz * v * out], 0, 0, spread(i));
        for (let k = 0; k < mist.puffs; k++) {
            const seed = spread(i * 31 + k + 1);
            const u = (k + 0.5) / mist.puffs * 2 - 1;
            const back = (spread(i * 17 + k + 5) - 0.6) * 0.5;
            const centre = [foot.x + ax * u * foot.half + foot.dx * back, foot.y + mist.size * 0.45, foot.z + az * u * foot.half + foot.dz * back] as const;
            quad(() => centre, 1, mist.size * (0.8 + 0.4 * spread(i * 7 + k + 3)), seed);
        }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('corner', new THREE.Float32BufferAttribute(corners, 2));
    geometry.setAttribute('puff', new THREE.Float32BufferAttribute(puffs, 3));
    geometry.setIndex(indices);
    return geometry;
}

const WHITE = 0xffffff;

export class CampFalls {
    readonly group = new THREE.Group();
    readonly sheet: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    readonly foot: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    /** Each fall, worked out (the spec's and the probe's). */
    readonly falls: readonly CampFallSheet[];
    private readonly time = { value: 0 };
    private readonly foamColour = new THREE.Color();
    private readonly mistColour = new THREE.Color();

    /** `ledges`: each placed piece of `CAMP_FALLS_KIND`; `colours`: the biome's water, the pool's own. */
    constructor(ledges: readonly SceneryPlacement[], world: CampFallsWorld, private readonly colours: CampBiomeWater) {
        this.group.name = 'camp-3d-falls';
        this.falls = ledges.flatMap(ledge => campFallSheets(ledge, world));
        const light = new THREE.Color();
        this.sheet = this.mesh('sheet', sheetGeometry(this.falls), SHEET_VERTEX, SHEET_FRAGMENT, {
            uDeep: { value: new THREE.Color() },
            uShallow: { value: new THREE.Color() },
            uFoam: { value: this.foamColour },
            uLight: { value: light },
        });
        this.foot = this.mesh('foot', footGeometry(this.falls.map(fall => fall.foot)), FOOT_VERTEX, FOOT_FRAGMENT, {
            uFoam: { value: this.foamColour },
            uMist: { value: this.mistColour },
        });
        // The mist opens out in the vertex shader, off a geometry of its centres.
        this.foot.frustumCulled = false;
    }

    /** Both draws: what the AO pass must not see. */
    get meshes(): readonly THREE.Mesh[] {
        return [this.sheet, this.foot];
    }

    /** The pool's colours at this light: the night's by its share, the crests lit by the sun or moon (the water's own rule). */
    setLook(look: CampLook): void {
        const water = this.colours;
        const night = look.nightShare;
        const u = this.sheet.material.uniforms;
        mixWaterColour(u['uDeep'].value as THREE.Color, water.deep, water.nightDeep, night);
        mixWaterColour(u['uShallow'].value as THREE.Color, water.shallow, water.nightShallow, night);
        mixWaterColour(this.foamColour, water.foam, water.nightFoam, night);
        (u['uLight'].value as THREE.Color).copy(look.sun.color).multiplyScalar(look.sun.intensity / 3);
        // The mist: the foam's colour whitened, less by night.
        mixWaterColour(this.mistColour, water.foam, WHITE, mist.white * (1 - 0.7 * night)).lerp(this.foamColour, night * 0.5);
    }

    /** The scene's draw clock, seconds: 0 under reduced motion (a still sheet, no mist motion). */
    setTime(seconds: number): void {
        this.time.value = seconds;
    }

    dispose(): void {
        this.group.removeFromParent();
        for (const mesh of [this.sheet, this.foot]) {
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
    }

    private mesh(part: string, geometry: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
        const material = new THREE.ShaderMaterial({
            uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: this.time, ...uniforms, ...stageGradeUniforms() },
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            fog: true,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = `camp-3d-falls:${part}`;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.userData['castsNoShadow'] = true;
        // After the pool (2), sorted by depth with the light column (3).
        mesh.renderOrder = CAMP_3D_FALLS.renderOrder;
        this.group.add(mesh);
        return mesh;
    }
}
