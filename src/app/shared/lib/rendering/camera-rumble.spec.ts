import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { PHASER_EVENTS } from '../../../../testing/phaser.mock';
import {
    CAMERA_RUMBLE_STRENGTHS,
    cameraRumbleEnvelope,
    cameraRumbleOffset,
    cameraRumbleShape,
} from './camera-rumble-curve';
import { playCameraRumble, type RumbleCamera } from './camera-rumble';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

// Phaser's own shake effect, from the vendor source: the binding writes into
// ITS offsets, so a double that only looked like it would prove nothing
// about the frame order this leans on or the matrix it moves.
const require = createRequire(join(process.cwd(), 'package.json'));
const vendor = (path: string): unknown => require(join(process.cwd(), 'node_modules/phaser/src', path));
const Shake = vendor('cameras/2d/effects/Shake.js') as new (camera: unknown) => VendorShake;
const TransformMatrix = vendor('gameobjects/components/TransformMatrix.js') as new () => VendorMatrix;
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

interface VendorShake {
    isRunning: boolean;
    progress: number;
    _offsetX: number;
    _offsetY: number;
    update(time: number, delta: number): void;
    preRender(): void;
    start(duration: number, intensity: number, force?: boolean): unknown;
}

interface VendorMatrix {
    tx: number;
    ty: number;
    loadIdentity(): VendorMatrix;
    applyITRS(x: number, y: number, rotation: number, sx: number, sy: number): VendorMatrix;
}

const WIDTH = 1920;
const HEIGHT = 1080;

/**
 * A camera as far as a shake goes: Phaser's real effect and matrix, and one
 * frame as `Systems.step` and the render run it (the camera manager updates
 * the effect on `update`, then `postupdate`, then `preRender` builds the
 * matrix and the shake translates it). Returns how far the picture is moved
 * on the canvas that frame, in canvas px.
 */
function harness(zoom: number) {
    const scene = { events: new EventEmitter() };
    const camera = new EventEmitter() as unknown as Emitter & {
        scene: typeof scene;
        zoom: number;
        width: number;
        height: number;
        roundPixels: boolean;
        matrix: VendorMatrix;
        shakeEffect: VendorShake;
        shake(duration: number, intensity: number, force?: boolean): unknown;
    };
    camera.scene = scene;
    camera.zoom = zoom;
    camera.width = WIDTH;
    camera.height = HEIGHT;
    camera.roundPixels = false;
    camera.matrix = new TransformMatrix();
    camera.shakeEffect = new Shake(camera);
    camera.shake = (d, i, f) => camera.shakeEffect.start(d, i, f);
    let time = 0;
    const frame = (dt: number): { x: number; y: number } => {
        time += dt;
        camera.shakeEffect.update(time, dt);
        scene.events.emit(SCENE_EVENTS['POST_UPDATE']!, time, dt);
        // The camera's own view transform (`Camera.preRender`), then the shake.
        camera.matrix.loadIdentity().applyITRS(WIDTH / 2, HEIGHT / 2, 0, camera.zoom, camera.zoom);
        const restX = camera.matrix.tx;
        const restY = camera.matrix.ty;
        camera.shakeEffect.preRender();
        return { x: camera.matrix.tx - restX, y: camera.matrix.ty - restY };
    };
    const listening = () => scene.events.listenerCount(SCENE_EVENTS['POST_UPDATE']!);
    return { camera, frame, listening, typed: camera as unknown as RumbleCamera };
}

/** Every frame of a run at 60 fps, until it has been still for a while. */
function drawn(h: ReturnType<typeof harness>, ms: number): { x: number; y: number }[] {
    const out: { x: number; y: number }[] = [];
    for (let t = 0; t < ms; t += 1000 / 60) out.push(h.frame(1000 / 60));
    return out;
}

const peak = (frames: { x: number; y: number }[]) => Math.max(...frames.map(f => Math.max(Math.abs(f.x), Math.abs(f.y))));

