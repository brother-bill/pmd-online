import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../config/camp-3d.config';
import { STAGE_SET_CAMERA } from '../../../shared/config/stage-set-camera.config';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import {
    acesFilmic,
    cardLight,
    cardLightOf,
    liftCardNormals,
    luminance,
    type CardLight,
} from '../../../shared/lib/three/card-lighting';
import { placeOrbitCamera } from '../../../shared/lib/three/orbit-placement';
import { PmdBillboard } from '../../../shared/lib/three/pmd-billboard';
import { matteModel } from '../../../shared/lib/three/pmd-model-library';
import { StageSetCamera } from '../../../shared/lib/three/stage-set-camera';
import { stageGradeValue, type StageGradeValue } from '../../../shared/lib/three/stage-grade';
import { stageGradeOf } from '../../../shared/lib/three/stage-look';
import { CampLook } from './camp/camp-3d-look';
import { home3dLightRig } from './home/home-3d-scene';
import { foliageUniforms } from './camp/camp-3d-materials';
import { CAMP_TIMES } from './camp/camp-time-of-day';

/**
 * A card and a model side by side under ONE light read as one scene
 * (2026-11-19). Nothing here renders: each surface is shaded by three's
 * Lambert term for term (`cardLight`, the diffuse of a `MeshLambertMaterial`
 * and of a `MeshStandardMaterial` alike), through the renderer's tone map,
 * exposure and time-of-day grade (`acesFilmic` with the rig's grade, the
 * graded curve's CPU twin), from the views' REAL light rigs and cameras:
 *
 * - the camp's `CampLook` at each of its rows (day, golden hour, night),
 *   seen from the stage set's camera at each of its azimuth stops;
 * - the home room's warm indoor row and the yard's outdoor row
 *   (`home3dLightRig`): a hemisphere fill and the key, tone-mapped by ACES
 *   at each row's exposure since 2026-11-25, as the camp is.
 *
 * The CARD is the camp's standing card (a plane, its normals leaned by
 * `liftCardNormals`, turned to the view plane as `faceView` turns it). The
 * MODEL is a round one (an icosphere): its brightness is the mean over what
 * the camera sees of it, each normal weighted by the area it shows. The
 * BILLBOARD (an actor) is a real `PmdBillboard` handed the same lights.
 *
 * The bound: the card's brightness on screen (its luminance tone-mapped
 * where the view tone-maps, then sRGB-encoded) within `BOUND` of the
 * model's, both of one mid-grey albedo, at every row and stop. Measured
 * 2026-11-19 at 0.90-1.17 in the camp (day 1.17, golden 1.15, night
 * 0.90-1.03 across the stops) and 1.00-1.01 in the home (a flat ambient
 * and no curve then; the home rig tone-mapped holds the same bound). Before the card
 * took a direct light by `cardPhase` (one leaned normal, `max(n·l, 0)`) the
 * same rows read 0.90-1.66: the camp's sun stands behind the set, and a
 * single normal took it whole where a round model takes a sliver.
 *
 * The PBR MODEL (#4819, doc 79 §8) is a real glTF material: a
 * `MeshStandardMaterial` at the material audit's typical factors (metalness
 * 0, roughness 0.9: 1,056 of the set's 1,110 materials), put through the
 * library's load rule (`matteModel`) and shaded by three's physical model
 * term for term (`standardLight`): the same Lambert diffuse, plus the key's
 * GGX highlight with its multiscatter term, and no environment (no view
 * sets one, so its indirect specular is 0). It holds the same bound.
 */
const BOUND = { low: 0.8, high: 1.25 } as const;

/** One mid-grey albedo, linear: sRGB 0.5. */
const ALBEDO = new THREE.Color().setRGB(0.5, 0.5, 0.5, THREE.SRGBColorSpace);

interface Rig {
    readonly name: string;
    readonly lights: readonly THREE.Light[];
    /** The renderer's ACES exposure; null for a view with no tone curve, linear then (none left since 2026-11-25). */
    readonly exposure: number | null;
    /** The time of day's grade after the curve (`stage-grade.ts`), as the view's programs take it. */
    readonly grade: StageGradeValue;
    readonly camera: THREE.PerspectiveCamera;
}

/**
 * What a surface lit by `light` shows on screen: its luminance tone-mapped
 * where the view tone-maps, then sRGB-encoded as the canvas holds it, so a
 * ratio is one of the brightness a player sees.
 */
