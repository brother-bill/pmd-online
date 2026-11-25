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
import { StageSetCamera } from '../../../shared/lib/three/stage-set-camera';
import { CampLook } from './camp/camp-3d-look';
import { home3dLightRig } from './home/home-3d-scene';
import { foliageUniforms } from './camp/camp-3d-materials';
import { CAMP_TIMES } from './camp/camp-time-of-day';

/**
 * A card and a model side by side under ONE light read as one scene
 * (2026-11-19). Nothing here renders: each surface is shaded by three's
 * Lambert term for term (`cardLight`, the diffuse of a `MeshLambertMaterial`
 * and of a `MeshStandardMaterial` alike), through the renderer's tone map
 * and exposure, from the views' REAL light rigs and cameras:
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
 */
const BOUND = { low: 0.8, high: 1.25 } as const;

/** One mid-grey albedo, linear: sRGB 0.5. */
const ALBEDO = new THREE.Color().setRGB(0.5, 0.5, 0.5, THREE.SRGBColorSpace);

interface Rig {
    readonly name: string;
    readonly lights: readonly THREE.Light[];
    /** The renderer's ACES exposure; null for a view with no tone curve, linear then (none left since 2026-11-25). */
    readonly exposure: number | null;
    readonly camera: THREE.PerspectiveCamera;
}

/**
 * What a surface lit by `light` shows on screen: its luminance tone-mapped
 * where the view tone-maps, then sRGB-encoded as the canvas holds it, so a
 * ratio is one of the brightness a player sees.
 */
function shown(light: CardLight, rig: Rig): number {
    const linear = light.unshadowed.clone().add(light.shadowed).multiply(ALBEDO);
    const mapped = luminance(rig.exposure === null ? linear : acesFilmic(linear, rig.exposure));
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
            out.push({ rig: { name: `camp ${time} az ${az.toFixed(2)}`, lights: [look.hemi.clone(), sun], exposure: look.exposure, camera: stageCamera(CAMP_3D.camera, az) }, az });
        }
    }
    look.dispose();
    return out;
}

/**
 * The home's two rigs (`home3dLightRig`, `Home3dScene.light`): the room's warm
 * row and the yard's white one, each a hemisphere fill and the key, tone-mapped
 * by ACES at the row's exposure since 2026-11-25.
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
        return STAGE_SET_CAMERA.stops.map(az => ({ rig: { name: `home ${name} az ${az.toFixed(2)}`, lights, exposure: rig.exposure, camera: stageCamera(undefined, az) }, az }));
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
