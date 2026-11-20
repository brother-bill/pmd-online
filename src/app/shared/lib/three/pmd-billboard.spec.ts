import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { FISHING_3D as F } from '../../../features/fishing/config/fishing-3d.config';
import { aimBillboardRim, billboardNudgeToClear, billboardTexelScale, PMD_BILLBOARD_CLEAR_MARGIN, PMD_BILLBOARD_DEPTH_NUDGE, PmdBillboard } from './pmd-billboard';
import { snappedFrameOrigin, texelToScreenPx } from './pmd-billboard-math';
import { cardLight, cardLightOf, cardNormal, luminance } from './card-lighting';
import type { PmdAnimationSheet, PmdSpriteSheet } from './pmd-sprite-sheets';

/**
 * The billboard in plain three (no WebGL: nothing here renders). The doc's
 * promise (§5.1, D7) is that the sprite is drawn at a WHOLE number of screen
 * pixels per texel wherever the camera can be put — so a camera is put
 * exactly where the lake's puts it, at the zoom clamp's ends and the start,
 * at each azimuth stop (and past them), and the scale is read back.
 */

const anchor = new THREE.Vector3(...F.leaderAnchor);
const pivot = anchor.clone().add(new THREE.Vector3(0, F.cameraAim.pivotRise, 0));

/** `LakesideScene.placeCamera`, for one pose. */
function cameraAt(az: number, polar: number, dist: number, aspect = 16 / 9): THREE.PerspectiveCamera {
    const camera = new THREE.PerspectiveCamera(F.cameraFovDeg, aspect, F.cameraNear, F.cameraFar);
    const sp = Math.sin(polar);
    camera.position.set(pivot.x + dist * sp * Math.sin(az), pivot.y + dist * Math.cos(polar), pivot.z + dist * sp * Math.cos(az));
    camera.position.y = Math.max(camera.position.y, F.cameraAim.minCameraY);
    const look = new THREE.Vector3(pivot.x - camera.position.x, 0, pivot.z - camera.position.z)
        .normalize()
        .multiplyScalar(F.cameraAim.lookAhead)
        .add(pivot);
    look.y += F.cameraAim.lookRise;
    camera.lookAt(look);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return camera;
}

/** A one-direction-per-row sheet of 32x40 frames, 2 frames, with a right hand marked. */
function fakeSheet(): PmdSpriteSheet {
    const frames = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (let row = 0; row < 8; row++) {
        for (let f = 0; f < 2; f++) frames.set(`${row}_${f}`, { x: f * 32, y: row * 40, w: 32, h: 40 });
    }
    const idle: PmdAnimationSheet = {
        name: 'Idle',
        texture: new THREE.Texture(),
        imageSize: { w: 64, h: 320 },
        frameSize: { w: 32, h: 40 },
        durations: [30, 30],
        frames,
        offsets: Array.from({ length: 8 }, (_, direction) => ({
            direction,
            frames: [{ blue: [{ x: 20, y: 24 }] }, { blue: [{ x: 21, y: 24 }] }],
        })),
        feetTexels: 8,
    };
    return { dexId: '0025', variantId: '0000', animations: new Map([['Idle', idle]]) };
}

const DISTANCES = [F.camera.minDistance, F.camera.startDistance, F.camera.maxDistance];
/** The lake's camera never tilts: its one pitch. */
const POLARS = [F.camera.pitch];
/** A 1080p desktop, a capped-DPR phone in portrait (390x844 at 2x), and a small pane. */
const BUFFER_HEIGHTS = [1080, 1688, 480];

describe('PmdBillboard screen scale (doc 44 §5.1, D7)', () => {
    it('is a whole number of pixels per texel at every doc camera distance, angle and buffer', () => {
        for (const dist of DISTANCES) {
            for (const polar of POLARS) {
                for (const az of [...F.camera.stops, Math.PI / 2, Math.PI]) {
                    const camera = cameraAt(az, polar, dist);
                    for (const height of BUFFER_HEIGHTS) {
                        const scale = billboardTexelScale(camera, anchor, height, F.worldPerTexel);
                        expect(Number.isInteger(scale), `d=${dist} polar=${polar} az=${az} h=${height}`).toBe(true);
                        expect(scale).toBeGreaterThanOrEqual(1);
                    }
                }
            }
        }
    });

    it('is 6 px per texel at the start pose on a 1080-px buffer, and steps up as the camera closes in (§5.1)', () => {
        const at = (dist: number) =>
            billboardTexelScale(cameraAt(F.camera.startAzimuth, F.camera.pitch, dist), anchor, 1080, F.worldPerTexel);
        expect(at(F.camera.startDistance)).toBe(6);
        expect(at(F.camera.startDistance - 1)).toBe(7);
        expect(at(F.camera.startDistance - 2)).toBe(8);
        expect(at(F.camera.minDistance)).toBeGreaterThan(at(F.camera.startDistance));
        expect(at(F.camera.maxDistance)).toBeLessThan(at(F.camera.startDistance));
    });

    it('the billboard feeds that same integer to its shader, and shows its back to the start camera', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: -1 } });
        billboard.setAnchor(anchor);
        const camera = cameraAt(F.camera.startAzimuth, F.camera.pitch, F.camera.startDistance);
        billboard.update(0, {
            camera,
            viewportPx: new THREE.Vector2(1920, 1080),
            tint: new THREE.Color(1, 1, 1),
            worldPerTexel: F.worldPerTexel,
        });
        expect(billboard.pxPerTexel).toBe(6);
        expect(billboard.directionName).toBe('up');
        billboard.dispose();
    });
});