function shown(light: CardLight, rig: Rig): number {
    const linear = light.unshadowed.clone().add(light.shadowed).multiply(ALBEDO);
    const mapped = luminance(rig.exposure === null ? linear : acesFilmic(linear, rig.exposure, rig.grade));
    return THREE.ColorManagement.fromWorkingColorSpace(new THREE.Color(mapped, mapped, mapped), THREE.SRGBColorSpace).r;
}

const at = new THREE.Vector3(0, 0.4, 0);

/** The standing card's own normal, as drawn: `liftCardNormals` on a plane turned to the camera's yaw. */
function cardBrightness(rig: Rig, az: number): number {
    const geometry = new THREE.PlaneGeometry(1, 1);
    liftCardNormals(geometry);
    const card = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial());
    card.rotation.y = az;
    card.updateMatrixWorld();
    const normal = new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('normal') as THREE.BufferAttribute, 0)
        .transformDirection(card.matrixWorld);
    return shown(cardLight(rig.lights, at, normal, toCamera(rig), cardLightOf()), rig);
}

const toCamera = (rig: Rig) => rig.camera.position.clone().sub(at).normalize();

/** One surface of a MODEL, three's Lambert diffuse as-is: `max(n·l, 0)` for each direct light, the hemisphere by `n`. */
function modelLight(lights: readonly THREE.Light[], normal: THREE.Vector3): CardLight {
    const out = cardLightOf();
    for (const light of lights) {
        const sun = light as THREE.DirectionalLight;
        if (!sun.isDirectionalLight) {
            const indirect = cardLight([light], at, normal, normal, cardLightOf());
            out.unshadowed.add(indirect.unshadowed);
            continue;
        }
        const l = sun.position.clone().sub(sun.target.position).normalize();
        out.shadowed.add(sun.color.clone().multiplyScalar((sun.intensity * Math.max(0, normal.dot(l))) / Math.PI));
    }
    return out;
}

/** What three's physical model reads off a `MeshStandardMaterial` (`lights_physical_fragment`). */
interface StandardFactors {
    readonly metalness: number;
    readonly roughness: number;
}

/** A dielectric's F0 and F90 in three's Standard material (`specularColor` 0.04, `specularF90` 1). */
const F0 = 0.04;
const F90 = 1;

/**
 * three's `dfgLUT` at (roughness, n·v): the split-sum terms (A, B) with
 * `FssEss = F0 × A + F90 × B`, integrated here over the hemisphere of light
 * directions (`∫ F V D (n·l) dω`, F split as `F0 (1 − Fc) + F90 Fc`) rather
 * than read off the texture. Both terms are smooth at the roughness the
 * models stand at (D is 1/π at roughness 1), so a coarse grid is exact to
 * a few decimals.
 */