describe('the rumble curve', () => {
    it('names three strengths, each stronger and longer than the last', () => {
        expect(CAMERA_RUMBLE_STRENGTHS).toEqual(['nudge', 'light', 'heavy']);
        const shapes = CAMERA_RUMBLE_STRENGTHS.map(cameraRumbleShape);
        for (let i = 1; i < shapes.length; i++) {
            expect(shapes[i]!.amplitudePx).toBeGreaterThan(shapes[i - 1]!.amplitudePx);
            expect(shapes[i]!.totalMs).toBeGreaterThan(shapes[i - 1]!.totalMs);
        }
    });

    it('rises, eased, to the peak, then decays to rest, never past the peak', () => {
        for (const strength of CAMERA_RUMBLE_STRENGTHS) {
            const shape = cameraRumbleShape(strength);
            expect(cameraRumbleEnvelope(shape, 0)).toBe(0);
            expect(cameraRumbleEnvelope(shape, shape.riseMs)).toBeCloseTo(1);
            let last = 1;
            for (let t = shape.riseMs; t < shape.totalMs; t += 5) {
                const level = cameraRumbleEnvelope(shape, t);
                expect(level).toBeLessThanOrEqual(last + 1e-9);
                last = level;
            }
            expect(cameraRumbleEnvelope(shape, shape.totalMs)).toBe(0);
            // The last stretch is near rest already: it settles rather than stops.
            expect(cameraRumbleEnvelope(shape, shape.totalMs - 20)).toBeLessThan(0.02);
            for (let t = 0; t < shape.totalMs; t += 3) {
                const at = cameraRumbleOffset(shape, t);
                expect(Math.abs(at.x)).toBeLessThanOrEqual(shape.amplitudePx + 1e-9);
                expect(Math.abs(at.y)).toBeLessThanOrEqual(shape.amplitudePx * BALANCE.cameraRumble.yShare + 1e-9);
            }
        }
    });

    it('is the same rumble every time: no random draw', () => {
        const random = vi.spyOn(Math, 'random');
        const shape = cameraRumbleShape('light');
        const a = [0, 40, 90, 200].map(t => cameraRumbleOffset(shape, t));
        const b = [0, 40, 90, 200].map(t => cameraRumbleOffset(shape, t));
        expect(a).toEqual(b);
        expect(random).not.toHaveBeenCalled();
        random.mockRestore();
    });
});