describe('PmdBillboard hand anchor (doc 44 §5.4)', () => {
    it('unprojects the marked hand onto the feet plane, beside the anchor and above it', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: -1 } });
        billboard.setAnchor(anchor);
        const camera = cameraAt(F.camera.startAzimuth, F.camera.pitch, F.camera.startDistance);
        const view = { camera, viewportPx: new THREE.Vector2(1920, 1080), tint: new THREE.Color(), worldPerTexel: F.worldPerTexel };
        billboard.update(0, view);
        const hand = billboard.handWorld(camera, new THREE.Vector3());
        expect(hand).not.toBeNull();
        // Hand texel (20, 24) of a 40-high frame whose feet are 8 up: 8 texels
        // above the feet and 4.5 right of centre — about a third of a unit
        // up at 24 texels a unit, and not far off it sideways.
        const up = hand!.y - anchor.y;
        expect(up).toBeGreaterThan(0.2);
        expect(up).toBeLessThan(0.5);
        expect(hand!.distanceTo(anchor)).toBeLessThan(0.6);

        // Projected back, it lands on the centre of the block the shader
        // draws that texel into — the same snapped grid as the sprite.
        const feet = anchor.clone().project(camera);
        const origin = snappedFrameOrigin(
            { x: (feet.x * 0.5 + 0.5) * 1920, y: (feet.y * 0.5 + 0.5) * 1080 },
            { w: 32, h: 40 },
            8,
            6,
        );
        const expected = texelToScreenPx(origin, { x: 20, y: 24 }, 40, 6);
        const back = hand!.clone().project(camera);
        expect((back.x * 0.5 + 0.5) * 1920).toBeCloseTo(expected.x, 3);
        expect((back.y * 0.5 + 0.5) * 1080).toBeCloseTo(expected.y, 3);
        billboard.dispose();
    });

    it('is null for a frame that marks no hand', () => {
        const sheet = fakeSheet();
        const idle = sheet.animations.get('Idle')!;
        const bare: PmdSpriteSheet = { ...sheet, animations: new Map([['Idle', { ...idle, offsets: undefined }]]) };
        const billboard = new PmdBillboard(bare, { facing: { x: 0, z: -1 } });
        billboard.setAnchor(anchor);
        const camera = cameraAt(0, F.camera.pitch, F.camera.startDistance);
        billboard.update(0, { camera, viewportPx: new THREE.Vector2(800, 600), tint: new THREE.Color(), worldPerTexel: F.worldPerTexel });
        expect(billboard.handWorld(camera, new THREE.Vector3())).toBeNull();
    });
});

describe('PmdBillboard animation', () => {
    it('keeps playing what it has when asked for a role the sheet did not load', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: -1 } });
        expect(billboard.play('Throw', 0)).toBe(false);
        expect(billboard.animationName).toBe('Idle');
        expect(billboard.play('Idle', 100)).toBe(true);
    });

    it('names the ROLE it plays, even while a stand-in sheet plays it, so a view does not restart it every draw', () => {
        const sheet = fakeSheet();
        const idle = sheet.animations.get('Idle')!;
        // `Throw` loaded as the sheet's `Attack` (`resolveAnimationSet`): the role is still `Throw`.
        const withThrow: PmdSpriteSheet = { ...sheet, animations: new Map([...sheet.animations, ['Throw', { ...idle, name: 'Attack' }]]) };
        const billboard = new PmdBillboard(withThrow, { facing: { x: 0, z: -1 } });
        expect(billboard.role).toBe('Idle');
        expect(billboard.play('Throw', 0)).toBe(true);
        expect(billboard.role).toBe('Throw');
        expect(billboard.animationName).toBe('Attack');
    });

    it('plays a role adopted after the sheet (a mood\'s Sleep), and forgets what it adopted once disposed', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: -1 } });
        const sleep: PmdAnimationSheet = { ...fakeSheet().animations.get('Idle')!, name: 'Sleep' };
        expect(billboard.hasRole('Sleep')).toBe(false);
        billboard.adopt('Sleep', sleep);
        expect(billboard.hasRole('Sleep')).toBe(true);
        expect(billboard.play('Sleep', 0, { once: false })).toBe(true);
        expect(billboard.animationName).toBe('Sleep');
        billboard.dispose();
        expect(billboard.hasRole('Sleep')).toBe(false);
    });
});