function dfg(roughness: number, dotNV: number): readonly [number, number] {
    const alpha = roughness * roughness;
    const nv = Math.max(dotNV, 1e-3);
    const view = new THREE.Vector3(Math.sqrt(1 - nv * nv), nv, 0);
    const normal = new THREE.Vector3(0, 1, 0);
    const light = new THREE.Vector3();
    const half = new THREE.Vector3();
    const [thetaSteps, phiSteps] = [48, 96];
    let a = 0;
    let b = 0;
    for (let i = 0; i < thetaSteps; i++) {
        const theta = ((i + 0.5) / thetaSteps) * (Math.PI / 2);
        for (let j = 0; j < phiSteps; j++) {
            const phi = ((j + 0.5) / phiSteps) * Math.PI * 2;
            light.set(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
            const dOmega = Math.sin(theta) * (Math.PI / 2 / thetaSteps) * ((Math.PI * 2) / phiSteps);
            const dotNL = light.dot(normal);
            const vd = ggxVisibilityDistribution(alpha, normal, view, light, half);
            const fc = (1 - Math.max(0, view.dot(half))) ** 5;
            a += (1 - fc) * vd * dotNL * dOmega;
            b += fc * vd * dotNL * dOmega;
        }
    }
    return [a, b];
}

/** `V_GGX_SmithCorrelated × D_GGX`, as three writes them; `half` is left holding the half vector. */
function ggxVisibilityDistribution(alpha: number, normal: THREE.Vector3, view: THREE.Vector3, light: THREE.Vector3, half: THREE.Vector3): number {
    half.copy(light).add(view).normalize();
    const dotNL = Math.max(0, normal.dot(light));
    const dotNV = Math.max(0, normal.dot(view));
    const dotNH = Math.max(0, normal.dot(half));
    const a2 = alpha * alpha;
    const gv = dotNL * Math.sqrt(a2 + (1 - a2) * dotNV * dotNV);
    const gl = dotNV * Math.sqrt(a2 + (1 - a2) * dotNL * dotNL);
    const v = 0.5 / Math.max(gv + gl, 1e-6);
    const denom = dotNH * dotNH * (a2 - 1) + 1;
    return v * (a2 / (Math.PI * denom * denom));
}

/** `dfg` tabulated over n·v for one roughness, read back linearly. */
function dfgTable(roughness: number): (dotNV: number) => readonly [number, number] {
    const steps = 32;
    const rows = Array.from({ length: steps + 1 }, (_, i) => dfg(roughness, i / steps));
    return dotNV => {
        const x = Math.min(Math.max(dotNV, 0), 1) * steps;
        const i = Math.min(Math.floor(x), steps - 1);
        const t = x - i;
        return [rows[i][0] * (1 - t) + rows[i + 1][0] * t, rows[i][1] * (1 - t) + rows[i + 1][1] * t];
    };
}

/**
 * `BRDF_GGX_Multiscatter` for a dielectric: the single-scattering GGX lobe
 * (`F_Schlick × V × D`) plus three's energy compensation from the DFG terms
 * at n·v and n·l.
 */
function ggxMultiscatter(material: StandardFactors, lut: (dotNV: number) => readonly [number, number], normal: THREE.Vector3, view: THREE.Vector3, light: THREE.Vector3): number {
    const f0 = F0 * (1 - material.metalness) + material.metalness;
    const half = new THREE.Vector3();
    const vd = ggxVisibilityDistribution(material.roughness * material.roughness, normal, view, light, half);
    const fresnel = f0 + (F90 - f0) * (1 - Math.max(0, view.dot(half))) ** 5;
    const single = fresnel * vd;
    const [av, bv] = lut(Math.max(0, normal.dot(view)));
    const [al, bl] = lut(Math.max(0, normal.dot(light)));
    const [fssEssV, fssEssL] = [f0 * av + F90 * bv, f0 * al + F90 * bl];
    const [emsV, emsL] = [1 - (av + bv), 1 - (al + bl)];
    const fAvg = f0 + (1 - f0) / 21;
    const fms = (fssEssV * fssEssL * fAvg) / (1 - emsV * emsL * fAvg + 1e-6);
    return single + fms * emsV * emsL;
}

/**
 * One surface of a PBR model, as three's physical model lights it with no
 * environment: the diffuse of `modelLight` scaled by `1 − metalness`
 * (`diffuseContribution`; the hemisphere's irradiance reaches it exactly as
 * it reaches a Lambert surface), and each direct light's
 * `irradiance × BRDF_GGX_Multiscatter`, which is not scaled by the albedo.
 */
function standardShown(rig: Rig, material: StandardFactors, lut: (dotNV: number) => readonly [number, number], normal: THREE.Vector3, view: THREE.Vector3): number {
    const diffuse = modelLight(rig.lights, normal);
    const linear = diffuse.unshadowed.clone().add(diffuse.shadowed).multiply(ALBEDO).multiplyScalar(1 - material.metalness);
    for (const light of rig.lights) {
        const sun = light as THREE.DirectionalLight;
        if (!sun.isDirectionalLight) continue;
        const l = sun.position.clone().sub(sun.target.position).normalize();
        const dotNL = Math.max(0, normal.dot(l));
        if (dotNL <= 0) continue;
        linear.add(sun.color.clone().multiplyScalar(sun.intensity * dotNL * ggxMultiscatter(material, lut, normal, view, l)));
    }
    const mapped = luminance(rig.exposure === null ? linear : acesFilmic(linear, rig.exposure, rig.grade));
    return THREE.ColorManagement.fromWorkingColorSpace(new THREE.Color(mapped, mapped, mapped), THREE.SRGBColorSpace).r;
}

/** The PBR model as seen: `modelBrightness` with each face shaded by `standardShown`. */
function standardModelBrightness(rig: Rig, material: StandardFactors): number {
    const lut = dfgTable(material.roughness);
    const geometry = new THREE.IcosahedronGeometry(1, 4);
    const normals = geometry.getAttribute('normal');
    const view = toCamera(rig);
    const normal = new THREE.Vector3();
    let sum = 0;
    let weight = 0;
    for (let i = 0; i < normals.count; i++) {
        normal.fromBufferAttribute(normals as THREE.BufferAttribute, i);
        const w = normal.dot(view);
        if (w <= 0) continue;
        sum += w * standardShown(rig, material, lut, normal, view);
        weight += w;
    }
    return sum / weight;
}

/** A model as a glTF file hands it over (the audit's typical factors), after the library's load rule. */
function loadedStandardModel(): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ metalness: 0, roughness: 0.9 });
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), material));
    matteModel(root);
    return material;
}

