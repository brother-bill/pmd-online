import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../config/home-3d.config';
import { ActorSteadyScale, criticalSpringRate, stepCriticalSpring, TexelScaleEase, texelScreenPx, type ActorScaleEaseConfig } from './pmd-actor-scale';
import { PmdBillboard, type BillboardView } from './pmd-billboard';
import { snappedFrameOrigin } from './pmd-billboard-math';
import type { PmdAnimationSheet, PmdSpriteSheet } from './pmd-sprite-sheets';

/**
 * A change of an actor's whole scale, eased onto the screen (owner playtest
 * 2026-11-29: "when zoom levels/perspectives change, the sprite of our
 * pokemon scales too, but its very abrupt/jarring/not smooth"). Every clock
 * here is made up, so each answer is the same on any box.
 */

const EASE: ActorScaleEaseConfig = { settleMs: 200, snapPx: 0.01 };

/** Step `ease` to `target` at `fps` from `fromMs` for `forMs`, returning each frame's drawn scale and its clock. */
function run(ease: TexelScaleEase, target: number, fps: number, fromMs: number, forMs: number, config: ActorScaleEaseConfig = EASE): { t: number; shown: number }[] {
    const frames: { t: number; shown: number }[] = [];
    const frameMs = 1000 / fps;
    for (let i = 1; i * frameMs <= forMs + 1e-9; i++) {
        const t = fromMs + i * frameMs;
        frames.push({ t, shown: ease.step(target, t, config) });
    }
    return frames;
}

/** An ease resting on `whole` at `atMs`. */
function restingOn(whole: number, atMs = 0): TexelScaleEase {
    const ease = new TexelScaleEase();
    ease.step(whole, atMs, EASE);
    return ease;
}

describe('stepCriticalSpring (the closed-form critically damped spring)', () => {
    it('lands in the same place whatever the frame rate: one 16 ms step, two of 8, sixteen of 1', () => {
        const omega = criticalSpringRate(200);
        const once = stepCriticalSpring(3, 0, 4, 0.016, omega);
        let halves = { value: 3, velocity: 0 };
        for (let i = 0; i < 2; i++) halves = stepCriticalSpring(halves.value, halves.velocity, 4, 0.008, omega);
        let millis = { value: 3, velocity: 0 };
        for (let i = 0; i < 16; i++) millis = stepCriticalSpring(millis.value, millis.velocity, 4, 0.001, omega);
        expect(halves.value).toBeCloseTo(once.value, 12);
        expect(halves.velocity).toBeCloseTo(once.velocity, 9);
        expect(millis.value).toBeCloseTo(once.value, 12);
    });

    it('takes a step from rest to 2% of it in settleMs, never past it, and keeps a moving value\'s speed when the target changes', () => {
        const omega = criticalSpringRate(EASE.settleMs);
        const settled = stepCriticalSpring(3, 0, 4, EASE.settleMs / 1000, omega);
        expect(4 - settled.value).toBeCloseTo(0.02, 4);
        for (const ms of [10, 50, 100, 150, 400, 2000]) expect(stepCriticalSpring(3, 0, 4, ms / 1000, omega).value).toBeLessThanOrEqual(4);
        // Moving up at 5 px/texel a second, the target moving on: the speed is the same an instant later.
        const moving = stepCriticalSpring(3.6, 5, 5, 1e-6, omega);
        expect(moving.velocity).toBeCloseTo(5, 2);
    });
});