describe('PmdBillboard playback speed (doc 77 §6: the run)', () => {
    const view = (camera: THREE.PerspectiveCamera) => ({ camera, viewportPx: new THREE.Vector2(1920, 1080), tint: new THREE.Color(1, 1, 1), worldPerTexel: F.worldPerTexel });

    it('plays at the sheet\'s own durations by default', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: 1 } });
        expect(billboard.playbackSpeed).toBe(1);
        billboard.play('Idle', 100);
        expect(billboard.animationMs(400)).toBe(300);
        // Frames of 30 ticks (500 ms): 300 ms in is still the first.
        billboard.update(400, view(cameraAt(0, F.camera.pitch, F.camera.startDistance)));
        expect(billboard.frameIndex).toBe(0);
    });

    it('advances its animation clock at the speed it is given, and keeps the speed across a new role', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: 1 } });
        billboard.play('Idle', 0);
        billboard.setSpeed(2, 0);
        expect(billboard.animationMs(300)).toBe(600);
        // Frames of 30 ticks (500 ms): 300 ms on the clock is 600 ms of animation, the second frame.
        billboard.update(300, view(cameraAt(0, F.camera.pitch, F.camera.startDistance)));
        expect(billboard.frameIndex).toBe(1);
        billboard.play('Idle', 100);
        expect(billboard.playbackSpeed).toBe(2);
        expect(billboard.animationMs(110)).toBe(20);
    });

    it('changes only the rate from the moment it changes: the frame showing carries on', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: 1 } });
        billboard.play('Idle', 0);
        expect(billboard.animationMs(50)).toBe(50);
        billboard.setSpeed(1.5, 50);
        expect(billboard.animationMs(50)).toBeCloseTo(50, 9);
        expect(billboard.animationMs(70)).toBeCloseTo(80, 9);
        billboard.setSpeed(1, 70);
        expect(billboard.animationMs(80)).toBeCloseTo(90, 9);
    });

    it('holds the first frame on a held clock (Reduce Motion) at any speed', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: 1 } });
        billboard.play('Idle', 0);
        billboard.setSpeed(3, 0);
        billboard.update(0, view(cameraAt(0, F.camera.pitch, F.camera.startDistance)));
        expect(billboard.frameIndex).toBe(0);
        expect(billboard.animationMs(0)).toBe(0);
    });

    it('takes a speed that is not a positive number as 1', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: 1 } });
        for (const speed of [0, -2, Number.NaN, Infinity]) {
            billboard.setSpeed(speed, 0);
            expect(billboard.playbackSpeed).toBe(1);
        }
    });
});

