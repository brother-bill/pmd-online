import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { PHASER_EVENTS } from '../../../../testing/phaser.mock';
import { whiteFlashAlpha, whiteFlashShape } from './white-flash-curve';
import { playWhiteFlash, softenWhiteFade, type WhiteFlashCamera } from './white-flash';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

// Phaser's own flash and fade effects, from the vendor source: the binding
// writes into THEIR alpha, so a double that only looked like them would prove
// nothing about the frame order this leans on.
const require = createRequire(join(process.cwd(), 'package.json'));
const vendor = (path: string): unknown => require(join(process.cwd(), 'node_modules/phaser/src', path));
type Ctor = new (camera: unknown) => VendorEffect;
const Flash = vendor('cameras/2d/effects/Flash.js') as Ctor;
const Fade = vendor('cameras/2d/effects/Fade.js') as Ctor;
const EventEmitter = vendor('events/EventEmitter.js') as new () => Emitter;
const CAMERA_EVENTS = vendor('cameras/2d/events/index.js') as Record<string, string>;
const SCENE_EVENTS = vendor('scene/events/index.js') as Record<string, string>;

interface Emitter {
    on(event: string, fn: () => void): unknown;
    once(event: string, fn: () => void): unknown;
    off(event: string, fn: () => void): unknown;
    emit(event: string, ...args: unknown[]): boolean;
    listenerCount(event: string): number;
}

interface VendorEffect {
    alpha: number;
    progress: number;
    isRunning: boolean;
    direction: boolean;
    update(time: number, delta: number): void;
    postRenderWebGL(): boolean;
    start(...args: unknown[]): unknown;
}

/**
 * A camera as far as a white flash goes: Phaser's real effects, and one
 * frame as `Systems.step` runs it (the camera manager updates the effects on
 * `update`, then `postupdate`, then the render reads the alpha).
 */
function harness() {
    const scene = { events: new EventEmitter() };
    const camera = new EventEmitter() as unknown as Emitter & {
        scene: typeof scene;
        flashEffect: VendorEffect;
        fadeEffect: VendorEffect;
        flash(duration: number, r: number, g: number, b: number, force?: boolean): unknown;
        fadeOut(duration: number, r: number, g: number, b: number): unknown;
        fadeIn(duration: number, r: number, g: number, b: number): unknown;
    };
    camera.scene = scene;
    camera.flashEffect = new Flash(camera);
    camera.fadeEffect = new Fade(camera);
    camera.flash = (d, r, g, b, force) => camera.flashEffect.start(d, r, g, b, force);
    camera.fadeOut = (d, r, g, b) => camera.fadeEffect.start(true, d, r, g, b, true);
    camera.fadeIn = (d, r, g, b) => camera.fadeEffect.start(false, d, r, g, b, true);
    let time = 0;
    /** One frame of `dt` ms; what the render would draw for each effect. */
    const frame = (dt: number) => {
        time += dt;
        camera.flashEffect.update(time, dt);
        camera.fadeEffect.update(time, dt);
        scene.events.emit(SCENE_EVENTS['POST_UPDATE']!, time, dt);
        return {
            flash: camera.flashEffect.postRenderWebGL() ? camera.flashEffect.alpha : 0,
            fade: camera.fadeEffect.postRenderWebGL() ? camera.fadeEffect.alpha : 0,
        };
    };
    const listening = () => scene.events.listenerCount(SCENE_EVENTS['POST_UPDATE']!);
    return { camera, scene, frame, listening, typed: camera as unknown as WhiteFlashCamera };
}