describe('TexelScaleEase', () => {
    it('snaps on its first step, without a config (reduced motion), with settleMs 0, and when the clock goes backwards', () => {
        const ease = new TexelScaleEase();
        expect(ease.step(4, 100, EASE)).toBe(4);
        expect(ease.step(5, 116)).toBe(5);
        expect(ease.step(6, 132, { settleMs: 0, snapPx: 0.01 })).toBe(6);
        expect(ease.step(7, 50, EASE)).toBe(7);
    });

    it('eases a step from 3 to 4 through the sizes between, rising every frame, and rests on exactly 4', () => {
        const ease = restingOn(3);
        const frames = run(ease, 4, 60, 0, 400);
        const moving = frames.filter(f => f.shown !== 4);
        expect(moving.length).toBeGreaterThan(8);
        for (let i = 1; i < frames.length; i++) expect(frames[i].shown).toBeGreaterThanOrEqual(frames[i - 1].shown);
        for (const f of moving) {
            expect(f.shown).toBeGreaterThan(3);
            expect(f.shown).toBeLessThan(4);
        }
        // Not in one frame: the first frame moves under a tenth of the step.
        expect(frames[0].shown - 3).toBeLessThan(0.1);
        // Half way in under 80 ms, and resting on the whole scale, exactly, within ~1.3x settleMs.
        expect(frames.find(f => f.shown >= 3.5)!.t).toBeLessThan(80);
        const rest = frames.find(f => f.shown === 4)!;
        expect(rest.t).toBeLessThanOrEqual(EASE.settleMs * 1.35);
        expect(rest.t).toBeGreaterThan(EASE.settleMs * 0.8);
        expect(frames.slice(frames.indexOf(rest)).every(f => f.shown === 4 && Number.isInteger(f.shown))).toBe(true);
        expect(ease.shown).toBe(4);
    });

    it('is the same ease at 30, 60 and 144 fps: every frame drawn is the one spring read at that frame\'s time', () => {
        const omega = criticalSpringRate(EASE.settleMs);
        for (const fps of [30, 60, 144]) {
            for (const f of run(restingOn(3), 4, fps, 0, 400)) {
                if (f.shown === 4) continue;
                expect(f.shown, `${fps} fps at ${f.t} ms`).toBeCloseTo(stepCriticalSpring(3, 0, 4, f.t / 1000, omega).value, 9);
            }
        }
    });

    it('retargets mid-ease without a stall: 3 to 4, then 5 before it lands, rising every frame and resting on 5', () => {
        const ease = restingOn(3);
        const first = run(ease, 4, 60, 0, 66.7);
        const before = first[first.length - 1].shown;
        expect(before).toBeGreaterThan(3);
        expect(before).toBeLessThan(4);
        const second = run(ease, 5, 60, first[first.length - 1].t, 500);
        let previous = before;
        for (const f of second) {
            expect(f.shown).toBeGreaterThanOrEqual(previous);
            previous = f.shown;
        }
        // The speed it had carries on: the first frame after the retarget moves at least as far as the one before it did.
        expect(second[0].shown - before).toBeGreaterThan(before - first[first.length - 2].shown);
        expect(second[second.length - 1].shown).toBe(5);
    });

    it('turns back when the zoom does: 3 to 4, then 3 again before it lands, and rests on exactly 3', () => {
        const ease = restingOn(3);
        const out = run(ease, 4, 60, 0, 50);
        const back = run(ease, 3, 60, out[out.length - 1].t, 500);
        expect(Math.max(...back.map(f => f.shown))).toBeLessThan(4);
        expect(back[back.length - 1].shown).toBe(3);
        expect(Math.min(...back.map(f => f.shown))).toBeGreaterThanOrEqual(3 - EASE.snapPx * 5);
    });

    it('finishes after a long gap (a hidden view), and holds still on a repeated clock', () => {
        const ease = restingOn(3);
        ease.step(4, 16, EASE);
        const mid = ease.shown;
        expect(ease.step(4, 16, EASE)).toBe(mid);
        expect(ease.step(4, 5000, EASE)).toBe(4);
    });

    it('never draws below 1 px a texel', () => {
        const ease = restingOn(2);
        for (const f of run(ease, 1, 60, 0, 400)) expect(f.shown).toBeGreaterThanOrEqual(1);
    });

    it('keeps the feet on the anchor and the frame centered over it on every eased frame, so the shadow under them never detaches', () => {
        // A 40x48 texel frame whose feet stand 40 texels down, on a fractional anchor.
        const anchor = { x: 311.4, y: 207.8 };
        const frame = { w: 40, h: 48 };
        const feet = 40;
        for (const [from, to] of [[3, 4], [4, 3], [2, 5]] as const) {
            for (const f of run(restingOn(from), to, 60, 0, 400)) {
                const origin = snappedFrameOrigin(anchor, frame, feet, f.shown);
                // The origin is a whole pixel (the art lands on the pixel grid
                // even mid-ease), and rounding moves the drawn feet and center
                // at most half a pixel off the anchor the shadow is drawn at.
                expect(Number.isInteger(origin.x) && Number.isInteger(origin.y)).toBe(true);
                expect(Math.abs(origin.y + feet * f.shown - anchor.y), `${from}->${to} at ${f.t} ms`).toBeLessThanOrEqual(0.5);
                expect(Math.abs(origin.x + 0.5 * frame.w * f.shown - anchor.x), `${from}->${to} at ${f.t} ms`).toBeLessThanOrEqual(0.5);
            }
        }
    });
});