describe('PmdBillboard depth over a seat (doc 77 §6: the sit)', () => {
    /** A walk view's camera: pitched over the seat, from straight on and at either azimuth stop. */
    function stageCamera(az: number, polar: number, dist: number, at: THREE.Vector3): THREE.PerspectiveCamera {
        const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
        const sp = Math.sin(polar);
        camera.position.set(at.x + dist * sp * Math.sin(az), at.y + dist * Math.cos(polar), at.z + dist * sp * Math.cos(az));
        camera.lookAt(at);
        camera.updateMatrixWorld();
        return camera;
    }

    /** How far along the view a point is: the depth the depth test compares. */
    function viewDepth(camera: THREE.Camera, p: THREE.Vector3): number {
        return -p.clone().applyMatrix4(camera.matrixWorldInverse).z;
    }

    /** Where the shader puts the card's depth: the feet, `nudge` along the ray to the camera. */
    function cardDepth(camera: THREE.Camera, feet: THREE.Vector3, nudge: number): number {
        const toCam = camera.position.clone().sub(feet).normalize();
        return viewDepth(camera, feet.clone().addScaledVector(toCam, nudge));
    }

    function corners(box: THREE.Box3): THREE.Vector3[] {
        return Array.from({ length: 8 }, (_, i) => new THREE.Vector3(
            i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    }

    // The sitter's feet on the front row of a seat: a tall-backed armchair a cell
    // wide and deep, and a bench three cells wide, its middle cell the seat.
    const feet = new THREE.Vector3(0, 0, 0.1);
    const SEATS = [
        new THREE.Box3(new THREE.Vector3(-0.25, 0, -0.25), new THREE.Vector3(0.25, 0.9, 0.25)),
        new THREE.Box3(new THREE.Vector3(-0.75, 0, -0.4), new THREE.Vector3(0.75, 0.6, 0.25)),
    ];

    it('draws a seated card in front of every point of a seat model standing on its cell, from every azimuth stop', () => {
        for (const seat of SEATS) {
            for (const az of [-Math.PI / 4, 0, Math.PI / 4]) {
                for (const [polar, dist] of [[0.9, 5], [0.6, 2.5], [1.2, 9]] as const) {
                    const camera = stageCamera(az, polar, dist, new THREE.Vector3(0, 0.3, 0));
                    const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: 1 } });
                    billboard.setAnchor(feet);
                    billboard.clearDepthOf(seat, camera);
                    const card = cardDepth(camera, feet, billboard.depthNudge);
                    const nearest = Math.min(...corners(seat).map(p => viewDepth(camera, p)));
                    expect(card, `az=${az} polar=${polar}`).toBeLessThan(nearest);
                    expect(card).toBeCloseTo(nearest - PMD_BILLBOARD_CLEAR_MARGIN, 6);
                    // And through the projection: the depth buffer's value is nearer too.
                    const ndc = (d: number) => new THREE.Vector3(0, 0, -d).applyMatrix4(camera.projectionMatrix).z;
                    expect(ndc(card)).toBeLessThan(ndc(nearest));
                    billboard.dispose();
                }
            }
        }
    });

    it('keeps the usual nudge for a seat it already clears, and goes back to it off the seat', () => {
        const camera = stageCamera(0, 0.9, 5, new THREE.Vector3(0, 0.3, 0));
        const flat = new THREE.Box3(new THREE.Vector3(-0.1, 0, -0.4), new THREE.Vector3(0.1, 0.02, -0.3));
        expect(billboardNudgeToClear(camera, feet, flat)).toBe(PMD_BILLBOARD_DEPTH_NUDGE);
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: 1 } });
        billboard.setAnchor(feet);
        billboard.clearDepthOf(SEATS[0], camera);
        expect(billboard.depthNudge).toBeGreaterThan(PMD_BILLBOARD_DEPTH_NUDGE);
        billboard.clearDepthOf(null, camera);
        expect(billboard.depthNudge).toBe(PMD_BILLBOARD_DEPTH_NUDGE);
        expect(billboardNudgeToClear(camera, feet, new THREE.Box3())).toBe(PMD_BILLBOARD_DEPTH_NUDGE);
    });

    it('never nudges a card more than half the way to the camera', () => {
        const camera = stageCamera(0, 0.9, 1, new THREE.Vector3(0, 0.3, 0));
        const huge = new THREE.Box3(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 5, 5));
        expect(billboardNudgeToClear(camera, feet, huge)).toBeCloseTo(camera.position.distanceTo(feet) / 2, 9);
    });
});