describe('the white flash binding', () => {
    it('reads the same event names the real Phaser emits', () => {
        const mocked = PHASER_EVENTS.Cameras.Scene2D.Events;
        expect(mocked.FLASH_START).toBe(CAMERA_EVENTS['FLASH_START']);
        expect(mocked.FADE_IN_START).toBe(CAMERA_EVENTS['FADE_IN_START']);
        expect(mocked.FADE_OUT_START).toBe(CAMERA_EVENTS['FADE_OUT_START']);
        expect(PHASER_EVENTS.Scenes.Events.POST_UPDATE).toBe(SCENE_EVENTS['POST_UPDATE']);
        expect(PHASER_EVENTS.Scenes.Events.SHUTDOWN).toBe(SCENE_EVENTS['SHUTDOWN']);
    });

    it('leans on a frame order Phaser really has: effects on update, then postupdate, then render', () => {
        const systems = readFileSync('node_modules/phaser/src/scene/Systems.js', 'utf8');
        const step = systems.slice(systems.indexOf('step: function'));
        expect(step.indexOf('Events.UPDATE')).toBeGreaterThan(-1);
        expect(step.indexOf('Events.UPDATE')).toBeLessThan(step.indexOf('Events.POST_UPDATE'));
        const manager = readFileSync('node_modules/phaser/src/cameras/2d/CameraManager.js', 'utf8');
        expect(manager).toContain('eventEmitter.on(SceneEvents.UPDATE, this.update, this)');
    });

    it('draws a capped, eased flash instead of a cut to full white', () => {
        const h = harness();
        const shape = whiteFlashShape(180, false);
        expect(playWhiteFlash(h.typed, shape)).toBe(shape.totalMs);
        // The frame it starts on is already shaped: no white yet.
        expect(h.camera.flashEffect.alpha).toBe(0);

        const drawn: number[] = [];
        for (let t = 0; t < shape.totalMs + 50; t += 10) drawn.push(h.frame(10).flash);
        expect(Math.max(...drawn)).toBeCloseTo(BALANCE.whiteFlash.peak, 2);
        expect(Math.max(...drawn)).toBeLessThan(1);
        // On the shared curve, frame for frame.
        drawn.slice(0, 20).forEach((alpha, i) => {
            expect(alpha).toBeCloseTo(whiteFlashAlpha(shape, (i + 1) * 10), 5);
        });
        expect(drawn.at(-1)).toBe(0);
        // Done: the listener is gone and Phaser's flash is back on its own alpha.
        expect(h.listening()).toBe(0);
        expect(h.camera.flashEffect.isRunning).toBe(false);
        expect(h.camera.flashEffect.alpha).toBe(1);
    });

    it('a second flash takes the first one over, and only one shaper runs', () => {
        const h = harness();
        const shape = whiteFlashShape(120, false);
        playWhiteFlash(h.typed, shape);
        h.frame(50);
        h.frame(50);
        playWhiteFlash(h.typed, shape);
        expect(h.listening()).toBe(1);
        expect(h.frame(10).flash).toBeCloseTo(whiteFlashAlpha(shape, 10), 5);
    });

    it('under reduced motion it is only the faint wash', () => {
        const h = harness();
        playWhiteFlash(h.typed, whiteFlashShape(180, true));
        let worst = 0;
        for (let i = 0; i < 60; i++) worst = Math.max(worst, h.frame(10).flash);
        expect(worst).toBeGreaterThan(0);
        expect(worst).toBeLessThanOrEqual(BALANCE.whiteFlash.reducedMotionPeak + 1e-9);
    });

    it('shutdown ends the shaping', () => {
        const h = harness();
        playWhiteFlash(h.typed, whiteFlashShape(180, false));
        h.frame(16);
        h.scene.events.emit(SCENE_EVENTS['SHUTDOWN']!);
        expect(h.listening()).toBe(0);
    });

    it('a fade to white still covers fully, softly at both ends', () => {
        const h = harness();
        h.camera.fadeOut(500, 255, 255, 255);
        softenWhiteFade(h.typed);
        const drawn: number[] = [];
        for (let t = 0; t < 600; t += 10) drawn.push(h.frame(10).fade);
        // Gentler than Phaser's linear ramp at the start, and fully white at the end.
        expect(drawn[4]!).toBeLessThan(50 / 500);
        expect(drawn.at(-1)).toBe(1);
        for (let i = 1; i < drawn.length; i++) expect(drawn[i]!).toBeGreaterThanOrEqual(drawn[i - 1]!);
        expect(h.listening()).toBe(0);
    });

    it('a fade back in from white ends clear', () => {
        const h = harness();
        h.camera.fadeIn(400, 255, 255, 255);
        softenWhiteFade(h.typed);
        const first = h.frame(10).fade;
        expect(first).toBeGreaterThan(1 - 10 / 400);
        let last = first;
        for (let t = 10; t < 500; t += 10) last = h.frame(10).fade;
        expect(last).toBe(0);
    });

    it('lets go of a fade another one takes over (a fade-in from black is not ours)', () => {
        const h = harness();
        h.camera.fadeOut(500, 255, 255, 255);
        softenWhiteFade(h.typed);
        h.frame(100);
        h.camera.fadeIn(300, 0, 0, 0);
        expect(h.listening()).toBe(0);
        // Phaser's own linear fade-in from here on.
        expect(h.frame(30).fade).toBeCloseTo(1 - 30 / 300, 5);
    });

    it('does nothing to a camera with no fade running', () => {
        const h = harness();
        softenWhiteFade(h.typed);
        expect(h.listening()).toBe(0);
    });
});