describe('the config every 3D view reads (HOME_3D.actorScaleEase)', () => {
    it('settles in 150-250 ms and snaps within a hundredth of a px a texel', () => {
        expect(HOME_3D.actorScaleEase.settleMs).toBeGreaterThanOrEqual(150);
        expect(HOME_3D.actorScaleEase.settleMs).toBeLessThanOrEqual(250);
        expect(HOME_3D.actorScaleEase.snapPx).toBeGreaterThan(0);
        expect(HOME_3D.actorScaleEase.snapPx).toBeLessThanOrEqual(0.01);
    });
});

const rad = (deg: number) => (deg * Math.PI) / 180;
const FOV = rad(35);
const WPT = HOME_3D.worldPerTexel;

/** The camera distance at which one texel is `px` screen px on a 1080 buffer. */
function distanceFor(px: number): number {
    return (WPT * 1080) / (px * 2 * Math.tan(FOV / 2));
}

describe('ActorSteadyScale, eased', () => {
    it('a zoom resting on a boundary neither flickers the whole scale nor wobbles the drawn one (hysteresis, then the ease)', () => {
        const steady = new ActorSteadyScale(HOME_3D.actorSteadySize);
        steady.step(WPT, distanceFor(3.4), FOV, 1080, 0, EASE);
        expect(steady.pxPerTexel).toBe(3);
        // A damped zoom hunting either side of the 3.5 boundary, inside the hysteresis.
        for (let i = 1; i <= 60; i++) {
            steady.step(WPT, distanceFor(3.5 + 0.08 * Math.sin(i)), FOV, 1080, i * 16, EASE);
            expect(steady.pxPerTexel).toBe(3);
            expect(steady.shownPxPerTexel).toBe(3);
        }
    });

    it('eases its drawn scale when a zoom crosses a boundary, and what hangs over a head rides it by the same share', () => {
        const steady = new ActorSteadyScale(HOME_3D.actorSteadySize);
        steady.step(WPT, distanceFor(3), FOV, 1080, 0, EASE);
        const actual = distanceFor(3) * 1.1;
        steady.step(WPT, distanceFor(4), FOV, 1080, 16, EASE);
        expect(steady.pxPerTexel).toBe(4);
        expect(steady.shownPxPerTexel).toBeGreaterThan(3);
        expect(steady.shownPxPerTexel).toBeLessThan(4);
        const own = texelScreenPx(WPT, actual, FOV, 1080);
        expect(steady.worldScaleAt(actual)).toBeCloseTo((4 * (steady.shownPxPerTexel / 4)) / own, 12);
        for (let t = 32; t <= 600; t += 16) steady.step(WPT, distanceFor(4), FOV, 1080, t, EASE);
        expect(steady.shownPxPerTexel).toBe(4);
        expect(steady.worldScaleAt(actual)).toBeCloseTo(4 / own, 12);
    });

    it('snaps under reduced motion (no ease handed in), as it always did', () => {
        const steady = new ActorSteadyScale(HOME_3D.actorSteadySize);
        steady.step(WPT, distanceFor(3), FOV, 1080, 0);
        steady.step(WPT, distanceFor(4), FOV, 1080, 16);
        expect(steady.shownPxPerTexel).toBe(4);
    });
});