describe('PmdBillboard light and output (2026-11-19: cards and actors in one scene)', () => {
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
    camera.position.set(0, 3, 6);
    camera.lookAt(0, 0.4, 0);
    camera.updateMatrixWorld();
    const view = { camera, viewportPx: new THREE.Vector2(1920, 1080), tint: new THREE.Color(0xffffff), worldPerTexel: F.worldPerTexel };

    it('ends in three\'s own tone mapping and output encoding, so the renderer\'s exposure and a post chain need no flag', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: -1 } });
        const material = billboard.mesh.material as THREE.ShaderMaterial;
        expect(material.fragmentShader).toMatch(/gl_FragColor = vec4\(col, 1\.0\);\s*#include <tonemapping_fragment>\s*#include <colorspace_fragment>/);
        expect(material.toneMapped).toBe(true);
        // three's light uniforms ride beside its own, for the sun's shadow map
        // (the map itself three binds for any material with lights on).
        expect(material.lights).toBe(true);
        for (const name of ['directionalShadowMatrix', 'directionalLightShadows', 'ambientLightColor', 'uMap', 'uLight', 'uSunLight']) {
            expect(material.uniforms, name).toHaveProperty(name);
        }
        expect([billboard.mesh.castShadow, billboard.mesh.receiveShadow]).toEqual([false, true]);
        billboard.dispose();
    });

    it('is unlit without lights: its own colours times the tint, the program it always had', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: -1 } });
        const material = billboard.mesh.material as THREE.ShaderMaterial;
        billboard.setAnchor(new THREE.Vector3());
        billboard.update(0, view);
        expect(billboard.isLit).toBe(false);
        expect('PMD_LIT' in material.defines).toBe(false);
        expect(billboard.lightNow.unshadowed.toArray()).toEqual([1, 1, 1]);
        expect(billboard.lightNow.shadowed.toArray()).toEqual([0, 0, 0]);
        billboard.dispose();
    });

    it('is lit as a standing card is when its view hands it the lights, and recompiles only when that changes', () => {
        const billboard = new PmdBillboard(fakeSheet(), { facing: { x: 0, z: -1 } });
        const material = billboard.mesh.material as THREE.ShaderMaterial;
        const sun = new THREE.DirectionalLight(0xffffff, 3);
        sun.position.set(-2, 4, -3);
        sun.castShadow = true;
        const hemi = new THREE.HemisphereLight(0xc8daf6, 0x9a8560, 1.6);
        const lights = [hemi, sun];
        billboard.setAnchor(new THREE.Vector3());
        const version = material.version;
        billboard.update(0, { ...view, lights });
        expect(billboard.isLit).toBe(true);
        expect('PMD_LIT' in material.defines).toBe(true);
        expect(material.version).toBe(version + 1);
        billboard.update(16, { ...view, lights });
        expect(material.version).toBe(version + 1);
        // The light a card at the same lean takes, the sun's share apart for its shadow map.
        const at = new THREE.Vector3(0, 40 * 0.5 * F.worldPerTexel, 0);
        const expected = cardLight(lights, at, cardNormal(camera), camera.position.clone().sub(at).normalize(), cardLightOf());
        expect(billboard.lightNow.unshadowed.toArray()).toEqual(expected.unshadowed.toArray());
        expect(billboard.lightNow.shadowed.toArray()).toEqual(expected.shadowed.toArray());
        expect(luminance(billboard.lightNow.shadowed)).toBeGreaterThan(0);
        billboard.update(32, view);
        expect('PMD_LIT' in material.defines).toBe(false);
        expect(material.version).toBe(version + 2);
        billboard.dispose();
    });

    it('sizes its contact shadow by the species\' Shadow frame at the size it is drawn, else a share of its frame', () => {
        const sheet = fakeSheet();
        const idle = sheet.animations.get('Idle')!;
        const plain = new PmdBillboard(sheet, { facing: { x: 0, z: -1 } });
        const shadowed = new PmdBillboard({ ...sheet, animations: new Map([['Idle', { ...idle, shadowTexels: 12 }]]) }, { facing: { x: 0, z: -1 } });
        for (const billboard of [plain, shadowed]) {
            billboard.setAnchor(new THREE.Vector3());
            billboard.update(0, view);
        }
        const worldPerPx = (2 * camera.position.length() * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / 1080;
        expect(shadowed.shadowWidth(camera, 0.5)).toBeCloseTo(12 * shadowed.pxPerTexel * worldPerPx, 9);
        expect(plain.shadowWidth(camera, 0.5)).toBeCloseTo(32 * 0.5 * plain.pxPerTexel * worldPerPx, 9);
        plain.dispose();
        shadowed.dispose();
    });
});

describe('aimBillboardRim (doc 44 §5.4)', () => {
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);
    const colour = new THREE.Color(0.2, 0.4, 1);

    it('steps towards the light as the camera sees it: up and to the left for a light up there', () => {
        const rim = { color: new THREE.Color(), step: new THREE.Vector2() };
        aimBillboardRim(rim, new THREE.Vector3(-1, 1, 0).normalize(), camera, colour, 0.5);
        expect(rim.step.toArray()).toEqual([-1, 1]);
    });

    it('is full behind the sprite and a trace of it in front, and says by how much', () => {
        const rim = { color: new THREE.Color(), step: new THREE.Vector2() };
        // The camera looks down -z: a light at -z is behind the sprite.
        const behind = aimBillboardRim(rim, new THREE.Vector3(0, 0, -1), camera, colour, 0.5);
        expect(behind).toBeCloseTo(1, 9);
        expect(rim.color.b).toBeCloseTo(0.5, 9);
        const front = aimBillboardRim(rim, new THREE.Vector3(0, 0, 1), camera, colour, 0.5);
        expect(front).toBeCloseTo(0.35, 9);
        expect(rim.color.b).toBeCloseTo(0.5 * 0.35, 9);
        // A light straight ahead or behind lights the top edge.
        expect(rim.step.toArray()).toEqual([0, 1]);
    });
});