/** A round model as seen: every face towards the camera, each on screen as itself, weighted by the area it shows (n·v). */
function modelBrightness(rig: Rig): number {
    const geometry = new THREE.IcosahedronGeometry(1, 4);
    const normals = geometry.getAttribute('normal');
    const view = toCamera(rig);
    const normal = new THREE.Vector3();
    let sum = 0;
    let weight = 0;
    for (let i = 0; i < normals.count; i++) {
        normal.fromBufferAttribute(normals as THREE.BufferAttribute, i);
        const w = normal.dot(view);
        if (w <= 0) continue;
        sum += w * shown(modelLight(rig.lights, normal), rig);
        weight += w;
    }
    return sum / weight;
}

function stageCamera(config?: ConstructorParameters<typeof StageSetCamera>[0]['config'], az?: number): THREE.PerspectiveCamera {
    const stage = new StageSetCamera({ reducedMotion: true, config });
    const pose = { ...stage.step(0, null) };
    if (az !== undefined) pose.az = az;
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 200);
    placeOrbitCamera(camera, new THREE.Vector3(0, 0.4, 0), pose);
    return camera;
}

/** The camp's light at each row, through its stage set's camera at each azimuth stop. */
function campRigs(): { rig: Rig; az: number }[] {
    const scene = new THREE.Scene();
    const look = new CampLook(scene, foliageUniforms());
    const out: { rig: Rig; az: number }[] = [];
    for (const time of CAMP_TIMES) {
        for (const az of CAMP_3D.camera.stops) {
            look.setTime(time);
            look.follow(new THREE.Vector3(0, 0.4, 0), stageCamera(CAMP_3D.camera, az));
            // Copies: the look is set again for the next row.
            const sun = look.sun.clone();
            sun.target = look.sun.target.clone();
            sun.castShadow = true;
            const grade = stageGradeValue();
            grade.tintOffset.copy(look.rig.grade.tintOffset);
            grade.lift.copy(look.rig.grade.lift);
            grade.saturationOffset = look.rig.grade.saturationOffset;
            out.push({ rig: { name: `camp ${time} az ${az.toFixed(2)}`, lights: [look.hemi.clone(), sun], exposure: look.exposure, grade, camera: stageCamera(CAMP_3D.camera, az) }, az });
        }
    }
    look.dispose();
    return out;
}

/**
 * The home's two rigs (`home3dLightRig`, `Home3dScene.light`): the room's warm
 * row and the yard's white one, each a hemisphere fill and the key, tone-mapped
 * by ACES at the row's exposure since 2026-11-25, and graded by each of the
 * hour's rows (`HOME_3D.lighting.grade`) since 2026-11-26.
 */
function homeRigs(): { rig: Rig; az: number }[] {
    const scene = new THREE.Scene();
    const rig = home3dLightRig(scene);
    const out = (['indoor', 'outdoor'] as const).flatMap(row => {
        rig.setBlend({ indoor: row === 'indoor' ? 1 : 0, outdoor: row === 'outdoor' ? 1 : 0 });
        rig.follow(new THREE.Vector3(0, 0.4, 0), 10);
        const key = rig.key.clone();
        key.target = rig.key.target.clone();
        const lights = [rig.fill.clone(), key];
        const name = row === 'indoor' ? 'room' : 'yard';
        return (['day', 'dusk', 'night'] as const).flatMap(hour => {
            const grade = stageGradeOf(HOME_3D.lighting.grade[hour]);
            return STAGE_SET_CAMERA.stops.map(az => ({
                rig: { name: `home ${name} ${hour} az ${az.toFixed(2)}`, lights, exposure: rig.exposure, grade, camera: stageCamera(undefined, az) },
                az,
            }));
        });
    });
    rig.dispose();
    return out;
}