/** A one-animation sheet of 32x40 frames with a 12-texel shadow. */
function sheet(): PmdSpriteSheet {
    const frames = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (let row = 0; row < 8; row++) frames.set(`${row}_0`, { x: 0, y: row * 40, w: 32, h: 40 });
    const idle: PmdAnimationSheet = {
        name: 'Idle',
        texture: new THREE.Texture(),
        imageSize: { w: 32, h: 320 },
        frameSize: { w: 32, h: 40 },
        durations: [30],
        frames,
        feetTexels: 8,
        shadowTexels: 12,
    };
    return { dexId: '0025', variantId: '0000', animations: new Map([['Idle', idle]]) };
}

describe('PmdBillboard, eased (BillboardView.scaleEase)', () => {
    const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 100);

    function placeAt(dist: number): void {
        camera.position.set(0, dist * Math.cos(0.9), dist * Math.sin(0.9));
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();
    }

    it('draws the view\'s eased scale frame by frame: body, shadow and head lift move together, and rest pixel-exact', () => {
        const billboard = new PmdBillboard(sheet(), { facing: { x: 0, z: 1 } });
        const feet = new THREE.Vector3(0, 0, 0);
        billboard.setAnchor(feet);
        const steady = new ActorSteadyScale(HOME_3D.actorSteadySize);
        const viewportPx = new THREE.Vector2(1920, 1080);
        const draw = (dist: number, t: number) => {
            placeAt(dist);
            steady.step(WPT, camera.position.length(), FOV, 1080, t, EASE);
            const view: BillboardView = {
                camera, viewportPx, tint: new THREE.Color(1, 1, 1), worldPerTexel: WPT,
                scaleDistance: steady.distanceFor(camera.position.distanceTo(feet)),
                scaleHysteresisPx: steady.hysteresisPx,
                scaleEase: EASE,
            };
            billboard.update(t, view);
        };
        draw(distanceFor(3), 0);
        expect(billboard.pxPerTexel).toBe(3);
        let sawBetween = false;
        for (let t = 16; t <= 600; t += 16) {
            // The zoom cuts in (the camp's arm pulled in by a bush): the size does not.
            draw(distanceFor(4), t);
            expect(billboard.pxPerTexel).toBeCloseTo(steady.shownPxPerTexel, 12);
            const distance = camera.position.distanceTo(feet);
            const worldPerPx = (2 * distance * Math.tan(FOV / 2)) / 1080;
            expect(billboard.shadowWidth(camera, 0.5)).toBeCloseTo(12 * billboard.pxPerTexel * worldPerPx, 9);
            // The lift a view puts over the head is the drawn body's, this frame too.
            expect(12 * WPT * steady.worldScaleAt(distance)).toBeCloseTo(billboard.shadowWidth(camera, 0.5), 9);
            if (billboard.pxPerTexel > 3 && billboard.pxPerTexel < 4) sawBetween = true;
        }
        expect(sawBetween).toBe(true);
        expect(billboard.pxPerTexel).toBe(4);
        billboard.dispose();
    });

    it('snaps without an ease (reduced motion), and keeps a cap (the walled room) on the one target it eases to', () => {
        const billboard = new PmdBillboard(sheet(), { facing: { x: 0, z: 1 } });
        billboard.setAnchor(new THREE.Vector3());
        const viewportPx = new THREE.Vector2(1920, 1080);
        const view = (dist: number, extra: Partial<BillboardView> = {}): BillboardView => {
            placeAt(dist);
            return { camera, viewportPx, tint: new THREE.Color(1, 1, 1), worldPerTexel: WPT, scaleDistance: dist, scaleHysteresisPx: 0.1, ...extra };
        };
        billboard.update(0, view(distanceFor(3)));
        billboard.update(16, view(distanceFor(5)));
        expect(billboard.pxPerTexel).toBe(5);
        // Capped at 4 on every frame: it eases to 4 and rests there, never towards the uncapped 6.
        for (let t = 32; t <= 600; t += 16) {
            billboard.update(t, view(distanceFor(6), { maxPxPerTexel: 4, scaleEase: EASE }));
            expect(billboard.pxPerTexel).toBeLessThanOrEqual(5);
            expect(billboard.pxPerTexel).toBeGreaterThanOrEqual(4);
        }
        expect(billboard.pxPerTexel).toBe(4);
        billboard.dispose();
    });
});