describe('the rumble binding, on Phaser\'s own shake', () => {
    it('reads the same event names the real Phaser emits', () => {
        const mocked = PHASER_EVENTS.Cameras.Scene2D.Events;
        expect(mocked.SHAKE_START).toBe(CAMERA_EVENTS['SHAKE_START']);
        expect(mocked.SHAKE_COMPLETE).toBe(CAMERA_EVENTS['SHAKE_COMPLETE']);
        expect(PHASER_EVENTS.Scenes.Events.POST_UPDATE).toBe(SCENE_EVENTS['POST_UPDATE']);
    });

    it('measures what it replaced: Phaser\'s shake grows with the square of the zoom', () => {
        // The old Keeper `light` (180 ms at 0.006), at the dungeon's base zoom and at 1.
        const atZoom1 = harness(1);
        atZoom1.camera.shake(180, 0.006, true);
        const atZoom5 = harness(BALANCE.dungeonZoom.base);
        atZoom5.camera.shake(180, 0.006, true);
        const old1 = peak(drawn(atZoom1, 180));
        const old5 = peak(drawn(atZoom5, 180));
        expect(old1).toBeLessThanOrEqual(0.006 * WIDTH + 1e-6);
        expect(old5).toBeGreaterThan(0.006 * WIDTH * BALANCE.dungeonZoom.base * 2);
        expect(old5).toBeLessThanOrEqual(0.006 * WIDTH * BALANCE.dungeonZoom.base ** 2 + 1e-6);
    });

    it.each([1, 3, 5, 10])('draws the curve in whole canvas px, the same size at zoom %s', zoom => {
        const h = harness(zoom);
        const shape = cameraRumbleShape('heavy');
        expect(playCameraRumble(h.typed, shape)).toBe(shape.totalMs);
        const frames = drawn(h, shape.totalMs + 100);
        expect(peak(frames)).toBeLessThanOrEqual(shape.amplitudePx);
        expect(peak(frames)).toBeGreaterThanOrEqual(shape.amplitudePx - 1);
        for (const [i, at] of frames.entries()) {
            expect(Math.abs(at.x - Math.round(at.x)), `frame ${i}`).toBeLessThan(1e-9);
            const want = cameraRumbleOffset(shape, Math.min(shape.totalMs, ((i + 1) * 1000) / 60));
            expect(at.x, `frame ${i}`).toBeCloseTo(Math.round(want.x), 6);
        }
        // Done: still, the listener gone, Phaser's shake over.
        expect(frames.at(-1)).toEqual({ x: 0, y: 0 });
        expect(h.listening()).toBe(0);
        expect(h.camera.shakeEffect.isRunning).toBe(false);
    });

    it('is never stacked: a weaker or equal ask while one runs is dropped', () => {
        const h = harness(5);
        const light = cameraRumbleShape('light');
        playCameraRumble(h.typed, light);
        h.frame(16);
        expect(playCameraRumble(h.typed, cameraRumbleShape('nudge'))).toBe(0);
        expect(playCameraRumble(h.typed, light)).toBe(0);
        expect(h.listening()).toBe(1);
        expect(peak(drawn(h, light.totalMs))).toBeLessThanOrEqual(light.amplitudePx);
    });

    it('a stronger ask takes over from the level the first had reached, and only one runs', () => {
        const h = harness(5);
        const nudge = cameraRumbleShape('nudge');
        const heavy = cameraRumbleShape('heavy');
        playCameraRumble(h.typed, nudge);
        h.frame(16);
        h.frame(16);
        h.frame(16);
        const nudgeLevel = cameraRumbleEnvelope(nudge, 48);
        expect(playCameraRumble(h.typed, heavy)).toBe(heavy.totalMs);
        expect(h.listening()).toBe(1);
        // It starts where the nudge was, not from still.
        expect(cameraRumbleEnvelope(heavy, 0, (nudgeLevel * nudge.amplitudePx) / heavy.amplitudePx))
            .toBeCloseTo((nudgeLevel * nudge.amplitudePx) / heavy.amplitudePx);
        expect(peak(drawn(h, heavy.totalMs + 50))).toBeLessThanOrEqual(heavy.amplitudePx);
        expect(h.listening()).toBe(0);
    });

    it('a shake somebody else starts takes the camera back, and shutdown ends it', () => {
        const h = harness(5);
        playCameraRumble(h.typed, cameraRumbleShape('heavy'));
        h.camera.shake(100, 0.001, true);
        expect(h.listening()).toBe(0);

        const s = harness(5);
        playCameraRumble(s.typed, cameraRumbleShape('heavy'));
        (s.camera.scene.events as Emitter).emit(SCENE_EVENTS['SHUTDOWN']!);
        expect(s.listening()).toBe(0);
    });
});

/**
 * Every story shake is the one rumble. A raw `camera.shake` in a cutscene
 * is the jolt the owner asked to be rid of; the restaurant's burn is
 * gameplay feedback, not a scene, and keeps its own (`fx-layer.ts`).
 */
describe('one rumble', () => {
    const ALLOWED = new Set([
        'src/app/shared/lib/rendering/camera-rumble.ts',
        'src/app/features/restaurant/scenes/fx/fx-layer.ts',
    ]);

    function sources(dir: string): string[] {
        return readdirSync(dir).flatMap(name => {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) return sources(path);
            return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
        });
    }

    it('no camera shakes except through camera-rumble.ts', () => {
        const root = process.cwd();
        const raw = sources(join(root, 'src/app'))
            .map(path => relative(root, path).split('\\').join('/'))
            .filter(path => !ALLOWED.has(path))
            .filter(path => /\.shake\(/.test(readFileSync(join(root, path), 'utf8')));
        expect(raw).toEqual([]);
    });
});
