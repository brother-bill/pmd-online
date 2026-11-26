import { readFileSync } from 'node:fs';

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_BIOMES, type CampBiome } from '../../config/camp-biome.config';
import { campSceneryFor } from '../../config/camp-scenery.config';
import { sceneryModelId } from '../../../../shared/config/model-registry';
import type { TerrainId } from '../../../../shared/config/terrain-registry';
import { acesFilmic, cardPhase } from '../../../../shared/lib/three/card-lighting';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { StageSetCamera } from '../../../../shared/lib/three/stage-set-camera';
import { CampLook } from './camp-3d-look';
import { foliageUniforms } from './camp-3d-materials';
import { CAMP_TIMES, type CampTimeOfDay } from './camp-time-of-day';

/**
 * #4819's look rows (doc 67 §14.12): each camp's models, ground and sprites
 * read as one place at day, golden hour and night. Nothing renders. As the
 * night's floor does (`camp-3d-look.spec.ts`), each surface is three's
 * Lambert from the look's REAL lights, through ACES at the row's exposure
 * and its grade, its luminance encoded as the canvas holds it (0..255):
 *
 * - **the ground**: the lawn's albedo (`world.colours`, grassA and grassB
 *   mixed), an upward normal, the whole key;
 * - **a model**: the mean albedo of the camp's own scenery models
 *   (`CAMP_SCENERY`, the material audit's sRGB luminance in
 *   `docs/implementation/3d-look/model-materials.json`, read as a grey), lit as a
 *   round model seen from the camera at its start: the fill by its visible
 *   face's mean normal (a third of the view's lift over a half), the key by
 *   the Lambert sphere's phase (`cardPhase`);
 * - **a sprite**: the same grey, lit as `cardLight` lights a billboard: the
 *   card's normal leaned up by 0.6, the key by the same phase.
 *
 * The light and the curve move the whole picture with the hour; what has to
 * hold is the RELATION. A bright floor sits in ACES's shoulder by day and
 * hardly darkens by night, while the models stand in its toe and fall with
 * the light, so on the Garden, the Cliff, the Canyon and the Snow the models
 * dropped 12 to 18% further behind the ground by night than by day. The
 * band is the Forest's own (the reference since #4852): its sprites fall
 * 11% by night.
 */

interface AuditTexture { readonly coverage: number; readonly meanLuma: number }
interface AuditRow { readonly id: string; readonly tiers: { readonly desktop: { readonly materials: readonly { readonly texture?: AuditTexture }[] } } }

const AUDIT = new Map(
    (JSON.parse(readFileSync('docs/implementation/3d-look/model-materials.json', 'utf8')) as { models: AuditRow[] }).models.map(row => [row.id, row]),
);

/** A camp's scenery models' mean sRGB luminance, piece by piece (a kind counts once a piece), each a coverage-weighted mean of its textures. */
function sceneryLuma(terrain: string): number {
    const lumas = campSceneryFor(terrain as TerrainId).map(piece => {
        const row = AUDIT.get(sceneryModelId(piece.kind));
        expect(row, `${terrain} ${piece.kind}`).toBeDefined();
        const textures = row!.tiers.desktop.materials.flatMap(m => (m.texture ? [m.texture] : []));
        const weight = textures.reduce((sum, t) => sum + t.coverage, 0);
        return textures.reduce((sum, t) => sum + t.meanLuma * t.coverage, 0) / weight;
    });
    expect(lumas.length, terrain).toBeGreaterThan(0);
    return lumas.reduce((a, b) => a + b, 0) / lumas.length;
}

const UP = new THREE.Vector3(0, 1, 0);
const AT = new THREE.Vector3(0, 0.4, 0);
/** Toward the camp camera at its start distance and middle stop. */
const VIEW = (() => {
    const stage = new StageSetCamera({ reducedMotion: true, config: CAMP_3D.camera });
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 200);
    placeOrbitCamera(camera, AT, { ...stage.step(0, null), az: 0 });
    return camera.position.clone().sub(AT).normalize();
})();
/** A billboard's normal: the view on the ground, leaned up by `CARD_NORMAL_LIFT` (0.6). */
const CARD = new THREE.Vector3(VIEW.x * 0.4, 0.6, VIEW.z * 0.4).normalize();

/** One camp at one row: what the ground, a model and a sprite show, 0..255, and the lawn's shown saturation over its own. */
interface Shown {
    readonly ground: number;
    readonly model: number;
    readonly sprite: number;
    readonly lawnSaturation: number;
}

function saturation(c: THREE.Color): number {
    const max = Math.max(c.r, c.g, c.b);
    return max > 0 ? (max - Math.min(c.r, c.g, c.b)) / max : 0;
}