describe('A card and a model under one light (2026-11-19)', () => {
    it('holds the standing card\'s brightness within the bound of a lit model\'s, at every camp row and stop and in the home', () => {
        const rows = [...campRigs(), ...homeRigs()];
        expect(rows.length).toBeGreaterThanOrEqual(9 + 6);
        for (const { rig, az } of rows) {
            const ratio = cardBrightness(rig, az) / modelBrightness(rig);
            expect(ratio, rig.name).toBeGreaterThanOrEqual(BOUND.low);
            expect(ratio, rig.name).toBeLessThanOrEqual(BOUND.high);
        }
    });

    it('holds the card within the same bound of a real PBR model at the audit\'s factors, under the load rule, at every row and stop', () => {
        const material = loadedStandardModel();
        expect([material.metalness, material.roughness]).toEqual([0, 1]);
        const rows = [...campRigs(), ...homeRigs()];
        for (const { rig, az } of rows) {
            const pbr = standardModelBrightness(rig, material);
            const ratio = cardBrightness(rig, az) / pbr;
            expect(ratio, rig.name).toBeGreaterThanOrEqual(BOUND.low);
            expect(ratio, rig.name).toBeLessThanOrEqual(BOUND.high);
            // With no environment the hemisphere reaches the PBR model as it reaches a Lambert one: only the key's broad highlight is on top.
            const lambert = modelBrightness(rig);
            expect(pbr / lambert, rig.name).toBeGreaterThanOrEqual(1);
            expect(pbr / lambert, rig.name).toBeLessThan(1.05);
        }
    });

    it('takes the highlight down from the file\'s roughness 0.9 to the rule\'s 1 (the key\'s lobe spread wider)', () => {
        const dfgAt = (roughness: number) => dfgTable(roughness)(0.7);
        const [a9, b9] = dfgAt(0.9);
        const [a1, b1] = dfgAt(1);
        // The directional albedo of the lobe falls as it widens.
        expect(F0 * a1 + F90 * b1).toBeLessThan(F0 * a9 + F90 * b9);
        const rows = [...campRigs(), ...homeRigs()];
        for (const { rig } of rows) {
            const lambert = modelBrightness(rig);
            const asFiled = standardModelBrightness(rig, { metalness: 0, roughness: 0.9 });
            const matte = standardModelBrightness(rig, { metalness: 0, roughness: 1 });
            expect(Math.abs(matte - lambert), rig.name).toBeLessThanOrEqual(Math.abs(asFiled - lambert) + 1e-9);
        }
    });

    it('lights an actor\'s billboard as the card beside it: one lean, one sum of the lights, the night theirs', () => {
        const texture = new THREE.Texture();
        const sheet = {
            dexId: '0025', variantId: '0000', animations: new Map([['Idle', {
                name: 'Idle', texture, imageSize: { w: 16, h: 128 }, frameSize: { w: 16, h: 16 }, durations: [1], feetTexels: 0,
                frames: new Map(Array.from({ length: 8 }, (_, row) => [`${row}_0`, { x: 0, y: row * 16, w: 16, h: 16 }])),
            }]]),
        };
        const actorAt = (rig: Rig) => {
            const billboard = new PmdBillboard(sheet, { facing: { x: 0, z: 1 } });
            // Its light is read at its middle: stand it so that is the card's point.
            billboard.setAnchor(new THREE.Vector3(0, at.y - 8 * HOME_3D.worldPerTexel, 0));
            billboard.update(0, { camera: rig.camera, viewportPx: new THREE.Vector2(1920, 1080), tint: new THREE.Color(0xffffff), worldPerTexel: HOME_3D.worldPerTexel, lights: rig.lights });
            const value = shown(billboard.lightNow, rig);
            billboard.dispose();
            return value;
        };
        const rows = [...campRigs(), ...homeRigs()];
        // The card's normal is a Float32 attribute: equal to six places.
        for (const { rig, az } of rows) expect(actorAt(rig) / cardBrightness(rig, az), rig.name).toBeCloseTo(1, 6);
        // The night dims the actor by what it dims the card beside it, and no second tint on top.
        const of = (time: string) => rows.filter(({ rig }) => rig.name.startsWith(`camp ${time} `));
        const [day, night] = [of('day'), of('night')];
        for (let i = 0; i < day.length; i++) {
            const actorFall = actorAt(night[i].rig) / actorAt(day[i].rig);
            expect(actorFall).toBeLessThan(0.75);
            expect(actorFall).toBeCloseTo(cardBrightness(night[i].rig, night[i].az) / cardBrightness(day[i].rig, day[i].az), 6);
        }
    });
});