function measure(id: string, biome: CampBiome): Record<CampTimeOfDay, Shown> {
    const look = new CampLook(new THREE.Scene(), foliageUniforms(), biome.look, id);
    const { colours } = biome.world;
    const lawn = new THREE.Color(colours.grassA).lerp(new THREE.Color(colours.grassB), 0.5);
    const grey = new THREE.Color().setRGB(1, 1, 1).multiplyScalar(new THREE.Color().setRGB(sceneryLuma(id), 0, 0, THREE.SRGBColorSpace).r);
    const out = {} as Record<CampTimeOfDay, Shown>;
    for (const time of CAMP_TIMES) {
        look.setTime(time);
        const { hemi, sun, sunDir } = look;
        const fill = (skyShare: number) => hemi.groundColor.clone().lerp(hemi.color, skyShare).multiplyScalar(hemi.intensity);
        const key = (share: number) => sun.color.clone().multiplyScalar(sun.intensity * share);
        const encoded = (light: THREE.Color, albedo: THREE.Color) => {
            const c = acesFilmic(light.clone().multiply(albedo).multiplyScalar(1 / Math.PI), look.exposure, look.rig.grade);
            return new THREE.Color(c.r, c.g, c.b).convertLinearToSRGB();
        };
        const l = (c: THREE.Color) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) * 255;
        const phase = cardPhase(VIEW.dot(sunDir));
        const groundShown = encoded(fill(1).add(key(Math.max(0, sunDir.dot(UP)))), lawn);
        out[time] = {
            ground: l(groundShown),
            model: l(encoded(fill(0.5 + VIEW.y / 3).add(key(phase)), grey)),
            sprite: l(encoded(fill(0.5 + 0.5 * CARD.y).add(key(phase)), grey)),
            lawnSaturation: saturation(groundShown) / saturation(lawn.clone().convertLinearToSRGB()),
        };
    }
    look.dispose();
    return out;
}

const CAMPS = Object.entries(CAMP_BIOMES).map(([id, biome]) => ({ id, biome: biome!, shown: measure(id, biome!) }));

describe('the camps\' look rows: models, ground and sprites as one place at every hour (#4819)', () => {
    /** How far a ratio may move from the day's, in ln: the Forest's own night (its sprites, -0.11). */
    const HOUR_BAND = 0.12;

    it('measures all seven camps, the camera looking down on the set', () => {
        expect(CAMPS.map(c => c.id).sort()).toEqual(['canyon', 'cavestop', 'cliff', 'forest', 'garden', 'snow', 'spring']);
        expect(VIEW.y).toBeGreaterThan(0.3);
    });

    it('holds a model and a sprite to the ground through the hour: golden hour and night within the Forest\'s band of the day', () => {
        for (const { id, shown } of CAMPS) {
            const day = shown.day;
            for (const time of ['golden', 'night'] as const) {
                const now = shown[time];
                const model = Math.log(now.model / now.ground / (day.model / day.ground));
                const sprite = Math.log(now.sprite / now.ground / (day.sprite / day.ground));
                expect(Math.abs(model), `${id} ${time}: model against the ground ${(model * 100).toFixed(1)}% from the day's`).toBeLessThan(HOUR_BAND);
                expect(Math.abs(sprite), `${id} ${time}: sprite against the ground ${(sprite * 100).toFixed(1)}% from the day's`).toBeLessThan(HOUR_BAND);
            }
        }
    });

    it('keeps a lit lawn out of the curve\'s shoulder by day: under 200 of 255, with most of its colour', () => {
        for (const { id, biome, shown } of CAMPS) {
            if (!biome.grass.share) continue; // The Snow's field is white: the shoulder is its shading (its own exposure).
            expect(shown.day.ground, `${id} lawn ${shown.day.ground.toFixed(1)}`).toBeLessThan(200);
            expect(shown.day.lawnSaturation, `${id} lawn saturation ${shown.day.lawnSaturation.toFixed(2)}`).toBeGreaterThan(0.82);
        }
    });

    it('keeps the lawn a colour under the moon: at least half its saturation', () => {
        for (const { id, biome, shown } of CAMPS) {
            if (!biome.grass.share) continue;
            expect(shown.night.lawnSaturation, `${id} lawn saturation ${shown.night.lawnSaturation.toFixed(2)}`).toBeGreaterThanOrEqual(0.5);
        }
    });

    it('leaves the Forest, the reference, where #4852 left it', () => {
        const forest = CAMPS.find(c => c.id === 'forest')!;
        expect(forest.biome.look.times).toBe(CAMP_3D.look.times);
    });
});
